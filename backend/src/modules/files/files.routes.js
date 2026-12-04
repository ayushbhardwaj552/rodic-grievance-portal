import fs from 'node:fs';
import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { requireAuth, requireRoles } from '../../common/middleware/auth.js';
import { parsePositiveIntId } from '../../common/middleware/validate.js';
import { NotFoundError } from '../../common/errors.js';
import { resolveStoredFilePath } from './files.service.js';

const router = Router();

/**
 * Access-checked download for contractor/public grievance attachments.
 * Contractors may ONLY download attachments belonging to their own company's grievances.
 */
router.get('/attachments/:id', requireAuth, async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);

    const result = await pool.query(
      `SELECT a.id, a.original_name, a.stored_name, a.mime_type, g.company_id
       FROM attachments a
       JOIN grievances g ON g.id = a.grievance_id
       WHERE a.id = $1`,
      [id]
    );

    const row = result.rows[0];
    if (!row) {
      throw new NotFoundError('Attachment not found');
    }
    if (req.user.role === 'contractor' && row.company_id !== req.user.companyId) {
      throw new NotFoundError('Attachment not found');
    }

    const fullPath = resolveStoredFilePath(row.stored_name);
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundError('Stored file missing');
    }

    res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(row.original_name)}"`);
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    next(err);
  }
});

/**
 * Strictly isolated download endpoint for internal officer attachments.
 * Contractors are rejected at middleware level (403) before any DB lookup.
 */
router.get(
  '/internal-attachments/:id',
  requireAuth,
  requireRoles('l1_officer', 'l2_officer', 'l3_officer', 'admin'),
  async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);

      const result = await pool.query(
        'SELECT id, original_name, stored_name, mime_type FROM internal_attachments WHERE id = $1',
        [id]
      );
      const row = result.rows[0];
      if (!row) {
        throw new NotFoundError('Internal attachment not found');
      }

      const fullPath = resolveStoredFilePath(row.stored_name);
      if (!fs.existsSync(fullPath)) {
        throw new NotFoundError('Stored file missing');
      }

      res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(row.original_name)}"`);
      fs.createReadStream(fullPath).pipe(res);
    } catch (err) {
      next(err);
    }
  }
);

export const filesRouter = router;
