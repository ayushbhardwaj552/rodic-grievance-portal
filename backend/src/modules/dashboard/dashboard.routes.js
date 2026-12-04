import { Router } from 'express';
import { requireAuth } from '../../common/middleware/auth.js';
import { getDashboardMetrics } from './dashboard.service.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const metrics = await getDashboardMetrics({ user: req.user });
    res.json(metrics);
  } catch (err) {
    next(err);
  }
});

export const dashboardRouter = router;
