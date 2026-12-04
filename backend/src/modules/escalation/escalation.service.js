import { pool, withTx } from '../../db/pool.js';
import { ClockService } from '../clock/clock.service.js';
import { getHolidaysSet } from '../sla/holidays.helper.js';
import { SlaEngine } from '../sla/slaEngine.js';
import { getFeatureFlags } from '../admin/settings.service.js';
import { resolveAssigneeWithLeave } from '../routing/routing.service.js';
import { recordAudit } from '../audit/audit.service.js';
import { enqueueNotification } from '../notifications/notifications.service.js';
import { logger } from '../../common/logger.js';

const ESCALATION_ADVISORY_LOCK = 99887755;
const AUTOCLOSE_ADVISORY_LOCK = 99887756;

/**
 * Safely executes `fn` while holding a session-level PostgreSQL advisory lock when enabled.
 * Guarantees the lock connection is always released even if lock acquisition fails.
 */
async function withAdvisoryLock(lockKey, enabled, skippedResult, fn) {
  if (!enabled) {
    return fn();
  }

  const lockClient = await pool.connect();
  let lockAcquired = false;
  let queryFailed = false;
  try {
    const lockRes = await lockClient.query('SELECT pg_try_advisory_lock($1) AS acquired', [lockKey]);
    lockAcquired = Boolean(lockRes.rows[0]?.acquired);
    if (!lockAcquired) {
      return skippedResult;
    }
    return await fn();
  } catch (err) {
    queryFailed = true;
    throw err;
  } finally {
    if (lockAcquired) {
      await lockClient
        .query('SELECT pg_advisory_unlock($1)', [lockKey])
        .catch(() => {
          queryFailed = true;
        });
    }
    lockClient.release(queryFailed);
  }
}

/**
 * Performs one transactional sweep of due escalations and L3 breaches.
 * Belt-and-braces exactly-once guarantees:
 * 1) SELECT ... FOR UPDATE SKIP LOCKED
 * 2) INSERT INTO escalations ... ON CONFLICT (grievance_id, from_level) DO NOTHING RETURNING id
 * 3) Optional advisory lock for normal background sweeps
 */
export async function runEscalationSweep({ useAdvisoryLock = false } = {}) {
  return withAdvisoryLock(
    ESCALATION_ADVISORY_LOCK,
    useAdvisoryLock,
    { escalated: 0, breached: 0, skippedLock: true },
    async () => {
      const now = await ClockService.now();
      const holidays = await getHolidaysSet();
      const flags = await getFeatureFlags();

      const result = await withTx(async (client) => {
      const dueRes = await client.query(
        `SELECT *
         FROM grievances
         WHERE (
           (status = 'Submitted' AND ((current_level = 1 AND ack_due < $1) OR deadline_current < $1))
           OR (status IN ('Acknowledged', 'Under review', 'Reopened') AND deadline_current < $1)
         )
         ORDER BY id ASC
         FOR UPDATE SKIP LOCKED`,
        [now.toISOString()]
      );

      let escalated = 0;
      let breached = 0;

      for (const g of dueRes.rows) {
        const fromLevel = Number(g.current_level);
        const reason =
          g.status === 'Submitted' && new Date(g.ack_due) < now
            ? `Acknowledgement SLA missed (due ${new Date(g.ack_due).toISOString()})`
            : `Resolution SLA missed at L${fromLevel} (due ${new Date(g.deadline_current).toISOString()})`;

        if (fromLevel < 3) {
          const toLevel = fromLevel + 1;
          const baseNextOfficerId = toLevel === 2 ? g.l2_officer_id : g.l3_officer_id;
          const assignee = await resolveAssigneeWithLeave(client, {
            officerId: baseNextOfficerId,
            at: now,
            flags
          });
          const newDeadline = SlaEngine.computeLevelDeadline({
            startAt: now,
            level: toLevel,
            holidays,
            mode: g.sla_mode
          });

          const ins = await client.query(
            `INSERT INTO escalations (
              grievance_id, from_level, to_level, from_officer_id,
              to_officer_id, actual_to_officer_id, reason, escalated_at, new_deadline
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (grievance_id, from_level) DO NOTHING
            RETURNING id`,
            [
              g.id,
              fromLevel,
              toLevel,
              g.current_officer_id,
              assignee.originalOfficerId,
              assignee.actualOfficerId,
              reason,
              now.toISOString(),
              newDeadline.toISOString()
            ]
          );

          if (ins.rowCount === 0) continue;

          const nextStatus = g.status === 'Submitted' ? 'Under review' : g.status;
          await client.query(
            `UPDATE grievances
             SET current_level = $2,
                 current_officer_id = $3,
                 deadline_current = $4,
                 status = $5,
                 updated_at = $6
             WHERE id = $1`,
            [
              g.id,
              toLevel,
              assignee.actualOfficerId,
              newDeadline.toISOString(),
              nextStatus,
              now.toISOString()
            ]
          );

          await client.query(
            `INSERT INTO grievance_events (
              grievance_id, event_type, from_status, to_status, from_level, to_level,
              original_officer_id, actual_officer_id, notes, created_at
            ) VALUES ($1, 'escalated', $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              g.id,
              g.status,
              nextStatus,
              fromLevel,
              toLevel,
              assignee.originalOfficerId,
              assignee.actualOfficerId,
              assignee.rerouted
                ? `${reason}. Escalated L${fromLevel} -> L${toLevel} (primary officer on leave, routed to alternate)`
                : `${reason}. Escalated L${fromLevel} -> L${toLevel}`,
              now.toISOString()
            ]
          );

          await recordAudit(client, {
            whoUserId: null,
            whoEmail: 'system-escalation-worker',
            role: 'system',
            entity: 'grievance',
            entityId: String(g.id),
            action: 'auto_escalate',
            field: 'current_level',
            oldValue: `L${fromLevel}`,
            newValue: `L${toLevel}`,
            at: now,
            requestId: 'escalation-worker'
          });

          await enqueueNotification(client, {
            recipientUserId: assignee.actualOfficerId,
            grievanceId: g.id,
            eventType: 'escalated',
            subject: `${g.grievance_number} escalated to L${toLevel}`,
            payload: {
              grievanceId: g.id,
              fromLevel,
              toLevel,
              newDeadline: newDeadline.toISOString()
            },
            createdAt: now
          });

          await enqueueNotification(client, {
            recipientUserId: g.created_by_user_id,
            grievanceId: g.id,
            eventType: 'escalated',
            subject: `${g.grievance_number} escalated to Level ${toLevel}`,
            payload: {
              grievanceId: g.id,
              fromLevel,
              toLevel,
              newDeadline: newDeadline.toISOString()
            },
            createdAt: now
          });

          escalated += 1;
        } else {
          // Level 3 deadline expired -> Breached
          const ins = await client.query(
            `INSERT INTO escalations (
              grievance_id, from_level, to_level, from_officer_id, reason, escalated_at, new_deadline
            ) VALUES ($1, 3, 4, $2, $3, $4, NULL)
            ON CONFLICT (grievance_id, from_level) DO NOTHING
            RETURNING id`,
            [g.id, g.current_officer_id, reason, now.toISOString()]
          );

          if (ins.rowCount === 0) continue;

          await client.query(
            `UPDATE grievances
             SET status = 'Breached', breached = TRUE, breached_at = $2, updated_at = $2
             WHERE id = $1`,
            [g.id, now.toISOString()]
          );

          await client.query(
            `INSERT INTO grievance_events (
              grievance_id, event_type, from_status, to_status, from_level, to_level, notes, created_at
            ) VALUES ($1, 'breached', $2, 'Breached', 3, 3, $3, $4)`,
            [g.id, g.status, `Level 3 SLA missed; marked Breached`, now.toISOString()]
          );

          await recordAudit(client, {
            whoUserId: null,
            whoEmail: 'system-escalation-worker',
            role: 'system',
            entity: 'grievance',
            entityId: String(g.id),
            action: 'mark_breached',
            field: 'status',
            oldValue: g.status,
            newValue: 'Breached',
            at: now,
            requestId: 'escalation-worker'
          });

          await enqueueNotification(client, {
            recipientUserId: g.current_officer_id,
            grievanceId: g.id,
            eventType: 'breached',
            subject: `${g.grievance_number} SLA BREACHED at L3`,
            payload: { grievanceId: g.id, status: 'Breached' },
            createdAt: now
          });

          await enqueueNotification(client, {
            recipientUserId: g.created_by_user_id,
            grievanceId: g.id,
            eventType: 'breached',
            subject: `${g.grievance_number} marked SLA Breached`,
            payload: { grievanceId: g.id, status: 'Breached' },
            createdAt: now
          });

          breached += 1;
        }
      }

      return { escalated, breached, skippedLock: false };
    });

      if (result.escalated > 0 || result.breached > 0) {
        logger.info('escalation_sweep_completed', result);
      }
      return result;
    }
  );
}

/**
 * Auto-closes Resolved grievances that have received no contractor action for 10 working days.
 */
export async function runAutoCloseSweep({ useAdvisoryLock = false } = {}) {
  return withAdvisoryLock(
    AUTOCLOSE_ADVISORY_LOCK,
    useAdvisoryLock,
    { closed: 0, skippedLock: true },
    async () => {
      const now = await ClockService.now();
      const holidays = await getHolidaysSet();

      return withTx(async (client) => {
        const res = await client.query(
          `SELECT *
           FROM grievances
           WHERE status = 'Resolved' AND resolved_at IS NOT NULL
           ORDER BY id ASC
           FOR UPDATE SKIP LOCKED`
        );

        let closed = 0;
        for (const g of res.rows) {
          const due = SlaEngine.computeAutoCloseDue(new Date(g.resolved_at), holidays);
          if (now.getTime() <= due.getTime()) continue;

          const upd = await client.query(
            `UPDATE grievances
             SET status = 'Closed', closed_at = $2, updated_at = $2
             WHERE id = $1 AND status = 'Resolved'`,
            [g.id, now.toISOString()]
          );
          if (upd.rowCount === 0) continue;

          await client.query(
            `INSERT INTO grievance_events (
              grievance_id, event_type, from_status, to_status, notes, created_at
            ) VALUES ($1, 'auto_closed', 'Resolved', 'Closed', 'Auto-closed after 10 working days without contractor dispute', $2)`,
            [g.id, now.toISOString()]
          );

          await recordAudit(client, {
            whoUserId: null,
            whoEmail: 'system-autoclose-worker',
            role: 'system',
            entity: 'grievance',
            entityId: String(g.id),
            action: 'auto_close',
            field: 'status',
            oldValue: 'Resolved',
            newValue: 'Closed',
            at: now,
            requestId: 'autoclose-worker'
          });

          await enqueueNotification(client, {
            recipientUserId: g.created_by_user_id,
            grievanceId: g.id,
            eventType: 'auto_closed',
            subject: `${g.grievance_number} Auto-Closed after 10 working days`,
            payload: { grievanceId: g.id, toStatus: 'Closed' },
            createdAt: now
          });

          closed += 1;
        }

        if (closed > 0) {
          logger.info('autoclose_sweep_completed', { closed });
        }
        return { closed };
      });
    }
  );
}

export async function runMaintenanceSweep({ useAdvisoryLock = true } = {}) {
  const esc = await runEscalationSweep({ useAdvisoryLock });
  const ac = await runAutoCloseSweep({ useAdvisoryLock });
  return { ...esc, ...ac };
}
