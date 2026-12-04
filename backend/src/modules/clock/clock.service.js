import { env } from '../../config/env.js';
import { pool } from '../../db/pool.js';
import { ForbiddenError } from '../../common/errors.js';

export class ClockService {
  /**
   * Single authoritative time source for the entire application.
   * Reads persisted test-clock state from PostgreSQL when ENABLE_TEST_CLOCK=true
   * so all server replicas and restarts observe the exact same clock.
   */
  static async now(client) {
    if (!env.ENABLE_TEST_CLOCK) {
      return new Date();
    }

    const runner = client ?? pool;
    const res = await runner.query('SELECT mode, fixed_time FROM system_clock WHERE id = 1');
    const row = res.rows[0];
    if (row && row.mode === 'fixed' && row.fixed_time) {
      return new Date(row.fixed_time);
    }
    return new Date();
  }

  static async getState(client) {
    const runner = client ?? pool;
    const res = await runner.query('SELECT mode, fixed_time FROM system_clock WHERE id = 1');
    const row = res.rows[0];
    const current = await ClockService.now(client);
    return {
      mode: env.ENABLE_TEST_CLOCK && row?.mode === 'fixed' ? 'fixed' : 'realtime',
      fixedTime: row?.fixed_time ? new Date(row.fixed_time).toISOString() : null,
      currentTime: current.toISOString(),
      testClockEnabled: env.ENABLE_TEST_CLOCK
    };
  }

  static async setFixedTime(isoOrDate, updatedBy) {
    if (!env.ENABLE_TEST_CLOCK) {
      throw new ForbiddenError('Test clock is disabled in this environment');
    }
    const target = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
    if (Number.isNaN(target.getTime())) {
      throw new Error('Invalid date provided to ClockService.setFixedTime');
    }
    await pool.query(
      `UPDATE system_clock
       SET mode = 'fixed', fixed_time = $1, updated_at = NOW(), updated_by = $2
       WHERE id = 1`,
      [target.toISOString(), updatedBy ?? null]
    );
    return ClockService.getState();
  }

  static async advanceMs(ms, updatedBy) {
    if (!env.ENABLE_TEST_CLOCK) {
      throw new ForbiddenError('Test clock is disabled in this environment');
    }
    const current = await ClockService.now();
    const next = new Date(current.getTime() + ms);
    return ClockService.setFixedTime(next, updatedBy);
  }

  static async reset(updatedBy) {
    if (!env.ENABLE_TEST_CLOCK) {
      throw new ForbiddenError('Test clock is disabled in this environment');
    }
    await pool.query(
      `UPDATE system_clock
       SET mode = 'realtime', fixed_time = NULL, updated_at = NOW(), updated_by = $1
       WHERE id = 1`,
      [updatedBy ?? null]
    );
    return ClockService.getState();
  }
}
