import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool, withTx } from '../../db/pool.js';
import { requireAuth, requireRoles } from '../../common/middleware/auth.js';
import { parsePositiveIntId, validateBody } from '../../common/middleware/validate.js';
import { ClockService } from '../clock/clock.service.js';
import { recordAudit } from '../audit/audit.service.js';
import { getFeatureFlags, setActiveVariant, updateFeatureToggles } from './settings.service.js';
import { runMaintenanceSweep } from '../escalation/escalation.service.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors.js';

const router = Router();

router.use(requireAuth, requireRoles('admin'));

// Users
router.get('/users', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.email, u.full_name, u.role, u.company_id, c.name AS company_name, u.active, u.created_at
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       ORDER BY u.id ASC`
    );
    res.json({ users: result.rows });
  } catch (err) {
    next(err);
  }
});

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  fullName: z.string().trim().min(2).max(120),
  role: z.enum(['contractor', 'l1_officer', 'l2_officer', 'l3_officer', 'admin']),
  companyId: z.number().int().positive().nullable().optional()
});

router.post('/users', validateBody(createUserSchema), async (req, res, next) => {
  try {
    const { email, password, fullName, role, companyId } = req.body;
    if (role === 'contractor' && !companyId) {
      throw new BadRequestError('Contractor users require a companyId');
    }
    const hash = await bcrypt.hash(password, 10);
    const now = await ClockService.now();

    const created = await withTx(async (client) => {
      if (role === 'contractor') {
        const comp = await client.query('SELECT id FROM companies WHERE id = $1', [companyId]);
        if (comp.rowCount === 0) throw new BadRequestError('Company not found');
      }
      const existing = await client.query('SELECT id FROM users WHERE LOWER(email) = $1', [
        email.trim().toLowerCase()
      ]);
      if (existing.rowCount > 0) {
        throw new ConflictError('A user with that email already exists');
      }
      const ins = await client.query(
        `INSERT INTO users (email, password_hash, full_name, role, company_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, email, full_name, role, company_id, active, created_at`,
        [email.trim().toLowerCase(), hash, fullName, role, role === 'contractor' ? companyId : null, now.toISOString()]
      );
      await recordAudit(client, {
        whoUserId: req.user.id,
        whoEmail: req.user.email,
        role: req.user.role,
        entity: 'user',
        entityId: String(ins.rows[0].id),
        action: 'create_user',
        field: 'role',
        oldValue: null,
        newValue: role,
        at: now,
        requestId: req.requestId
      });
      return ins.rows[0];
    });
    res.status(201).json({ user: created });
  } catch (err) {
    next(err);
  }
});

const patchUserSchema = z.object({
  active: z.boolean().optional(),
  fullName: z.string().trim().min(2).max(120).optional()
});

router.patch('/users/:id', validateBody(patchUserSchema), async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (req.body.active === false && id === req.user.id) {
      throw new BadRequestError('You cannot deactivate your own admin account');
    }
    const now = await ClockService.now();
    const updated = await withTx(async (client) => {
      const prevRes = await client.query('SELECT id, active, full_name FROM users WHERE id = $1', [id]);
      const prev = prevRes.rows[0];
      if (!prev) throw new NotFoundError('User not found');

      const nextActive = req.body.active ?? prev.active;
      const nextName = req.body.fullName ?? prev.full_name;
      const upd = await client.query(
        `UPDATE users SET active = $2, full_name = $3 WHERE id = $1
         RETURNING id, email, full_name, role, company_id, active, created_at`,
        [id, nextActive, nextName]
      );

      await recordAudit(client, {
        whoUserId: req.user.id,
        whoEmail: req.user.email,
        role: req.user.role,
        entity: 'user',
        entityId: String(id),
        action: 'update_user',
        field: 'active',
        oldValue: String(prev.active),
        newValue: String(nextActive),
        at: now,
        requestId: req.requestId
      });
      return upd.rows[0];
    });
    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

// Companies & Packages
router.get('/companies', async (_req, res, next) => {
  try {
    const result = await pool.query('SELECT id, name, code, created_at FROM companies ORDER BY id');
    res.json({ companies: result.rows });
  } catch (err) {
    next(err);
  }
});

const createCompanySchema = z.object({
  name: z.string().trim().min(2).max(160),
  code: z.string().trim().min(2).max(24)
});

router.post('/companies', validateBody(createCompanySchema), async (req, res, next) => {
  try {
    const { name, code } = req.body;
    const normCode = code.toUpperCase();
    const now = await ClockService.now();
    const created = await withTx(async (client) => {
      const exists = await client.query('SELECT id FROM companies WHERE code = $1', [normCode]);
      if (exists.rowCount > 0) throw new ConflictError('Company code already exists');
      const ins = await client.query(
        `INSERT INTO companies (name, code, created_at)
         VALUES ($1, $2, $3)
         RETURNING id, name, code, created_at`,
        [name, normCode, now.toISOString()]
      );
      return ins.rows[0];
    });
    res.status(201).json({ company: created });
  } catch (err) {
    next(err);
  }
});

router.get('/packages', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT p.id, p.code, p.name, p.location,
              COALESCE(
                json_agg(json_build_object('id', c.id, 'name', c.name, 'code', c.code))
                FILTER (WHERE c.id IS NOT NULL),
                '[]'
              ) AS companies
       FROM packages p
       LEFT JOIN package_contractors pc ON pc.package_id = p.id
       LEFT JOIN companies c ON c.id = pc.company_id
       GROUP BY p.id
       ORDER BY p.code`
    );
    res.json({ packages: result.rows });
  } catch (err) {
    next(err);
  }
});

const createPackageSchema = z.object({
  code: z.string().trim().min(2).max(30),
  name: z.string().trim().min(2).max(200),
  location: z.string().trim().max(200).default('')
});

router.post('/packages', validateBody(createPackageSchema), async (req, res, next) => {
  try {
    const { code, name, location } = req.body;
    const normCode = code.toUpperCase();
    const now = await ClockService.now();
    const created = await withTx(async (client) => {
      const exists = await client.query('SELECT id FROM packages WHERE code = $1', [normCode]);
      if (exists.rowCount > 0) throw new ConflictError('Package code already exists');
      const ins = await client.query(
        `INSERT INTO packages (code, name, location, created_at)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [normCode, name, location, now.toISOString()]
      );
      return ins.rows[0];
    });
    res.status(201).json({ package: created });
  } catch (err) {
    next(err);
  }
});

const assignCompanySchema = z.object({
  companyId: z.number().int().positive()
});

router.post('/packages/:id/assign-company', validateBody(assignCompanySchema), async (req, res, next) => {
  try {
    const packageId = parsePositiveIntId(req.params.id);
    const { companyId } = req.body;
    const [pkg, comp] = await Promise.all([
      pool.query('SELECT id FROM packages WHERE id = $1', [packageId]),
      pool.query('SELECT id FROM companies WHERE id = $1', [companyId])
    ]);
    if (pkg.rowCount === 0) throw new NotFoundError('Package not found');
    if (comp.rowCount === 0) throw new NotFoundError('Company not found');

    await pool.query(
      `INSERT INTO package_contractors (package_id, company_id)
       VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [packageId, companyId]
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/packages/:id/assign-company/:companyId', async (req, res, next) => {
  try {
    const packageId = parsePositiveIntId(req.params.id);
    const companyId = parsePositiveIntId(req.params.companyId, 'companyId');
    const del = await pool.query(
      'DELETE FROM package_contractors WHERE package_id = $1 AND company_id = $2',
      [packageId, companyId]
    );
    if (del.rowCount === 0) throw new NotFoundError('Package contractor assignment not found');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Holidays
router.get('/holidays', async (_req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT id, to_char(holiday_date, 'YYYY-MM-DD') AS holiday_date, name FROM holidays ORDER BY holiday_date ASC"
    );
    res.json({ holidays: result.rows });
  } catch (err) {
    next(err);
  }
});

const holidaySchema = z.object({
  holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  name: z.string().trim().min(2).max(120)
});

router.post('/holidays', validateBody(holidaySchema), async (req, res, next) => {
  try {
    const { holidayDate, name } = req.body;
    const now = await ClockService.now();
    const ins = await pool.query(
      `INSERT INTO holidays (holiday_date, name, created_at)
       VALUES ($1::date, $2, $3)
       ON CONFLICT (holiday_date) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, to_char(holiday_date, 'YYYY-MM-DD') AS holiday_date, name`,
      [holidayDate, name, now.toISOString()]
    );
    res.status(201).json({ holiday: ins.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/holidays/:id', async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    const del = await pool.query('DELETE FROM holidays WHERE id = $1 RETURNING id', [id]);
    if (del.rowCount === 0) throw new NotFoundError('Holiday not found');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Variant D: Officer Leaves
router.get('/leaves', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT l.id, l.officer_id, u1.full_name AS officer_name,
              l.alternate_officer_id, u2.full_name AS alternate_officer_name,
              to_char(l.start_date, 'YYYY-MM-DD') AS start_date,
              to_char(l.end_date, 'YYYY-MM-DD') AS end_date,
              l.reason
       FROM officer_leaves l
       JOIN users u1 ON u1.id = l.officer_id
       JOIN users u2 ON u2.id = l.alternate_officer_id
       ORDER BY l.start_date DESC`
    );
    res.json({ leaves: result.rows });
  } catch (err) {
    next(err);
  }
});

const leaveSchema = z.object({
  officerId: z.number().int().positive(),
  alternateOfficerId: z.number().int().positive(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().max(300).default('')
});

router.post('/leaves', validateBody(leaveSchema), async (req, res, next) => {
  try {
    const { officerId, alternateOfficerId, startDate, endDate, reason } = req.body;
    if (officerId === alternateOfficerId) {
      throw new BadRequestError('Alternate officer must be different from primary officer');
    }
    if (endDate < startDate) {
      throw new BadRequestError('End date must be on or after start date');
    }
    const now = await ClockService.now();
    const ins = await pool.query(
      `INSERT INTO officer_leaves (officer_id, alternate_officer_id, start_date, end_date, reason, created_at)
       VALUES ($1, $2, $3::date, $4::date, $5, $6)
       RETURNING id, officer_id, alternate_officer_id,
                 to_char(start_date, 'YYYY-MM-DD') AS start_date,
                 to_char(end_date, 'YYYY-MM-DD') AS end_date,
                 reason`,
      [officerId, alternateOfficerId, startDate, endDate, reason, now.toISOString()]
    );
    res.status(201).json({ leave: ins.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/leaves/:id', async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    const del = await pool.query('DELETE FROM officer_leaves WHERE id = $1 RETURNING id', [id]);
    if (del.rowCount === 0) throw new NotFoundError('Leave record not found');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Variants & Feature Flags
router.get('/variant', async (_req, res, next) => {
  try {
    const flags = await getFeatureFlags();
    res.json(flags);
  } catch (err) {
    next(err);
  }
});

const variantUpdateSchema = z.object({
  variant: z.enum(['NONE', 'A', 'B', 'C', 'D']).optional(),
  variantA: z.boolean().optional(),
  variantB: z.boolean().optional(),
  variantC: z.boolean().optional(),
  variantD: z.boolean().optional(),
  duplicateThreshold: z.number().min(0).max(1).optional()
});

router.put('/variant', validateBody(variantUpdateSchema), async (req, res, next) => {
  try {
    let flags;
    if (req.body.variant !== undefined) {
      flags = await setActiveVariant(req.body.variant);
    } else {
      flags = await updateFeatureToggles(req.body);
    }
    const now = await ClockService.now();
    await recordAudit(pool, {
      whoUserId: req.user.id,
      whoEmail: req.user.email,
      role: req.user.role,
      entity: 'settings',
      entityId: 'variant',
      action: 'update_variant',
      field: 'variant',
      oldValue: null,
      newValue: JSON.stringify(flags),
      at: now,
      requestId: req.requestId
    });
    res.json(flags);
  } catch (err) {
    next(err);
  }
});

router.post('/run-escalation-sweep', async (_req, res, next) => {
  try {
    const result = await runMaintenanceSweep({ useAdvisoryLock: false });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export const adminRouter = router;
