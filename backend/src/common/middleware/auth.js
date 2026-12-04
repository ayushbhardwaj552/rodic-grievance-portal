import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { pool } from '../../db/pool.js';
import { ForbiddenError, UnauthorizedError } from '../errors.js';

export async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies?.[env.COOKIE_NAME];
    if (!token || typeof token !== 'string') {
      throw new UnauthorizedError('Authentication required');
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET);
    } catch {
      throw new UnauthorizedError('Invalid or expired session');
    }

    const res = await pool.query(
      'SELECT id, email, full_name, role, company_id, active FROM users WHERE id = $1',
      [decoded.sub]
    );

    const row = res.rows[0];
    if (!row || !row.active) {
      throw new UnauthorizedError('User account inactive or not found');
    }

    req.user = {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      role: row.role,
      companyId: row.company_id
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRoles(...allowed) {
  return (req, _res, next) => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowed.includes(req.user.role)) {
      next(new ForbiddenError('Insufficient role permissions'));
      return;
    }
    next();
  };
}
