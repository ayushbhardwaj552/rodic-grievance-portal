import bcrypt from 'bcryptjs';
import { adminPool } from './pool.js';
import { env } from '../config/env.js';
import { logger } from '../common/logger.js';
import { ClockService } from '../modules/clock/clock.service.js';
import { SlaEngine } from '../modules/sla/slaEngine.js';

const SEED_LOCK_KEY = 99887767;
export const DEMO_PASSWORD = 'Password@123';

export async function runSeed() {
  const client = await adminPool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [SEED_LOCK_KEY]);

    const existingUsers = await client.query('SELECT COUNT(*)::text AS count FROM users');
    if (Number(existingUsers.rows[0]?.count ?? '0') > 0) {
      logger.info('seed_skipped_already_populated');
      return;
    }

    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    const now = await ClockService.now(client);

    await client.query('BEGIN');
    try {
      const compRes = await client.query(
        `INSERT INTO companies (name, code) VALUES
          ('Apex Infra Builders Pvt Ltd', 'APEX'),
          ('Vanguard Civil Works Ltd', 'VANGUARD')
         RETURNING id, code`
      );
      const companyByCode = Object.fromEntries(compRes.rows.map((r) => [r.code, r.id]));

      const userRes = await client.query(
        `INSERT INTO users (email, password_hash, full_name, role, company_id) VALUES
          ('contractor1@apexinfra.com', $1, 'Rohan Mehta (Apex Infra)', 'contractor', $2),
          ('contractor2@vanguard.com', $1, 'Priya Nair (Vanguard Civil)', 'contractor', $3),
          ('l1.pkg1@rodic.in', $1, 'Arjun Sharma (L1 Package Engineer)', 'l1_officer', NULL),
          ('l1.pkg3@rodic.in', $1, 'Neha Verma (L1 Package Engineer)', 'l1_officer', NULL),
          ('l2.director@rodic.in', $1, 'Vikram Malhotra (L2 Project Director)', 'l2_officer', NULL),
          ('l2.alt@rodic.in', $1, 'Sandeep Kulkarni (L2 Alternate Director)', 'l2_officer', NULL),
          ('l3.chief@rodic.in', $1, 'Dr. K. Rajagopal (L3 Chief Engineer)', 'l3_officer', NULL),
          ('admin@rodic.in', $1, 'System Administrator', 'admin', NULL)
         RETURNING id, email`,
        [passwordHash, companyByCode['APEX'], companyByCode['VANGUARD']]
      );
      const userByEmail = Object.fromEntries(userRes.rows.map((r) => [r.email, r.id]));

      const pkgRes = await client.query(
        `INSERT INTO packages (code, name, location) VALUES
          ('PKG-01', 'NH-48 Six-Laning Corridor', 'Jaipur–Kishangarh'),
          ('PKG-02', 'Metro Phase II Elevated Viaduct', 'Ahmedabad East'),
          ('PKG-03', 'Bulk Water Transmission & WTP', 'Pune Ring')
         RETURNING id, code`
      );
      const pkgByCode = Object.fromEntries(pkgRes.rows.map((r) => [r.code, r.id]));

      await client.query(
        `INSERT INTO package_contractors (package_id, company_id) VALUES
          ($1, $4),
          ($2, $4),
          ($2, $5),
          ($3, $5)`,
        [
          pkgByCode['PKG-01'],
          pkgByCode['PKG-02'],
          pkgByCode['PKG-03'],
          companyByCode['APEX'],
          companyByCode['VANGUARD']
        ]
      );

      const catRes = await client.query(
        `INSERT INTO categories (slug, name) VALUES
          ('payment_delay', 'Payment delay'),
          ('rfi_inspection_delay', 'RFI or inspection delay'),
          ('drawing_approval_delay', 'Drawing approval delay'),
          ('land_site_hindrance', 'Land or site hindrance'),
          ('utility_shifting', 'Utility shifting'),
          ('extension_of_time', 'Extension of time'),
          ('other', 'Other')
         RETURNING id, slug`
      );
      const catBySlug = Object.fromEntries(catRes.rows.map((r) => [r.slug, r.id]));

      for (const cat of catRes.rows) {
        for (const pkg of pkgRes.rows) {
          const l1Id = pkg.code === 'PKG-03' ? userByEmail['l1.pkg3@rodic.in'] : userByEmail['l1.pkg1@rodic.in'];
          const l2Id = userByEmail['l2.director@rodic.in'];
          const l3Id = userByEmail['l3.chief@rodic.in'];
          await client.query(
            `INSERT INTO routing_rules (category_id, package_id, level, officer_id) VALUES
              ($1, $2, 1, $3),
              ($1, $2, 2, $4),
              ($1, $2, 3, $5)`,
            [cat.id, pkg.id, l1Id, l2Id, l3Id]
          );
        }
      }

      const holidaysList = [
        ['2026-01-26', 'Republic Day'],
        ['2026-08-15', 'Independence Day'],
        ['2026-10-02', 'Gandhi Jayanti'],
        ['2026-12-07', 'Regional Foundation Day (Monday)'],
        ['2027-01-26', 'Republic Day 2027']
      ];
      for (const [d, name] of holidaysList) {
        await client.query(
          'INSERT INTO holidays (holiday_date, name) VALUES ($1::date, $2) ON CONFLICT (holiday_date) DO NOTHING',
          [d, name]
        );
      }
      const holidaySet = new Set(holidaysList.map((h) => h[0]));

      const v = env.VARIANT;
      await client.query(
        `INSERT INTO settings (key, value) VALUES
          ('variant', $1::jsonb),
          ('variantA_high_value_skip_l1', $2::jsonb),
          ('variantB_working_hours_sla', $3::jsonb),
          ('variantC_reopen_cap_to_l3', $4::jsonb),
          ('variantD_officer_leave_reroute', $5::jsonb),
          ('duplicate_similarity_threshold', $6::jsonb)
         ON CONFLICT (key) DO NOTHING`,
        [
          JSON.stringify(v),
          JSON.stringify(v === 'A'),
          JSON.stringify(v === 'B'),
          JSON.stringify(v === 'C'),
          JSON.stringify(v === 'D'),
          JSON.stringify(env.DUPLICATE_SIMILARITY_THRESHOLD)
        ]
      );

      // Seed representative grievances across levels, statuses, and ageing buckets
      const l1Pkg1 = userByEmail['l1.pkg1@rodic.in'];
      const l1Pkg3 = userByEmail['l1.pkg3@rodic.in'];
      const l2Dir = userByEmail['l2.director@rodic.in'];
      const l3Chief = userByEmail['l3.chief@rodic.in'];

      const sampleSpecs = [
        {
          daysAgo: 2,
          companyId: companyByCode['APEX'],
          userId: userByEmail['contractor1@apexinfra.com'],
          pkgId: pkgByCode['PKG-01'],
          catId: catBySlug['payment_delay'],
          subject: 'IPC-14 Running Account Bill payment delayed beyond 30 days',
          desc: 'Certified IPC-14 submitted on 10th; awaiting release of Rs 18.5 lakh.',
          amount: 1850000,
          ref: 'IPC-14/NH48',
          l1: l1Pkg1,
          level: 1,
          officer: l1Pkg1,
          status: 'Submitted'
        },
        {
          daysAgo: 4,
          companyId: companyByCode['APEX'],
          userId: userByEmail['contractor1@apexinfra.com'],
          pkgId: pkgByCode['PKG-02'],
          catId: catBySlug['drawing_approval_delay'],
          subject: 'Pier P-22 reinforcement GFC drawing approval pending',
          desc: 'Submittal rev-2 uploaded; pile cap rebar work is stalled awaiting approval.',
          amount: null,
          ref: 'DWG-P22-R2',
          l1: l1Pkg1,
          level: 1,
          officer: l1Pkg1,
          status: 'Awaiting contractor',
          pausedDaysAgo: 1
        },
        {
          daysAgo: 12,
          companyId: companyByCode['VANGUARD'],
          userId: userByEmail['contractor2@vanguard.com'],
          pkgId: pkgByCode['PKG-03'],
          catId: catBySlug['utility_shifting'],
          subject: 'HT 33kV overhead line shifting clearance near WTP intake',
          desc: 'DISCOM joint survey completed; excavation blocked until shutdown permit.',
          amount: 940000,
          ref: 'UTL-WTP-09',
          l1: l1Pkg3,
          level: 2,
          officer: l2Dir,
          status: 'Under review'
        },
        {
          daysAgo: 22,
          companyId: companyByCode['VANGUARD'],
          userId: userByEmail['contractor2@vanguard.com'],
          pkgId: pkgByCode['PKG-02'],
          catId: catBySlug['land_site_hindrance'],
          subject: 'ROW encroachment at Ch 14+200 blocking viaduct foundation',
          desc: 'Joint verification report filed; police & revenue clearance pending.',
          amount: 3200000,
          ref: 'ROW-14200',
          l1: l1Pkg1,
          level: 3,
          officer: l3Chief,
          status: 'Under review'
        },
        {
          daysAgo: 9,
          companyId: companyByCode['APEX'],
          userId: userByEmail['contractor1@apexinfra.com'],
          pkgId: pkgByCode['PKG-01'],
          catId: catBySlug['rfi_inspection_delay'],
          subject: 'RFI-312 DBM layer compaction testing witness delay',
          desc: 'QA lab test cleared; formal RFI sign-off completed after re-inspection.',
          amount: null,
          ref: 'RFI-312',
          l1: l1Pkg1,
          level: 1,
          officer: l1Pkg1,
          status: 'Resolved',
          resolvedDaysAgo: 2
        }
      ];

      for (const s of sampleSpecs) {
        const subAt = new Date(now.getTime() - s.daysAgo * 86400_000);
        const sla = SlaEngine.computeInitial({
          submittedAt: subAt,
          startLevel: s.level,
          holidays: holidaySet,
          mode: 'days'
        });

        const seqRes = await client.query(
          "SELECT nextval(pg_get_serial_sequence('grievances', 'id')) AS next_id"
        );
        const gid = Number(seqRes.rows[0].next_id);
        const gnum = `GRV-2026-${String(gid).padStart(4, '0')}`;

        const pausedAt = s.pausedDaysAgo ? new Date(now.getTime() - s.pausedDaysAgo * 86400_000) : null;
        const resolvedAt = s.resolvedDaysAgo ? new Date(now.getTime() - s.resolvedDaysAgo * 86400_000) : null;
        const ackAt = s.status !== 'Submitted' ? new Date(subAt.getTime() + 4 * 3600_000) : null;

        await client.query(
          `INSERT INTO grievances (
            id, grievance_number, company_id, created_by_user_id, package_id, category_id,
            subject, description, amount, reference_no,
            l1_officer_id, l2_officer_id, l3_officer_id, current_officer_id, current_level,
            status, submitted_at, sla_start_at, ack_due, acknowledged_at,
            deadline_original, deadline_current, paused_at, resolved_at, resolution_summary,
            created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10,
            $11, $12, $13, $14, $15,
            $16, $17, $18, $19, $20,
            $21, $22, $23, $24, $25,
            $17, $26
          )`,
          [
            gid,
            gnum,
            s.companyId,
            s.userId,
            s.pkgId,
            s.catId,
            s.subject,
            s.desc,
            s.amount,
            s.ref,
            s.l1,
            l2Dir,
            l3Chief,
            s.officer,
            s.level,
            s.status,
            subAt.toISOString(),
            sla.slaStartAt.toISOString(),
            sla.ackDue.toISOString(),
            ackAt ? ackAt.toISOString() : null,
            sla.deadlineOriginal.toISOString(),
            sla.deadlineCurrent.toISOString(),
            pausedAt ? pausedAt.toISOString() : null,
            resolvedAt ? resolvedAt.toISOString() : null,
            resolvedAt ? 'RFI signed off and joint compaction record uploaded.' : null,
            now.toISOString()
          ]
        );

        await client.query(
          `INSERT INTO grievance_events (
            grievance_id, event_type, to_status, to_level, actor_user_id,
            original_officer_id, actual_officer_id, notes, created_at
          ) VALUES ($1, 'submitted', 'Submitted', 1, $2, $3, $3, 'Grievance submitted', $4)`,
          [gid, s.userId, s.l1, subAt.toISOString()]
        );

        if (s.level > 1) {
          await client.query(
            `INSERT INTO escalations (
              grievance_id, from_level, to_level, from_officer_id, to_officer_id,
              actual_to_officer_id, reason, escalated_at, new_deadline
            ) VALUES ($1, 1, 2, $2, $3, $3, 'Seeded escalation history', $4, $5)`,
            [gid, s.l1, l2Dir, new Date(subAt.getTime() + 7 * 86400_000).toISOString(), sla.deadlineCurrent.toISOString()]
          );
        }

        // Seed an internal note on the first grievance to prove isolation in UI & tests
        if (gid === 1) {
          await client.query(
            `INSERT INTO internal_notes (grievance_id, author_user_id, body, created_at)
             VALUES ($1, $2, 'INTERNAL ONLY: Verify finance withholding memo before releasing IPC-14.', $3)`,
            [gid, s.l1, now.toISOString()]
          );
        }
      }

      await client.query('COMMIT');
      logger.info('seed_completed');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [SEED_LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}
