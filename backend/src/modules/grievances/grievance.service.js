import { pool, withTx } from '../../db/pool.js';
import { ClockService } from '../clock/clock.service.js';
import { getHolidaysSet } from '../sla/holidays.helper.js';
import { SlaEngine } from '../sla/slaEngine.js';
import { getFeatureFlags } from '../admin/settings.service.js';
import { resolveAssigneeWithLeave, resolveRoutingSnapshot } from '../routing/routing.service.js';
import { recordAudit } from '../audit/audit.service.js';
import { enqueueNotification } from '../notifications/notifications.service.js';
import { serializeGrievanceDetail, serializeGrievanceSummary } from './grievance.serializer.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError
} from '../../common/errors.js';
import { toIstParts } from '../sla/ist.js';

const GRIEVANCE_SELECT = `
  SELECT g.*,
         c.name AS company_name,
         p.code AS package_code, p.name AS package_name,
         cat.name AS category_name,
         cu.full_name AS current_officer_name
  FROM grievances g
  JOIN companies c ON c.id = g.company_id
  JOIN packages p ON p.id = g.package_id
  JOIN categories cat ON cat.id = g.category_id
  JOIN users cu ON cu.id = g.current_officer_id
`;

export function assertOfficerAuthorized(user, grievance) {
  if (user.role === 'admin') return;
  if (grievance.current_officer_id === user.id) return;
  throw new ForbiddenError('Only the currently assigned officer or admin can perform this action');
}

export function reopenPolicy({ grievance, flags, now, holidays }) {
  if (!grievance.resolved_at) {
    throw new BadRequestError('Grievance has not been resolved');
  }
  const withinWindow = SlaEngine.isWithinDisputeWindow(
    new Date(grievance.resolved_at),
    now,
    holidays
  );
  if (!withinWindow) {
    throw new BadRequestError('Dispute window (10 working days) has expired');
  }

  const nextReopenCount = grievance.reopen_count + 1;

  if (flags.variantC) {
    if (grievance.reopen_count >= 2) {
      throw new BadRequestError('Variant C: Contractor can reopen only once normally and once to L3; further disputes are rejected');
    }
    if (grievance.reopen_count === 1) {
      return {
        nextLevel: 3,
        nextReopenCount,
        deadlineDays: 3,
        escalatedToL3: true
      };
    }
  }

  return {
    nextLevel: grievance.current_level,
    nextReopenCount,
    deadlineDays: 5,
    escalatedToL3: false
  };
}

export async function listGrievances({ user, filters = {} }) {
  const params = [];
  const clauses = [];
  let idx = 1;

  if (user.role === 'contractor') {
    clauses.push(`g.company_id = $${idx++}`);
    params.push(user.companyId);
  } else if (user.role !== 'admin') {
    if (filters.scope === 'mine') {
      clauses.push(`g.current_officer_id = $${idx++}`);
      params.push(user.id);
    } else if (user.role === 'l1_officer') {
      clauses.push(`(g.l1_officer_id = $${idx} OR g.current_officer_id = $${idx})`);
      params.push(user.id);
      idx += 1;
    }
  }

  if (filters.status) {
    clauses.push(`g.status = $${idx++}`);
    params.push(filters.status);
  }
  if (filters.level) {
    clauses.push(`g.current_level = $${idx++}`);
    params.push(Number(filters.level));
  }
  if (filters.packageId) {
    clauses.push(`g.package_id = $${idx++}`);
    params.push(Number(filters.packageId));
  }
  if (filters.categoryId) {
    clauses.push(`g.category_id = $${idx++}`);
    params.push(Number(filters.categoryId));
  }
  if (filters.q) {
    clauses.push(`(g.grievance_number ILIKE $${idx} OR g.subject ILIKE $${idx} OR COALESCE(g.reference_no, '') ILIKE $${idx})`);
    params.push(`%${filters.q.trim()}%`);
    idx += 1;
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const res = await pool.query(
    `${GRIEVANCE_SELECT}
     ${where}
     ORDER BY
       CASE WHEN g.status IN ('Closed', 'Resolved') THEN 1 ELSE 0 END ASC,
       g.deadline_current ASC,
       g.id DESC
     LIMIT 200`,
    params
  );

  return res.rows.map(serializeGrievanceSummary);
}

export async function getGrievanceDetail({ id, user }) {
  const params = [id];
  let where = 'WHERE g.id = $1';
  if (user.role === 'contractor') {
    where += ' AND g.company_id = $2';
    params.push(user.companyId);
  }

  const gRes = await pool.query(`${GRIEVANCE_SELECT} ${where}`, params);
  const grievance = gRes.rows[0];
  if (!grievance) {
    throw new NotFoundError('Grievance not found');
  }

  const [eventsRes, repliesRes, attsRes, escRes, ratingRes] = await Promise.all([
    pool.query(
      `SELECT e.*,
              au.full_name AS actor_name,
              oo.full_name AS original_officer_name,
              ao.full_name AS actual_officer_name
       FROM grievance_events e
       LEFT JOIN users au ON au.id = e.actor_user_id
       LEFT JOIN users oo ON oo.id = e.original_officer_id
       LEFT JOIN users ao ON ao.id = e.actual_officer_id
       WHERE e.grievance_id = $1
       ORDER BY e.created_at ASC, e.id ASC`,
      [id]
    ),
    pool.query(
      `SELECT r.*, u.full_name AS author_name
       FROM replies r
       JOIN users u ON u.id = r.author_user_id
       WHERE r.grievance_id = $1
       ORDER BY r.created_at ASC, r.id ASC`,
      [id]
    ),
    pool.query(
      'SELECT * FROM attachments WHERE grievance_id = $1 ORDER BY id ASC',
      [id]
    ),
    pool.query(
      'SELECT * FROM escalations WHERE grievance_id = $1 ORDER BY escalated_at ASC, id ASC',
      [id]
    ),
    pool.query(
      'SELECT rating, feedback, created_at FROM grievance_ratings WHERE grievance_id = $1',
      [id]
    )
  ]);

  return serializeGrievanceDetail({
    grievance,
    events: eventsRes.rows,
    replies: repliesRes.rows,
    attachments: attsRes.rows,
    escalations: escRes.rows,
    rating: ratingRes.rows[0] ?? null,
    role: user.role
  });
}

export async function createGrievance({ user, input, files = [], requestId }) {
  const now = await ClockService.now();

  return withTx(async (client) => {
    const pkgLink = await client.query(
      'SELECT 1 FROM package_contractors WHERE package_id = $1 AND company_id = $2',
      [input.packageId, user.companyId]
    );
    if (pkgLink.rowCount === 0) {
      throw new ForbiddenError('Selected package is not assigned to your company');
    }

    if (input.linkedGrievanceId) {
      const linkCheck = await client.query(
        'SELECT id FROM grievances WHERE id = $1 AND company_id = $2',
        [input.linkedGrievanceId, user.companyId]
      );
      if (linkCheck.rowCount === 0) {
        throw new NotFoundError('Linked grievance not found');
      }
    }

    const flags = await getFeatureFlags(client);
    const holidays = await getHolidaysSet(client);
    const routing = await resolveRoutingSnapshot(client, {
      categoryId: input.categoryId,
      packageId: input.packageId,
      amount: input.amount ?? null,
      now,
      flags
    });

    const sla = SlaEngine.computeInitial({
      submittedAt: now,
      startLevel: routing.startLevel,
      holidays,
      mode: flags.variantB ? 'hours' : 'days'
    });

    const istYear = toIstParts(now).year;
    const seqRes = await client.query("SELECT nextval(pg_get_serial_sequence('grievances', 'id')) AS next_id");
    const nextId = Number(seqRes.rows[0].next_id);
    const grievanceNumber = `GRV-${istYear}-${String(nextId).padStart(4, '0')}`;

    const insertRes = await client.query(
      `INSERT INTO grievances (
        id, grievance_number, company_id, created_by_user_id, package_id, category_id,
        subject, description, amount, reference_no, linked_grievance_id,
        l1_officer_id, l2_officer_id, l3_officer_id, current_officer_id, current_level,
        status, submitted_at, sla_start_at, ack_due, deadline_original, deadline_current,
        sla_mode, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14, $15, $16,
        'Submitted', $17, $18, $19, $20, $21,
        $22, $17, $17
      ) RETURNING *`,
      [
        nextId,
        grievanceNumber,
        user.companyId,
        user.id,
        input.packageId,
        input.categoryId,
        input.subject,
        input.description,
        input.amount ?? null,
        input.referenceNo ?? null,
        input.linkedGrievanceId ?? null,
        routing.l1OfficerId,
        routing.l2OfficerId,
        routing.l3OfficerId,
        routing.currentOfficerId,
        routing.startLevel,
        now.toISOString(),
        sla.slaStartAt.toISOString(),
        sla.ackDue.toISOString(),
        sla.deadlineOriginal.toISOString(),
        sla.deadlineCurrent.toISOString(),
        sla.slaMode
      ]
    );
    const created = insertRes.rows[0];

    for (const f of files) {
      await client.query(
        `INSERT INTO attachments (
          grievance_id, uploaded_by_user_id, original_name, stored_name, mime_type, size_bytes, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [created.id, user.id, f.originalname, f.filename, f.mimetype, f.size, now.toISOString()]
      );
    }

    await client.query(
      `INSERT INTO grievance_events (
        grievance_id, event_type, to_status, to_level, actor_user_id,
        original_officer_id, actual_officer_id, notes, created_at
      ) VALUES ($1, 'submitted', 'Submitted', $2, $3, $4, $5, $6, $7)`,
      [
        created.id,
        routing.startLevel,
        user.id,
        routing.originalOfficerId,
        routing.currentOfficerId,
        routing.reroutedOnLeave
          ? 'Submitted; primary officer on leave, routed to alternate officer'
          : 'Grievance submitted',
        now.toISOString()
      ]
    );

    if (routing.skippedL1) {
      await client.query(
        `INSERT INTO grievance_events (
          grievance_id, event_type, from_level, to_level, actor_user_id, notes, created_at
        ) VALUES ($1, 'l1_skipped', 1, 2, $2, $3, $4)`,
        [created.id, user.id, routing.skipReason, now.toISOString()]
      );
    }

    await recordAudit(client, {
      whoUserId: user.id,
      whoEmail: user.email,
      role: user.role,
      entity: 'grievance',
      entityId: String(created.id),
      action: 'create',
      field: 'status',
      oldValue: null,
      newValue: 'Submitted',
      at: now,
      requestId
    });

    await enqueueNotification(client, {
      recipientUserId: routing.currentOfficerId,
      grievanceId: created.id,
      eventType: 'grievance_assigned',
      subject: `New Grievance ${grievanceNumber} assigned (L${routing.startLevel})`,
      payload: {
        grievanceId: created.id,
        grievanceNumber,
        level: routing.startLevel,
        deadlineCurrent: sla.deadlineCurrent.toISOString()
      },
      createdAt: now
    });

    return created;
  });
}

async function loadForUpdate(client, id, expectedStatuses, companyId = null) {
  const params = [id];
  let where = 'WHERE id = $1';
  if (companyId != null) {
    where += ' AND company_id = $2';
    params.push(companyId);
  }
  const res = await client.query(`SELECT * FROM grievances ${where} FOR UPDATE`, params);
  const g = res.rows[0];
  if (!g) {
    throw new NotFoundError('Grievance not found');
  }
  if (!expectedStatuses.includes(g.status)) {
    throw new ConflictError(
      `Cannot perform transition from status '${g.status}' (expected ${expectedStatuses.join(' or ')})`
    );
  }
  return g;
}

export async function acknowledgeGrievance({ id, user, requestId }) {
  const now = await ClockService.now();
  return withTx(async (client) => {
    const g = await loadForUpdate(client, id, ['Submitted']);
    assertOfficerAuthorized(user, g);

    const upd = await client.query(
      `UPDATE grievances
       SET status = 'Acknowledged', acknowledged_at = $2, updated_at = $2
       WHERE id = $1 AND status = 'Submitted'
       RETURNING *`,
      [id, now.toISOString()]
    );
    if (upd.rowCount === 0) throw new ConflictError('Grievance status changed concurrently');

    await client.query(
      `INSERT INTO grievance_events (
        grievance_id, event_type, from_status, to_status, actor_user_id, notes, created_at
      ) VALUES ($1, 'acknowledged', 'Submitted', 'Acknowledged', $2, 'Grievance acknowledged by officer', $3)`,
      [id, user.id, now.toISOString()]
    );

    await recordAudit(client, {
      whoUserId: user.id,
      whoEmail: user.email,
      role: user.role,
      entity: 'grievance',
      entityId: String(id),
      action: 'acknowledge',
      field: 'status',
      oldValue: 'Submitted',
      newValue: 'Acknowledged',
      at: now,
      requestId
    });

    await enqueueNotification(client, {
      recipientUserId: g.created_by_user_id,
      grievanceId: g.id,
      eventType: 'status_changed',
      subject: `${g.grievance_number} has been Acknowledged`,
      payload: { grievanceId: g.id, fromStatus: 'Submitted', toStatus: 'Acknowledged' },
      createdAt: now
    });

    return upd.rows[0];
  });
}

export async function startReviewGrievance({ id, user, requestId }) {
  const now = await ClockService.now();
  return withTx(async (client) => {
    const g = await loadForUpdate(client, id, ['Acknowledged', 'Reopened']);
    assertOfficerAuthorized(user, g);

    const upd = await client.query(
      `UPDATE grievances
       SET status = 'Under review', updated_at = $2
       WHERE id = $1 AND status = ANY($3::text[])
       RETURNING *`,
      [id, now.toISOString(), ['Acknowledged', 'Reopened']]
    );
    if (upd.rowCount === 0) throw new ConflictError('Grievance status changed concurrently');

    await client.query(
      `INSERT INTO grievance_events (
        grievance_id, event_type, from_status, to_status, actor_user_id, notes, created_at
      ) VALUES ($1, 'under_review', $2, 'Under review', $3, 'Officer moved grievance to Under review', $4)`,
      [id, g.status, user.id, now.toISOString()]
    );

    await recordAudit(client, {
      whoUserId: user.id,
      whoEmail: user.email,
      role: user.role,
      entity: 'grievance',
      entityId: String(id),
      action: 'start_review',
      field: 'status',
      oldValue: g.status,
      newValue: 'Under review',
      at: now,
      requestId
    });

    return upd.rows[0];
  });
}

export async function requestContractorInfo({ id, user, message, requestId }) {
  const now = await ClockService.now();
  return withTx(async (client) => {
    const g = await loadForUpdate(client, id, ['Under review', 'Acknowledged', 'Reopened']);
    assertOfficerAuthorized(user, g);

    const upd = await client.query(
      `UPDATE grievances
       SET status = 'Awaiting contractor', paused_at = $2, updated_at = $2
       WHERE id = $1 AND status = ANY($3::text[])
       RETURNING *`,
      [id, now.toISOString(), ['Under review', 'Acknowledged', 'Reopened']]
    );
    if (upd.rowCount === 0) throw new ConflictError('Grievance status changed concurrently');

    await client.query(
      `INSERT INTO replies (grievance_id, author_user_id, author_role, body, is_resolution, created_at)
       VALUES ($1, $2, $3, $4, FALSE, $5)`,
      [id, user.id, user.role, message, now.toISOString()]
    );

    await client.query(
      `INSERT INTO grievance_events (
        grievance_id, event_type, from_status, to_status, actor_user_id, notes, created_at
      ) VALUES ($1, 'awaiting_contractor', $2, 'Awaiting contractor', $3, 'SLA clock paused awaiting contractor information', $4)`,
      [id, g.status, user.id, now.toISOString()]
    );

    await recordAudit(client, {
      whoUserId: user.id,
      whoEmail: user.email,
      role: user.role,
      entity: 'grievance',
      entityId: String(id),
      action: 'request_info',
      field: 'status',
      oldValue: g.status,
      newValue: 'Awaiting contractor',
      at: now,
      requestId
    });

    await enqueueNotification(client, {
      recipientUserId: g.created_by_user_id,
      grievanceId: g.id,
      eventType: 'awaiting_contractor',
      subject: `Information requested for ${g.grievance_number}`,
      payload: { grievanceId: g.id, fromStatus: g.status, toStatus: 'Awaiting contractor' },
      createdAt: now
    });

    return upd.rows[0];
  });
}

export async function contractorReply({ id, user, message, files = [], requestId }) {
  const now = await ClockService.now();
  return withTx(async (client) => {
    const g = await loadForUpdate(client, id, ['Awaiting contractor'], user.companyId);
    const holidays = await getHolidaysSet(client);

    const pauseResult = SlaEngine.computePauseResume({
      pausedAt: new Date(g.paused_at),
      resumedAt: now,
      deadlineCurrent: new Date(g.deadline_current),
      pausedWorkingDays: g.paused_working_days,
      pausedWorkingMinutes: g.paused_working_minutes,
      holidays,
      mode: g.sla_mode
    });

    const upd = await client.query(
      `UPDATE grievances
       SET status = 'Under review',
           paused_at = NULL,
           paused_working_days = $2,
           paused_working_minutes = $3,
           deadline_current = $4,
           updated_at = $5
       WHERE id = $1 AND status = 'Awaiting contractor'
       RETURNING *`,
      [
        id,
        pauseResult.newPausedWorkingDays,
        pauseResult.newPausedWorkingMinutes,
        pauseResult.newDeadlineCurrent.toISOString(),
        now.toISOString()
      ]
    );
    if (upd.rowCount === 0) throw new ConflictError('Grievance status changed concurrently');

    const repRes = await client.query(
      `INSERT INTO replies (grievance_id, author_user_id, author_role, body, is_resolution, created_at)
       VALUES ($1, $2, $3, $4, FALSE, $5)
       RETURNING id`,
      [id, user.id, user.role, message, now.toISOString()]
    );
    const replyId = repRes.rows[0].id;

    for (const f of files) {
      await client.query(
        `INSERT INTO attachments (
          grievance_id, reply_id, uploaded_by_user_id, original_name, stored_name, mime_type, size_bytes, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, replyId, user.id, f.originalname, f.filename, f.mimetype, f.size, now.toISOString()]
      );
    }

    await client.query(
      `INSERT INTO grievance_events (
        grievance_id, event_type, from_status, to_status, actor_user_id, notes, created_at
      ) VALUES ($1, 'contractor_replied', 'Awaiting contractor', 'Under review', $2, $3, $4)`,
      [
        id,
        user.id,
        `Contractor replied; SLA resumed (+${pauseResult.addedDays} working days paused)`,
        now.toISOString()
      ]
    );

    await recordAudit(client, {
      whoUserId: user.id,
      whoEmail: user.email,
      role: user.role,
      entity: 'grievance',
      entityId: String(id),
      action: 'contractor_reply',
      field: 'deadline_current',
      oldValue: new Date(g.deadline_current).toISOString(),
      newValue: pauseResult.newDeadlineCurrent.toISOString(),
      at: now,
      requestId
    });

    await enqueueNotification(client, {
      recipientUserId: g.current_officer_id,
      grievanceId: g.id,
      eventType: 'contractor_replied',
      subject: `Contractor replied on ${g.grievance_number}`,
      payload: {
        grievanceId: g.id,
        addedDays: pauseResult.addedDays,
        newDeadline: pauseResult.newDeadlineCurrent.toISOString()
      },
      createdAt: now
    });

    return upd.rows[0];
  });
}

export async function resolveGrievance({ id, user, resolutionReply, files = [], requestId }) {
  const now = await ClockService.now();
  return withTx(async (client) => {
    const g = await loadForUpdate(client, id, ['Acknowledged', 'Under review', 'Reopened']);
    assertOfficerAuthorized(user, g);

    const upd = await client.query(
      `UPDATE grievances
       SET status = 'Resolved',
           resolved_at = $2,
           resolution_summary = $3,
           paused_at = NULL,
           updated_at = $2
       WHERE id = $1 AND status = ANY($4::text[])
       RETURNING *`,
      [id, now.toISOString(), resolutionReply, ['Acknowledged', 'Under review', 'Reopened']]
    );
    if (upd.rowCount === 0) throw new ConflictError('Grievance status changed concurrently');

    const repRes = await client.query(
      `INSERT INTO replies (grievance_id, author_user_id, author_role, body, is_resolution, created_at)
       VALUES ($1, $2, $3, $4, TRUE, $5)
       RETURNING id`,
      [id, user.id, user.role, resolutionReply, now.toISOString()]
    );
    const replyId = repRes.rows[0].id;

    for (const f of files) {
      await client.query(
        `INSERT INTO attachments (
          grievance_id, reply_id, uploaded_by_user_id, original_name, stored_name, mime_type, size_bytes, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, replyId, user.id, f.originalname, f.filename, f.mimetype, f.size, now.toISOString()]
      );
    }

    await client.query(
      `INSERT INTO grievance_events (
        grievance_id, event_type, from_status, to_status, actor_user_id, notes, created_at
      ) VALUES ($1, 'resolved', $2, 'Resolved', $3, 'Grievance resolved with written reply', $4)`,
      [id, g.status, user.id, now.toISOString()]
    );

    await recordAudit(client, {
      whoUserId: user.id,
      whoEmail: user.email,
      role: user.role,
      entity: 'grievance',
      entityId: String(id),
      action: 'resolve',
      field: 'status',
      oldValue: g.status,
      newValue: 'Resolved',
      at: now,
      requestId
    });

    await enqueueNotification(client, {
      recipientUserId: g.created_by_user_id,
      grievanceId: g.id,
      eventType: 'resolved',
      subject: `${g.grievance_number} has been Resolved`,
      payload: { grievanceId: g.id, toStatus: 'Resolved' },
      createdAt: now
    });

    return upd.rows[0];
  });
}

export async function acceptResolution({ id, user, requestId }) {
  const now = await ClockService.now();
  return withTx(async (client) => {
    const g = await loadForUpdate(client, id, ['Resolved'], user.companyId);

    const upd = await client.query(
      `UPDATE grievances
       SET status = 'Closed', closed_at = $2, updated_at = $2
       WHERE id = $1 AND status = 'Resolved'
       RETURNING *`,
      [id, now.toISOString()]
    );
    if (upd.rowCount === 0) throw new ConflictError('Grievance status changed concurrently');

    await client.query(
      `INSERT INTO grievance_events (
        grievance_id, event_type, from_status, to_status, actor_user_id, notes, created_at
      ) VALUES ($1, 'closed_accepted', 'Resolved', 'Closed', $2, 'Resolution accepted by contractor', $3)`,
      [id, user.id, now.toISOString()]
    );

    await recordAudit(client, {
      whoUserId: user.id,
      whoEmail: user.email,
      role: user.role,
      entity: 'grievance',
      entityId: String(id),
      action: 'accept_resolution',
      field: 'status',
      oldValue: 'Resolved',
      newValue: 'Closed',
      at: now,
      requestId
    });

    await enqueueNotification(client, {
      recipientUserId: g.current_officer_id,
      grievanceId: g.id,
      eventType: 'closed',
      subject: `${g.grievance_number} Closed (Accepted by contractor)`,
      payload: { grievanceId: g.id, toStatus: 'Closed' },
      createdAt: now
    });

    return upd.rows[0];
  });
}

export async function disputeResolution({ id, user, reason, requestId }) {
  const now = await ClockService.now();
  return withTx(async (client) => {
    const g = await loadForUpdate(client, id, ['Resolved'], user.companyId);
    const holidays = await getHolidaysSet(client);
    const flags = await getFeatureFlags(client);

    const decision = reopenPolicy({ grievance: g, flags, now, holidays });

    const baseOfficerId =
      decision.nextLevel === 3
        ? g.l3_officer_id
        : decision.nextLevel === 2
          ? g.l2_officer_id
          : g.l1_officer_id;

    const assignee = await resolveAssigneeWithLeave(client, {
      officerId: baseOfficerId,
      at: now,
      flags
    });

    const newDeadline = SlaEngine.computeLevelDeadline({
      startAt: now,
      level: decision.nextLevel,
      holidays,
      mode: g.sla_mode,
      customDays: decision.deadlineDays
    });

    const upd = await client.query(
      `UPDATE grievances
       SET status = 'Reopened',
           current_level = $2,
           current_officer_id = $3,
           reopen_count = $4,
           deadline_current = $5,
           resolved_at = NULL,
           updated_at = $6
       WHERE id = $1 AND status = 'Resolved'
       RETURNING *`,
      [
        id,
        decision.nextLevel,
        assignee.actualOfficerId,
        decision.nextReopenCount,
        newDeadline.toISOString(),
        now.toISOString()
      ]
    );
    if (upd.rowCount === 0) throw new ConflictError('Grievance status changed concurrently');

    await client.query(
      `INSERT INTO replies (grievance_id, author_user_id, author_role, body, is_resolution, created_at)
       VALUES ($1, $2, $3, $4, FALSE, $5)`,
      [id, user.id, user.role, reason, now.toISOString()]
    );

    await client.query(
      `INSERT INTO grievance_events (
        grievance_id, event_type, from_status, to_status, from_level, to_level,
        actor_user_id, original_officer_id, actual_officer_id, notes, created_at
      ) VALUES ($1, 'reopened', 'Resolved', 'Reopened', $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        g.current_level,
        decision.nextLevel,
        user.id,
        assignee.originalOfficerId,
        assignee.actualOfficerId,
        decision.escalatedToL3
          ? 'Variant C: Second dispute escalated straight to L3 with 3-working-day deadline'
          : 'Contractor disputed resolution and reopened grievance',
        now.toISOString()
      ]
    );

    await recordAudit(client, {
      whoUserId: user.id,
      whoEmail: user.email,
      role: user.role,
      entity: 'grievance',
      entityId: String(id),
      action: 'dispute_reopen',
      field: 'status',
      oldValue: 'Resolved',
      newValue: `Reopened (L${decision.nextLevel})`,
      at: now,
      requestId
    });

    await enqueueNotification(client, {
      recipientUserId: assignee.actualOfficerId,
      grievanceId: g.id,
      eventType: 'reopened',
      subject: `${g.grievance_number} Reopened (L${decision.nextLevel})`,
      payload: {
        grievanceId: g.id,
        level: decision.nextLevel,
        deadlineCurrent: newDeadline.toISOString()
      },
      createdAt: now
    });

    return upd.rows[0];
  });
}
