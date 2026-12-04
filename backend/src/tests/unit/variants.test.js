import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLevelPolicy } from '../../modules/routing/routing.service.js';
import { reopenPolicy } from '../../modules/grievances/grievance.service.js';
import { fromIstParts } from '../../modules/sla/ist.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, '../..');

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

describe('Phase 8: Variants A & C Policies + Clock Discipline', () => {
  it('Variant A: skips L1 and starts at L2 only when amount > ₹25,00,000 and Variant A is enabled', () => {
    expect(startLevelPolicy({ amount: 2500000, flags: { variantA: true } })).toEqual({
      startLevel: 1,
      skippedL1: false,
      reason: null
    });

    const high = startLevelPolicy({ amount: 2500001, flags: { variantA: true } });
    expect(high.startLevel).toBe(2);
    expect(high.skippedL1).toBe(true);

    expect(startLevelPolicy({ amount: 5000000, flags: { variantA: false } }).startLevel).toBe(1);
  });

  it('Variant C: allows 1 normal reopen, routes 2nd dispute straight to L3 (3d), rejects 3rd dispute', () => {
    const holidays = new Set();
    const resolvedAt = fromIstParts(2026, 12, 1, 14, 0, 0);
    const now = fromIstParts(2026, 12, 3, 11, 0, 0);
    const flags = { variantC: true };

    const first = reopenPolicy({
      grievance: { current_level: 1, reopen_count: 0, resolved_at: resolvedAt },
      flags,
      now,
      holidays
    });
    expect(first).toEqual({ nextLevel: 1, nextReopenCount: 1, deadlineDays: 5, escalatedToL3: false });

    const second = reopenPolicy({
      grievance: { current_level: 1, reopen_count: 1, resolved_at: resolvedAt },
      flags,
      now,
      holidays
    });
    expect(second).toEqual({ nextLevel: 3, nextReopenCount: 2, deadlineDays: 3, escalatedToL3: true });

    expect(() =>
      reopenPolicy({
        grievance: { current_level: 3, reopen_count: 2, resolved_at: resolvedAt },
        flags,
        now,
        holidays
      })
    ).toThrow(/further disputes are rejected/);
  });

  it('rejects dispute outside the 10-working-day window', () => {
    const holidays = new Set();
    const resolvedAt = fromIstParts(2026, 12, 1, 14, 0, 0);
    const tooLate = fromIstParts(2026, 12, 20, 14, 0, 0);
    expect(() =>
      reopenPolicy({
        grievance: { current_level: 1, reopen_count: 0, resolved_at: resolvedAt },
        flags: { variantC: false },
        now: tooLate,
        holidays
      })
    ).toThrow(/Dispute window/);
  });

  it('enforces single time source: no raw new Date() or Date.now() outside clock & tests', () => {
    const files = listJsFiles(SRC_DIR).filter(
      (f) => !f.includes(`${path.sep}clock${path.sep}`) && !f.includes(`${path.sep}tests${path.sep}`)
    );

    const violations = [];
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      if (/new Date\(\s*\)/.test(text) || /Date\.now\(\s*\)/.test(text)) {
        violations.push(path.relative(SRC_DIR, f));
      }
    }
    expect(violations).toEqual([]);
  });
});
