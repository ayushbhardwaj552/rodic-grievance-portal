import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRoles } from '../../common/middleware/auth.js';
import { validateBody, parsePositiveIntId } from '../../common/middleware/validate.js';
import { cleanupUploadedFiles, uploadMiddleware } from '../files/files.service.js';
import { findDuplicateCandidates } from '../duplicates/duplicates.service.js';
import { getAuditForGrievance } from '../audit/audit.service.js';
import {
  acceptResolution,
  acknowledgeGrievance,
  contractorReply,
  createGrievance,
  disputeResolution,
  getGrievanceDetail,
  listGrievances,
  requestContractorInfo,
  resolveGrievance,
  startReviewGrievance
} from './grievance.service.js';
import { BadRequestError } from '../../common/errors.js';
import { pool } from '../../db/pool.js';

const router = Router();

router.get('/meta', requireAuth, async (req, res, next) => {
  try {
    const [cats, pkgs] = await Promise.all([
      pool.query('SELECT id, slug, name FROM categories WHERE active = TRUE ORDER BY id'),
      req.user.role === 'contractor'
        ? pool.query(
            `SELECT p.id, p.code, p.name, p.location
             FROM packages p
             JOIN package_contractors pc ON pc.package_id = p.id
             WHERE pc.company_id = $1
             ORDER BY p.code`,
            [req.user.companyId]
          )
        : pool.query('SELECT id, code, name, location FROM packages ORDER BY code')
    ]);
    res.json({ categories: cats.rows, packages: pkgs.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/check-duplicates', requireAuth, requireRoles('contractor'), async (req, res, next) => {
  try {
    const packageId = Number(req.query.packageId);
    const categoryId = Number(req.query.categoryId);
    const subject = typeof req.query.subject === 'string' ? req.query.subject.trim() : '';

    if (!packageId || !categoryId || subject.length < 3) {
      res.json({ duplicates: [] });
      return;
    }

    const duplicates = await findDuplicateCandidates({
      companyId: req.user.companyId,
      packageId,
      categoryId,
      subject
    });
    res.json({ duplicates });
  } catch (err) {
    next(err);
  }
});

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const grievances = await listGrievances({
      user: req.user,
      filters: {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        level: typeof req.query.level === 'string' ? req.query.level : undefined,
        packageId: typeof req.query.packageId === 'string' ? req.query.packageId : undefined,
        categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        scope: typeof req.query.scope === 'string' ? req.query.scope : undefined
      }
    });
    res.json({ grievances });
  } catch (err) {
    next(err);
  }
});

const createGrievanceSchema = z.object({
  packageId: z.coerce.number().int().positive(),
  categoryId: z.coerce.number().int().positive(),
  subject: z.string().trim().min(5).max(300),
  description: z.string().trim().min(10).max(5000),
  amount: z.preprocess(
    (v) => (v === '' || v === undefined || v === null ? null : Number(v)),
    z.number().nonnegative().nullable()
  ),
  referenceNo: z.string().trim().max(100).optional().nullable(),
  linkedGrievanceId: z.preprocess(
    (v) => (v === '' || v === undefined || v === null ? null : Number(v)),
    z.number().int().positive().nullable()
  )
});

router.post(
  '/',
  requireAuth,
  requireRoles('contractor'),
  uploadMiddleware.array('files', 5),
  async (req, res, next) => {
    try {
      const parsed = createGrievanceSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Validation failed', parsed.error.flatten());
      }
      const created = await createGrievance({
        user: req.user,
        input: parsed.data,
        files: req.files ?? [],
        requestId: req.requestId
      });
      const detail = await getGrievanceDetail({ id: created.id, user: req.user });
      res.status(201).json(detail);
    } catch (err) {
      await cleanupUploadedFiles(req.files);
      next(err);
    }
  }
);

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    const detail = await getGrievanceDetail({ id, user: req.user });
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/audit', requireAuth, async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    // Enforce company scoping for contractors before returning any audit logs
    await getGrievanceDetail({ id, user: req.user });
    const includeInternal = req.user.role !== 'contractor';
    const logs = await getAuditForGrievance(id, { includeInternal });
    res.json({ audit: logs });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/acknowledge',
  requireAuth,
  requireRoles('l1_officer', 'l2_officer', 'l3_officer', 'admin'),
  async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      await acknowledgeGrievance({ id, user: req.user, requestId: req.requestId });
      res.json(await getGrievanceDetail({ id, user: req.user }));
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/review',
  requireAuth,
  requireRoles('l1_officer', 'l2_officer', 'l3_officer', 'admin'),
  async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      await startReviewGrievance({ id, user: req.user, requestId: req.requestId });
      res.json(await getGrievanceDetail({ id, user: req.user }));
    } catch (err) {
      next(err);
    }
  }
);

const messageSchema = z.object({
  message: z.string().trim().min(2).max(5000)
});

router.post(
  '/:id/request-info',
  requireAuth,
  requireRoles('l1_officer', 'l2_officer', 'l3_officer', 'admin'),
  validateBody(messageSchema),
  async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      await requestContractorInfo({
        id,
        user: req.user,
        message: req.body.message,
        requestId: req.requestId
      });
      res.json(await getGrievanceDetail({ id, user: req.user }));
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/reply',
  requireAuth,
  requireRoles('contractor'),
  uploadMiddleware.array('files', 5),
  async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      const parsed = messageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Reply message is required', parsed.error.flatten());
      }
      await contractorReply({
        id,
        user: req.user,
        message: parsed.data.message,
        files: req.files ?? [],
        requestId: req.requestId
      });
      res.json(await getGrievanceDetail({ id, user: req.user }));
    } catch (err) {
      await cleanupUploadedFiles(req.files);
      next(err);
    }
  }
);

router.post(
  '/:id/resolve',
  requireAuth,
  requireRoles('l1_officer', 'l2_officer', 'l3_officer', 'admin'),
  uploadMiddleware.array('files', 5),
  async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      const parsed = messageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Written resolution reply is required', parsed.error.flatten());
      }
      await resolveGrievance({
        id,
        user: req.user,
        resolutionReply: parsed.data.message,
        files: req.files ?? [],
        requestId: req.requestId
      });
      res.json(await getGrievanceDetail({ id, user: req.user }));
    } catch (err) {
      await cleanupUploadedFiles(req.files);
      next(err);
    }
  }
);

router.post(
  '/:id/accept',
  requireAuth,
  requireRoles('contractor'),
  async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      await acceptResolution({ id, user: req.user, requestId: req.requestId });
      res.json(await getGrievanceDetail({ id, user: req.user }));
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/dispute',
  requireAuth,
  requireRoles('contractor'),
  validateBody(messageSchema),
  async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      await disputeResolution({
        id,
        user: req.user,
        reason: req.body.message,
        requestId: req.requestId
      });
      res.json(await getGrievanceDetail({ id, user: req.user }));
    } catch (err) {
      next(err);
    }
  }
);

export const grievancesRouter = router;
