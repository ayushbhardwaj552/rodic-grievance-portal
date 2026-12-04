import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { pool } from '../../db/pool.js';
import { validateBody } from '../../common/middleware/validate.js';
import { requireAuth } from '../../common/middleware/auth.js';
import { UnauthorizedError } from '../../common/errors.js';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.NODE_ENV === 'test' ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

router.post('/login', loginLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const userRes = await pool.query(
      `SELECT u.id, u.email, u.password_hash, u.full_name, u.role, u.company_id, c.name AS company_name, u.active
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       WHERE LOWER(u.email) = $1`,
      [normalizedEmail]
    );

    const user = userRes.rows[0];
    if (!user || !user.active) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const token = jwt.sign(
      { sub: user.id, role: user.role },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN }
    );

    res.cookie(env.COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: env.COOKIE_SAMESITE,
      secure: env.COOKIE_SECURE,
      path: '/',
      maxAge: 12 * 60 * 60 * 1000
    });

    res.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        companyId: user.company_id,
        companyName: user.company_name
      }
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (_req, res) => {
  res.clearCookie(env.COOKIE_NAME, {
    httpOnly: true,
    sameSite: env.COOKIE_SAMESITE,
    secure: env.COOKIE_SECURE,
    path: '/'
  });
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const userRes = await pool.query(
      `SELECT u.id, u.email, u.full_name, u.role, u.company_id, c.name AS company_name
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       WHERE u.id = $1`,
      [req.user.id]
    );
    const u = userRes.rows[0];
    res.json({
      user: {
        id: u.id,
        email: u.email,
        fullName: u.full_name,
        role: u.role,
        companyId: u.company_id,
        companyName: u.company_name
      }
    });
  } catch (err) {
    next(err);
  }
});

export const authRouter = router;
