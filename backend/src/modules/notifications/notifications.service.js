import { pool } from '../../db/pool.js';
import { ClockService } from '../clock/clock.service.js';

/**
 * Writes transactional outbox entries (both email & in_app channels).
 * Never accepts or embeds internal note/attachment content.
 */
export async function enqueueNotification(
  client,
  { recipientUserId, grievanceId = null, eventType, subject, payload = {}, createdAt }
) {
  const runner = client ?? pool;
  const userRes = await runner.query('SELECT id, email FROM users WHERE id = $1', [recipientUserId]);
  const recipient = userRes.rows[0];
  if (!recipient) return;

  const at = createdAt ?? (await ClockService.now(client));
  const safePayload = JSON.stringify(payload);

  for (const channel of ['in_app', 'email']) {
    await runner.query(
      `INSERT INTO notifications_outbox (
        channel, recipient_user_id, recipient_email, grievance_id,
        event_type, subject, payload, status, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'sent', $8)`,
      [channel, recipient.id, recipient.email, grievanceId, eventType, subject, safePayload, at.toISOString()]
    );
  }
}

export async function listUserNotifications(userId, { channel, unreadOnly = false }) {
  const params = [userId];
  let idx = 2;
  let where = 'WHERE recipient_user_id = $1';

  if (channel) {
    where += ` AND channel = $${idx++}`;
    params.push(channel);
  }
  if (unreadOnly) {
    where += ' AND read_at IS NULL';
  }

  const res = await pool.query(
    `SELECT n.id, n.channel, n.recipient_user_id, n.recipient_email, n.grievance_id,
            g.grievance_number, n.event_type, n.subject, n.payload, n.status, n.read_at, n.created_at
     FROM notifications_outbox n
     LEFT JOIN grievances g ON g.id = n.grievance_id
     ${where}
     ORDER BY n.created_at DESC, n.id DESC
     LIMIT 100`,
    params
  );

  return res.rows.map((r) => ({
    id: r.id,
    channel: r.channel,
    recipientEmail: r.recipient_email,
    grievanceId: r.grievance_id,
    grievanceNumber: r.grievance_number,
    eventType: r.event_type,
    subject: r.subject,
    payload: r.payload,
    status: r.status,
    readAt: r.read_at,
    createdAt: r.created_at
  }));
}
