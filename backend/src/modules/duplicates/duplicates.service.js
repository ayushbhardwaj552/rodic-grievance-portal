import { pool } from '../../db/pool.js';
import { ClockService } from '../clock/clock.service.js';
import { getFeatureFlags } from '../admin/settings.service.js';

export async function findDuplicateCandidates({ companyId, packageId, categoryId, subject, excludeId = null }) {
  const now = await ClockService.now();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const flags = await getFeatureFlags();
  const threshold = flags.duplicateThreshold;

  const res = await pool.query(
    `SELECT id, grievance_number, subject, status, current_level, submitted_at,
            similarity(subject, $4) AS sim_score
     FROM grievances
     WHERE company_id = $1
       AND package_id = $2
       AND category_id = $3
       AND submitted_at >= $5
       AND ($6::int IS NULL OR id <> $6)
       AND similarity(subject, $4) >= $7
     ORDER BY sim_score DESC, submitted_at DESC
     LIMIT 5`,
    [companyId, packageId, categoryId, subject, thirtyDaysAgo.toISOString(), excludeId, threshold]
  );

  return res.rows.map((r) => ({
    id: r.id,
    grievanceNumber: r.grievance_number,
    subject: r.subject,
    status: r.status,
    currentLevel: r.current_level,
    submittedAt: r.submitted_at,
    similarity: Number(Number(r.sim_score).toFixed(2))
  }));
}
