import crypto from 'node:crypto';
import { pool } from '../../db/pool.js';
import { ClockService } from '../clock/clock.service.js';

const AUDIT_CHAIN_LOCK = 99887788;

/**
 * Append-only audit writer with SHA-256 hash chaining for tamper evidence.
 * DB triggers and revoked UPDATE/DELETE grants enforce immutability at the DB layer.
 */
export async function recordAudit(client, entry) {
  const runner = client ?? pool;
  const at = entry.at ?? (await ClockService.now(client));

  // Serialize hash-chain computation across concurrent transactions
  await runner.query('SELECT pg_advisory_xact_lock($1)', [AUDIT_CHAIN_LOCK]);

  const prevRes = await runner.query(
    'SELECT row_hash FROM audit_log ORDER BY id DESC LIMIT 1'
  );
  const prevHash = prevRes.rows[0]?.row_hash ?? 'GENESIS';

  const payload = JSON.stringify({
    prevHash,
    whoUserId: entry.whoUserId ?? null,
    whoEmail: entry.whoEmail ?? null,
    role: entry.role ?? null,
    entity: entry.entity,
    entityId: String(entry.entityId),
    action: entry.action,
    field: entry.field ?? null,
    oldValue: entry.oldValue ?? null,
    newValue: entry.newValue ?? null,
    at: at.toISOString(),
    requestId: entry.requestId ?? null
  });

  const rowHash = crypto.createHash('sha256').update(payload).digest('hex');

  const res = await runner.query(
    `INSERT INTO audit_log (
      who_user_id, who_email, role, entity, entity_id,
      action, field, old_value, new_value, at, request_id, prev_hash, row_hash
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
    RETURNING id, who_user_id, who_email, role, entity, entity_id, action, field, old_value, new_value, at, request_id, prev_hash, row_hash`,
    [
      entry.whoUserId ?? null,
      entry.whoEmail ?? null,
      entry.role ?? null,
      entry.entity,
      String(entry.entityId),
      entry.action,
      entry.field ?? null,
      entry.oldValue != null ? String(entry.oldValue) : null,
      entry.newValue != null ? String(entry.newValue) : null,
      at.toISOString(),
      entry.requestId ?? null,
      prevHash,
      rowHash
    ]
  );

  return res.rows[0];
}

/**
 * Fetches audit trail scoped by role.
 * Contractors NEVER see internal_note or internal_attachment audit records.
 */
export async function getAuditForGrievance(grievanceId, { includeInternal }) {
  const res = await pool.query(
    `SELECT id, who_user_id, who_email, role, entity, entity_id, action, field, old_value, new_value, at, request_id
     FROM audit_log
     WHERE (
       (entity = 'grievance' AND entity_id = $1)
       OR ($2::boolean = true AND entity IN ('internal_note', 'internal_attachment') AND field = $1)
     )
     ORDER BY at ASC, id ASC`,
    [String(grievanceId), includeInternal]
  );
  return res.rows.map((r) => ({
    id: Number(r.id),
    whoUserId: r.who_user_id,
    whoEmail: r.who_email,
    role: r.role,
    entity: r.entity,
    entityId: r.entity_id,
    action: r.action,
    field: r.field,
    oldValue: r.old_value,
    newValue: r.new_value,
    at: r.at,
    requestId: r.request_id
  }));
}
