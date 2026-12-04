import { Router } from 'express';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { pool, withTx } from '../../db/pool.js';
import { requireAuth, requireRoles } from '../../common/middleware/auth.js';
import { parsePositiveIntId, validateBody } from '../../common/middleware/validate.js';
import { ClockService } from '../clock/clock.service.js';
import { toIstParts, pad2 } from '../sla/ist.js';
import { recordAudit } from '../audit/audit.service.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors.js';

const router = Router();

function formatIst(dateVal) {
  if (!dateVal) return 'N/A';
  const p = toIstParts(new Date(dateVal));
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)} IST`;
}

/**
 * Stretch 1: Acknowledgement-Letter PDF with grievance number and snapshotted SLAs.
 * Scoped by company_id for contractors; excludes internal notes.
 */
router.get('/grievances/:id/ack-pdf', requireAuth, async (req, res, next) => {
  try {
    const id = parsePositiveIntId(req.params.id);

    const params = [id];
    let where = 'WHERE g.id = $1';
    if (req.user.role === 'contractor') {
      where += ' AND g.company_id = $2';
      params.push(req.user.companyId);
    }

    const gRes = await pool.query(
      `SELECT g.id, g.grievance_number, g.subject, g.description, g.amount, g.reference_no,
              g.status, g.current_level, g.submitted_at, g.sla_start_at, g.ack_due,
              g.deadline_original, g.deadline_current,
              c.name AS company_name, p.code AS package_code, p.name AS package_name,
              cat.name AS category_name,
              u1.full_name AS l1_name, u2.full_name AS l2_name, u3.full_name AS l3_name,
              cu.full_name AS current_officer_name
       FROM grievances g
       JOIN companies c ON c.id = g.company_id
       JOIN packages p ON p.id = g.package_id
       JOIN categories cat ON cat.id = g.category_id
       JOIN users u1 ON u1.id = g.l1_officer_id
       JOIN users u2 ON u2.id = g.l2_officer_id
       JOIN users u3 ON u3.id = g.l3_officer_id
       JOIN users cu ON cu.id = g.current_officer_id
       ${where}`,
      params
    );

    const g = gRes.rows[0];
    if (!g) {
      throw new NotFoundError('Grievance not found');
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${g.grievance_number}-acknowledgement.pdf"`);

    const doc = new PDFDocument({ margin: 50 });
    doc.pipe(res);

    doc.fontSize(16).text('RODIC INFRASTRUCTURE CONSULTANTS', { align: 'center' });
    doc.fontSize(12).text('Contractor Grievance Redressal Acknowledgement', { align: 'center' });
    doc.moveDown(1);
    doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
    doc.moveDown(1);

    const rows = [
      ['Grievance Number', g.grievance_number],
      ['Status / Level', `${g.status} (Level ${g.current_level})`],
      ['Contractor Company', g.company_name],
      ['Package', `${g.package_code} — ${g.package_name}`],
      ['Category', g.category_name],
      ['Reference No.', g.reference_no || 'N/A'],
      ['Claim Amount (INR)', g.amount != null ? `INR ${Number(g.amount).toLocaleString('en-IN')}` : 'N/A'],
      ['Subject', g.subject],
      ['Submitted At', formatIst(g.submitted_at)],
      ['SLA Start', formatIst(g.sla_start_at)],
      ['Acknowledgement Due', formatIst(g.ack_due)],
      ['Original Deadline', formatIst(g.deadline_original)],
      ['Current Deadline', formatIst(g.deadline_current)],
      ['Assigned Officer', g.current_officer_name],
      ['Escalation Matrix', `L1: ${g.l1_name} | L2: ${g.l2_name} | L3: ${g.l3_name}`]
    ];

    doc.fontSize(10);
    for (const [label, value] of rows) {
      doc.font('Helvetica-Bold').text(`${label}: `, { continued: true });
      doc.font('Helvetica').text(String(value));
      doc.moveDown(0.3);
    }

    doc.moveDown(0.6);
    doc.font('Helvetica-Bold').text('Summary Description:');
    doc.font('Helvetica').text(g.description);

    doc.moveDown(1.5);
    doc.fontSize(8).fillColor('#666666').text(
      'System-generated acknowledgement under Rodic SLA Grievance Redressal Policy. Deadlines exclude Sundays, 2nd & 4th Saturdays, and notified holidays.',
      { align: 'center' }
    );

    doc.end();
  } catch (err) {
    next(err);
  }
});

/**
 * Stretch 2: Contractor satisfaction rating at closure.
 */
const ratingSchema = z.object({
  rating: z.number().int().min(1).max(5),
  feedback: z.string().trim().max(1000).optional()
});

router.post(
  '/grievances/:id/rating',
  requireAuth,
  requireRoles('contractor'),
  validateBody(ratingSchema),
  async (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      const now = await ClockService.now();

      const saved = await withTx(async (client) => {
        const gRes = await client.query(
          'SELECT id, status FROM grievances WHERE id = $1 AND company_id = $2',
          [id, req.user.companyId]
        );
        const g = gRes.rows[0];
        if (!g) throw new NotFoundError('Grievance not found');
        if (g.status !== 'Closed') {
          throw new BadRequestError('Satisfaction rating can only be submitted after closure');
        }

        const existing = await client.query('SELECT id FROM grievance_ratings WHERE grievance_id = $1', [id]);
        if (existing.rowCount > 0) {
          throw new ConflictError('Grievance has already been rated');
        }

        const ins = await client.query(
          `INSERT INTO grievance_ratings (grievance_id, rated_by_user_id, rating, feedback, created_at)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, grievance_id, rating, feedback, created_at`,
          [id, req.user.id, req.body.rating, req.body.feedback ?? null, now.toISOString()]
        );

        await recordAudit(client, {
          whoUserId: req.user.id,
          whoEmail: req.user.email,
          role: req.user.role,
          entity: 'grievance',
          entityId: String(id),
          action: 'submit_rating',
          field: 'rating',
          oldValue: null,
          newValue: String(req.body.rating),
          at: now,
          requestId: req.requestId
        });

        return ins.rows[0];
      });

      res.status(201).json({ rating: saved });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Stretch 3: Excel register export (explicit whitelist, strictly excludes internal notes & attachments).
 */
router.get('/register.xlsx', requireAuth, async (req, res, next) => {
  try {
    const params = [];
    let where = '';
    if (req.user.role === 'contractor') {
      where = 'WHERE g.company_id = $1';
      params.push(req.user.companyId);
    }

    // Explicitly whitelisted public columns only; internal_notes is NEVER joined or read.
    const rowsRes = await pool.query(
      `SELECT g.grievance_number, c.name AS company_name, p.code AS package_code,
              cat.name AS category_name, g.subject, g.amount, g.reference_no,
              g.status, g.current_level, cu.full_name AS current_officer_name,
              g.submitted_at, g.deadline_original, g.deadline_current,
              g.sla_mode, g.paused_working_days, g.paused_working_minutes,
              g.resolved_at, g.closed_at, g.breached
       FROM grievances g
       JOIN companies c ON c.id = g.company_id
       JOIN packages p ON p.id = g.package_id
       JOIN categories cat ON cat.id = g.category_id
       JOIN users cu ON cu.id = g.current_officer_id
       ${where}
       ORDER BY g.id DESC`,
      params
    );

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Grievance Register');

    ws.columns = [
      { header: 'Grievance No', key: 'grievance_number', width: 18 },
      { header: 'Contractor', key: 'company_name', width: 28 },
      { header: 'Package', key: 'package_code', width: 12 },
      { header: 'Category', key: 'category_name', width: 24 },
      { header: 'Subject', key: 'subject', width: 38 },
      { header: 'Amount (INR)', key: 'amount', width: 16 },
      { header: 'Reference No', key: 'reference_no', width: 18 },
      { header: 'Status', key: 'status', width: 20 },
      { header: 'Level', key: 'current_level', width: 8 },
      { header: 'Assigned Officer', key: 'current_officer_name', width: 28 },
      { header: 'SLA Mode', key: 'sla_mode', width: 10 },
      { header: 'Submitted (IST)', key: 'submitted_ist', width: 22 },
      { header: 'Original Deadline (IST)', key: 'deadline_original_ist', width: 22 },
      { header: 'Current Deadline (IST)', key: 'deadline_current_ist', width: 22 },
      { header: 'Paused Time', key: 'paused_time', width: 18 },
      { header: 'Resolved (IST)', key: 'resolved_ist', width: 22 },
      { header: 'Breached', key: 'breached', width: 10 }
    ];

    for (const r of rowsRes.rows) {
      const pausedTime =
        r.sla_mode === 'hours'
          ? `${r.paused_working_minutes ?? 0} mins (${((r.paused_working_minutes ?? 0) / 60).toFixed(1)} hrs)`
          : `${r.paused_working_days ?? 0} working day(s)`;

      ws.addRow({
        grievance_number: r.grievance_number,
        company_name: r.company_name,
        package_code: r.package_code,
        category_name: r.category_name,
        subject: r.subject,
        amount: r.amount != null ? Number(r.amount) : '',
        reference_no: r.reference_no || '',
        status: r.status,
        current_level: `L${r.current_level}`,
        current_officer_name: r.current_officer_name,
        sla_mode: r.sla_mode || 'days',
        submitted_ist: formatIst(r.submitted_at),
        deadline_original_ist: formatIst(r.deadline_original),
        deadline_current_ist: formatIst(r.deadline_current),
        paused_time: pausedTime,
        resolved_ist: formatIst(r.resolved_at),
        breached: r.breached ? 'Yes' : 'No'
      });
    }

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="grievance-register.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

export const exportRouter = router;
