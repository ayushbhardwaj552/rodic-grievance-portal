import { Router } from 'express';
import { z } from 'zod';
import { pool, withTx } from '../../db/pool.js';
import { requireAuth, requireRoles } from '../../common/middleware/auth.js';
import { validateBody } from '../../common/middleware/validate.js';
import { ClockService } from '../clock/clock.service.js';
import { recordAudit } from '../audit/audit.service.js';
import { BadRequestError } from '../../common/errors.js';

const router = Router();

router.get('/', requireAuth, requireRoles('admin', 'l1_officer', 'l2_officer', 'l3_officer'), async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT r.id, r.category_id, c.name AS category_name, r.package_id, p.code AS package_code,
              p.name AS package_name, r.level, r.officer_id, u.full_name AS officer_name, u.email AS officer_email,
              r.updated_at
       FROM routing_rules r
       JOIN categories c ON c.id = r.category_id
       JOIN packages p ON p.id = r.package_id
       JOIN users u ON u.id = r.officer_id
       ORDER BY p.code, c.id, r.level`
    );
    res.json({ rules: result.rows });
  } catch (err) {
    next(err);
  }
});

const updateRuleSchema = z.object({
  categoryId: z.number().int().positive(),
  packageId: z.number().int().positive(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  officerId: z.number().int().positive()
});

router.put(
  '/',
  requireAuth,
  requireRoles('admin'),
  validateBody(updateRuleSchema),
  async (req, res, next) => {
    try {
      const { categoryId, packageId, level, officerId } = req.body;
      const now = await ClockService.now();

      const updated = await withTx(async (client) => {
        const officerCheck = await client.query(
          'SELECT id, role, full_name FROM users WHERE id = $1 AND active = true',
          [officerId]
        );
        const officer = officerCheck.rows[0];
        if (!officer || !['l1_officer', 'l2_officer', 'l3_officer'].includes(officer.role)) {
          throw new BadRequestError('Selected user must be an active officer');
        }

        const prevRes = await client.query(
          'SELECT id, officer_id FROM routing_rules WHERE category_id = $1 AND package_id = $2 AND level = $3',
          [categoryId, packageId, level]
        );
        const prevOfficerId = prevRes.rows[0]?.officer_id ?? null;

        const upsertRes = await client.query(
          `INSERT INTO routing_rules (category_id, package_id, level, officer_id, updated_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (category_id, package_id, level)
           DO UPDATE SET officer_id = EXCLUDED.officer_id, updated_at = EXCLUDED.updated_at
           RETURNING *`,
          [categoryId, packageId, level, officerId, now.toISOString()]
        );

        await recordAudit(client, {
          whoUserId: req.user.id,
          whoEmail: req.user.email,
          role: req.user.role,
          entity: 'routing_rule',
          entityId: `${packageId}:${categoryId}:L${level}`,
          action: 'update_routing',
          field: 'officer_id',
          oldValue: prevOfficerId,
          newValue: officerId,
          at: now,
          requestId: req.requestId
        });

        return upsertRes.rows[0];
      });

      res.json({
        rule: updated,
        note: 'Routing change applies to new grievances only; existing grievances retain their snapshotted officers.'
      });
    } catch (err) {
      next(err);
    }
  }
);

export const routingRouter = router;
