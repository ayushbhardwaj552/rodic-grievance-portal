import { pool } from '../../db/pool.js';
import { env } from '../../config/env.js';

export async function getFeatureFlags(client) {
  const runner = client ?? pool;
  const res = await runner.query('SELECT key, value FROM settings');
  const map = new Map(res.rows.map((r) => [r.key, r.value]));

  const variant = map.get('variant') ?? env.VARIANT;
  const variantA = Boolean(map.get('variantA_high_value_skip_l1') ?? (variant === 'A'));
  const variantB = Boolean(map.get('variantB_working_hours_sla') ?? (variant === 'B'));
  const variantC = Boolean(map.get('variantC_reopen_cap_to_l3') ?? (variant === 'C'));
  const variantD = Boolean(map.get('variantD_officer_leave_reroute') ?? (variant === 'D'));
  const duplicateThreshold = Number(
    map.get('duplicate_similarity_threshold') ?? env.DUPLICATE_SIMILARITY_THRESHOLD
  );

  return {
    variant,
    variantA,
    variantB,
    variantC,
    variantD,
    duplicateThreshold
  };
}

export async function setActiveVariant(variant, client) {
  const runner = client ?? pool;
  const entries = [
    ['variant', variant],
    ['variantA_high_value_skip_l1', variant === 'A'],
    ['variantB_working_hours_sla', variant === 'B'],
    ['variantC_reopen_cap_to_l3', variant === 'C'],
    ['variantD_officer_leave_reroute', variant === 'D']
  ];

  for (const [key, val] of entries) {
    await runner.query(
      `INSERT INTO settings (key, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, JSON.stringify(val)]
    );
  }
  return getFeatureFlags(runner);
}

export async function updateFeatureToggles(toggles, client) {
  const runner = client ?? pool;
  const mapping = {
    variantA: 'variantA_high_value_skip_l1',
    variantB: 'variantB_working_hours_sla',
    variantC: 'variantC_reopen_cap_to_l3',
    variantD: 'variantD_officer_leave_reroute',
    duplicateThreshold: 'duplicate_similarity_threshold'
  };

  for (const [prop, dbKey] of Object.entries(mapping)) {
    if (toggles[prop] !== undefined) {
      await runner.query(
        `INSERT INTO settings (key, value, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [dbKey, JSON.stringify(toggles[prop])]
      );
    }
  }
  return getFeatureFlags(runner);
}
