import { Router } from 'express';
import { z } from 'zod';
import { pool, withTx } from '../../db/pool.js';
import { requireAuth, requireRoles } from '../../common/middleware/auth.js';
import { ClockService } from '../clock/clock.service.js';
import { recordAudit } from '../audit/audit.service.js';
import { cleanupUploadedFiles, uploadMiddleware } from '../files/files.service.js';
import { parsePositiveIntId } from '../../common/middleware/validate.js';
import { BadRequestError, NotFoundError } from '../../common/errors.js';

const router = Router({ mergeParams: true });

const createNoteSchema = z.object({
  body: z.string().trim().min(1).max(5000)
});

/**
 * Isolated internal notes router mounted at /api/grievances/:id/internal-notes
 * Strictly blocked for contractors at middleware level.
 */
router.use(requireAuth, requireRoles('l1_officer', 'l2_officer', 'l3_officer', 'admin'));

router.get('/', async (req, res, next) => {
  try {
    const grievanceId = parsePositiveIntId(req.params.id);

    const exists = await pool.query('SELECT id FROM grievances WHERE id = $1', [grievanceId]);
    if (exists.rowCount === 0) {
      throw new NotFoundError('Grievance not found');
    }

    const notesRes = await pool.query(
      `SELECT n.id, n.grievance_id, n.author_user_id, u.full_name AS author_name, u.role AS author_role,
              n.body, n.created_at
       FROM internal_notes n
       JOIN users u ON u.id = n.author_user_id
       WHERE n.grievance_id = $1
       ORDER BY n.created_at ASC, n.id ASC`,
      [grievanceId]
    );

    const attRes = await pool.query(
      `SELECT id, internal_note_id, original_name, mime_type, size_bytes, created_at
       FROM internal_attachments
       WHERE grievance_id = $1
       ORDER BY id ASC`,
      [grievanceId]
    );

    const attsByNote = new Map();
    for (const a of attRes.rows) {
      const list = attsByNote.get(a.internal_note_id) ?? [];
      list.push({
        id: a.id,
        originalName: a.original_name,
        mimeType: a.mime_type,
        sizeBytes: a.size_bytes,
        createdAt: a.created_at
      });
      attsByNote.set(a.internal_note_id, list);
    }

    res.json({
      internalNotes: notesRes.rows.map((n) => ({
        id: n.id,
        grievanceId: n.grievance_id,
        authorUserId: n.author_user_id,
        authorName: n.author_name,
        authorRole: n.author_role,
        body: n.body,
        createdAt: n.created_at,
        attachments: attsByNote.get(n.id) ?? []
      }))
    });
  } catch (err) {
    await cleanupUploadedFiles(req.files);
    next(err);
  }
});

router.post('/', uploadMiddleware.array('files', 5), async (req, res, next) => {
  try {
    const grievanceId = parsePositiveIntId(req.params.id);

    const parsed = createNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new BadRequestError('Validation failed', parsed.error.flatten());
    }

    const now = await ClockService.now();

    const created = await withTx(async (client) => {
      const exists = await client.query('SELECT id FROM grievances WHERE id = $1', [grievanceId]);
      if (exists.rowCount === 0) {
        throw new NotFoundError('Grievance not found');
      }

      const noteRes = await client.query(
        `INSERT INTO internal_notes (grievance_id, author_user_id, body, created_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id, grievance_id, author_user_id, body, created_at`,
        [grievanceId, req.user.id, parsed.data.body, now.toISOString()]
      );
      const note = noteRes.rows[0];

      const files = req.files ?? [];
      const savedAttachments = [];
      for (const f of files) {
        const attRes = await client.query(
          `INSERT INTO internal_attachments (
            grievance_id, internal_note_id, uploaded_by_user_id,
            original_name, stored_name, mime_type, size_bytes, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          RETURNING id, original_name, mime_type, size_bytes, created_at`,
          [grievanceId, note.id, req.user.id, f.originalname, f.filename, f.mimetype, f.size, now.toISOString()]
        );
        savedAttachments.push(attRes.rows[0]);
      }

      await recordAudit(client, {
        whoUserId: req.user.id,
        whoEmail: req.user.email,
        role: req.user.role,
        entity: 'internal_note',
        entityId: String(note.id),
        action: 'create_internal_note',
        field: String(grievanceId),
        oldValue: null,
        newValue: '[INTERNAL_NOTE_CREATED]',
        at: now,
        requestId: req.requestId
      });

      return { note, attachments: savedAttachments };
    });

    res.status(201).json({
      internalNote: {
        id: created.note.id,
        grievanceId: created.note.grievance_id,
        authorUserId: created.note.author_user_id,
        authorName: req.user.fullName,
        authorRole: req.user.role,
        body: created.note.body,
        createdAt: created.note.created_at,
        attachments: created.attachments.map((a) => ({
          id: a.id,
          originalName: a.original_name,
          mimeType: a.mime_type,
          sizeBytes: a.size_bytes,
          createdAt: a.created_at
        }))
      }
    });
  } catch (err) {
    await cleanupUploadedFiles(req.files);
    next(err);
  }
});

export const notesRouter = router;
