import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { requestIdMiddleware } from './common/middleware/requestId.js';
import { errorHandler } from './common/middleware/errorHandler.js';
import { ForbiddenError } from './common/errors.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { clockRouter } from './modules/clock/clock.routes.js';
import { grievancesRouter } from './modules/grievances/grievance.routes.js';
import { notesRouter } from './modules/notes/notes.routes.js';
import { routingRouter } from './modules/routing/routing.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { filesRouter } from './modules/files/files.routes.js';
import { exportRouter } from './modules/export/export.routes.js';
import { ClockService } from './modules/clock/clock.service.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  const allowedOrigins = new Set(env.CORS_ORIGINS);
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (allowedOrigins.has(origin)) return callback(null, true);
        return callback(new ForbiddenError(`Origin ${origin} is not allowed by CORS`));
      },
      credentials: true
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(requestIdMiddleware);

  app.get('/api/health', async (_req, res, next) => {
    try {
      await pool.query('SELECT 1');
      const clock = await ClockService.getState();
      res.json({
        status: 'ok',
        instance: env.INSTANCE_ID,
        clock
      });
    } catch (err) {
      next(err);
    }
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: env.NODE_ENV === 'test' ? 5000 : 200,
    standardHeaders: true,
    legacyHeaders: false
  });

  app.use('/api/auth', authRouter);
  app.use('/api/clock', clockRouter);
  app.use('/api/grievances', apiLimiter, grievancesRouter);
  app.use('/api/grievances/:id/internal-notes', apiLimiter, notesRouter);
  app.use('/api/routing', apiLimiter, routingRouter);
  app.use('/api/notifications', apiLimiter, notificationsRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/admin', apiLimiter, adminRouter);
  app.use('/api/files', filesRouter);
  app.use('/api/export', exportRouter);

  app.use(errorHandler);
  return app;
}
