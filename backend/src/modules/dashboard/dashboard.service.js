import { pool } from '../../db/pool.js';
import { ClockService } from '../clock/clock.service.js';
import { getHolidaysSet } from '../sla/holidays.helper.js';
import { ageingWorkingDays, workingDaysBetween } from '../sla/calendar.js';

export async function getDashboardMetrics({ user }) {
  const now = await ClockService.now();
  const holidays = await getHolidaysSet();

  const isContractor = user.role === 'contractor';
  const companyFilter = isContractor ? 'WHERE g.company_id = $1' : '';
  const params = isContractor ? [user.companyId] : [];

  const rowsRes = await pool.query(
    `SELECT g.id, g.status, g.current_level, g.category_id, cat.name AS category_name,
            g.submitted_at, g.sla_start_at, g.resolved_at, g.paused_working_days,
            g.breached, g.current_officer_id, g.l1_officer_id, g.l2_officer_id, g.l3_officer_id
     FROM grievances g
     JOIN categories cat ON cat.id = g.category_id
     ${companyFilter}`,
    params
  );

  const openStatuses = new Set(['Submitted', 'Acknowledged', 'Under review', 'Awaiting contractor', 'Reopened', 'Breached']);
  const byLevel = { 1: 0, 2: 0, 3: 0 };
  const byCategoryMap = new Map();
  const levelByCategoryMap = new Map();
  const ageingBuckets = { '0-7': 0, '8-15': 0, '16-30': 0, '30+': 0 };

  let totalGrievances = 0;
  let openCount = 0;
  let resolvedCount = 0;
  let breachedCount = 0;
  let totalNetResolutionDays = 0;
  let totalGrossResolutionDays = 0;

  for (const r of rowsRes.rows) {
    totalGrievances += 1;
    if (r.breached) breachedCount += 1;

    if (openStatuses.has(r.status)) {
      openCount += 1;
      byLevel[r.current_level] = (byLevel[r.current_level] ?? 0) + 1;

      byCategoryMap.set(r.category_name, (byCategoryMap.get(r.category_name) ?? 0) + 1);

      const lc = levelByCategoryMap.get(r.category_name) ?? { category: r.category_name, L1: 0, L2: 0, L3: 0, total: 0 };
      lc[`L${r.current_level}`] += 1;
      lc.total += 1;
      levelByCategoryMap.set(r.category_name, lc);

      const ageDays = ageingWorkingDays(new Date(r.submitted_at), now, holidays);
      if (ageDays <= 7) ageingBuckets['0-7'] += 1;
      else if (ageDays <= 15) ageingBuckets['8-15'] += 1;
      else if (ageDays <= 30) ageingBuckets['16-30'] += 1;
      else ageingBuckets['30+'] += 1;
    }

    if (r.resolved_at) {
      resolvedCount += 1;
      const gross = workingDaysBetween(new Date(r.sla_start_at), new Date(r.resolved_at), holidays);
      const net = Math.max(0, gross - (r.paused_working_days ?? 0));
      totalGrossResolutionDays += gross;
      totalNetResolutionDays += net;
    }
  }

  // Officer breach rate (available to officers/admin):
  // Counts only grievances that actually reached/were handled by each officer (not snapshotted L2/L3 IDs never escalated).
  let officerBreachRates = [];
  if (!isContractor) {
    const offRes = await pool.query(
      `SELECT u.id, u.full_name, u.role,
              (SELECT COUNT(DISTINCT g.id)::int
               FROM grievances g
               WHERE g.current_officer_id = u.id
                  OR EXISTS (
                    SELECT 1 FROM escalations e2
                    WHERE e2.grievance_id = g.id
                      AND (e2.from_officer_id = u.id OR e2.actual_to_officer_id = u.id OR e2.to_officer_id = u.id)
                  )
                  OR EXISTS (
                    SELECT 1 FROM grievance_events ev
                    WHERE ev.grievance_id = g.id
                      AND (ev.actor_user_id = u.id OR ev.actual_officer_id = u.id)
                  )) AS touched_count,
              (SELECT COUNT(*)::int
               FROM escalations e
               WHERE e.from_officer_id = u.id) AS missed_sla_count
       FROM users u
       WHERE u.role IN ('l1_officer', 'l2_officer', 'l3_officer') AND u.active = TRUE
       ORDER BY u.role, u.id`
    );

    officerBreachRates = offRes.rows.map((o) => ({
      officerId: o.id,
      officerName: o.full_name,
      role: o.role,
      handledCount: o.touched_count,
      missedSlaCount: o.missed_sla_count,
      breachRatePct: o.touched_count > 0 ? Number(((o.missed_sla_count / o.touched_count) * 100).toFixed(1)) : 0
    }));
  }

  return {
    asOf: now.toISOString(),
    summary: {
      totalGrievances,
      openCount,
      resolvedCount,
      breachedCount,
      avgResolutionWorkingDays:
        resolvedCount > 0 ? Number((totalNetResolutionDays / resolvedCount).toFixed(2)) : 0,
      avgGrossResolutionWorkingDays:
        resolvedCount > 0 ? Number((totalGrossResolutionDays / resolvedCount).toFixed(2)) : 0
    },
    openByLevel: [
      { level: 'L1', count: byLevel[1] },
      { level: 'L2', count: byLevel[2] },
      { level: 'L3', count: byLevel[3] }
    ],
    openByCategory: Array.from(byCategoryMap.entries()).map(([category, count]) => ({
      category,
      count
    })),
    openByLevelAndCategory: Array.from(levelByCategoryMap.values()),
    ageingBuckets: Object.entries(ageingBuckets).map(([bucket, count]) => ({ bucket, count })),
    officerBreachRates
  };
}
