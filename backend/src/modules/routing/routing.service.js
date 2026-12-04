import { pool } from '../../db/pool.js';
import { BadRequestError } from '../../common/errors.js';
import { toIstDateString } from '../sla/ist.js';

export const HIGH_VALUE_THRESHOLD_INR = 2500000; // ₹25 lakh (Variant A)

/**
 * Pluggable Variant A Policy:
 * If Variant A is active and amount > ₹25,00,000, skip Level 1 and start at Level 2.
 */
export function startLevelPolicy({ amount, flags }) {
  if (flags?.variantA && amount != null && Number(amount) > HIGH_VALUE_THRESHOLD_INR) {
    return {
      startLevel: 2,
      skippedL1: true,
      reason: `Variant A: Amount ₹${Number(amount).toLocaleString('en-IN')} exceeds ₹25,00,000; L1 skipped`
    };
  }
  return {
    startLevel: 1,
    skippedL1: false,
    reason: null
  };
}

/**
 * Pluggable Variant D Policy:
 * Checks officer_leaves for the target IST date. If the primary officer is on leave,
 * routes to the named alternate officer and returns both IDs for history/audit.
 */
export async function resolveAssigneeWithLeave(client, { officerId, at, flags }) {
  if (!flags?.variantD) {
    return {
      originalOfficerId: officerId,
      actualOfficerId: officerId,
      rerouted: false
    };
  }

  const runner = client ?? pool;
  const dateYmd = toIstDateString(at);
  const res = await runner.query(
    `SELECT alternate_officer_id
     FROM officer_leaves
     WHERE officer_id = $1 AND $2::date BETWEEN start_date AND end_date
     ORDER BY id DESC
     LIMIT 1`,
    [officerId, dateYmd]
  );

  if (res.rows[0]) {
    return {
      originalOfficerId: officerId,
      actualOfficerId: res.rows[0].alternate_officer_id,
      rerouted: true
    };
  }

  return {
    originalOfficerId: officerId,
    actualOfficerId: officerId,
    rerouted: false
  };
}

/**
 * Looks up (category_id, package_id) routing rules for Levels 1, 2, 3 and snapshots them.
 */
export async function resolveRoutingSnapshot(client, { categoryId, packageId, amount, now, flags }) {
  const runner = client ?? pool;
  const rulesRes = await runner.query(
    `SELECT level, officer_id
     FROM routing_rules
     WHERE category_id = $1 AND package_id = $2
     ORDER BY level ASC`,
    [categoryId, packageId]
  );

  const byLevel = Object.fromEntries(rulesRes.rows.map((r) => [Number(r.level), r.officer_id]));
  if (!byLevel[1] || !byLevel[2] || !byLevel[3]) {
    throw new BadRequestError('Routing rules incomplete for selected category and package');
  }

  const levelDecision = startLevelPolicy({ amount, flags });
  const targetOfficerId = byLevel[levelDecision.startLevel];
  const assignee = await resolveAssigneeWithLeave(runner, {
    officerId: targetOfficerId,
    at: now,
    flags
  });

  return {
    l1OfficerId: byLevel[1],
    l2OfficerId: byLevel[2],
    l3OfficerId: byLevel[3],
    startLevel: levelDecision.startLevel,
    skippedL1: levelDecision.skippedL1,
    skipReason: levelDecision.reason,
    currentOfficerId: assignee.actualOfficerId,
    originalOfficerId: assignee.originalOfficerId,
    reroutedOnLeave: assignee.rerouted
  };
}
