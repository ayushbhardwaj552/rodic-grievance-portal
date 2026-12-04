import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRoles } from '../../common/middleware/auth.js';
import { validateBody } from '../../common/middleware/validate.js';
import { ClockService } from './clock.service.js';

const router = Router();

router.get('/', requireAuth, async (_req, res, next) => {
  try {
    const state = await ClockService.getState();
    res.json(state);
  } catch (err) {
    next(err);
  }
});

const setClockSchema = z.object({
  isoTime: z.string().datetime({ offset: true })
});

router.post(
  '/set',
  requireAuth,
  requireRoles('admin'),
  validateBody(setClockSchema),
  async (req, res, next) => {
    try {
      const state = await ClockService.setFixedTime(req.body.isoTime, req.user.id);
      res.json(state);
    } catch (err) {
      next(err);
    }
  }
);

const advanceClockSchema = z.object({
  days: z.number().min(0).max(365).optional(),
  hours: z.number().min(0).max(8760).optional(),
  minutes: z.number().min(0).max(525600).optional()
});

router.post(
  '/advance',
  requireAuth,
  requireRoles('admin'),
  validateBody(advanceClockSchema),
  async (req, res, next) => {
    try {
      const { days = 0, hours = 0, minutes = 0 } = req.body;
      const ms = ((days * 24 + hours) * 60 + minutes) * 60 * 1000;
      const state = await ClockService.advanceMs(ms, req.user.id);
      res.json(state);
    } catch (err) {
      next(err);
    }
  }
);

router.post('/reset', requireAuth, requireRoles('admin'), async (req, res, next) => {
  try {
    const state = await ClockService.reset(req.user.id);
    res.json(state);
  } catch (err) {
    next(err);
  }
});

export const clockRouter = router;
