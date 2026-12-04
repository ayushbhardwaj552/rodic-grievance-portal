import { Router } from 'express';
import { requireAuth } from '../../common/middleware/auth.js';
import { parsePositiveIntId } from '../../common/middleware/validate.js';
import { pool } from '../../db/pool.js';
import { ClockService } from '../clock/clock.service.js';
import { listUserNotifications } from './notifications.service.js';
import { NotFoundError } from '../../common/errors.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const channel = typeof req.query.channel === 'string' ? req.query.channel : undefined;
    const unreadOnly = req.query.unreadOnly === 'true';
    const items = await listUserNotifications(req.user.id, { channel, unreadOnly });
    res.json({ notifications: items });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/read', requireAuth, async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    const now = await ClockService.now();
    const result = await pool.query(
      `UPDATE notifications_outbox
       SET read_at = COALESCE(read_at, $1)
       WHERE id = $2 AND recipient_user_id = $3
       RETURNING id, read_at`,
      [now.toISOString(), id, req.user.id]
    );
    if (result.rowCount === 0) {
      throw new NotFoundError('Notification not found');
    }
    res.json({ notification: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/read-all', requireAuth, async (req, res, next) => {
  try {
    const now = await ClockService.now();
    await pool.query(
      `UPDATE notifications_outbox
       SET read_at = $1
       WHERE recipient_user_id = $2 AND read_at IS NULL`,
      [now.toISOString(), req.user.id]
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export const notificationsRouter = router;
