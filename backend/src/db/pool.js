import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { env } from '../config/env.js';
import { logger } from '../common/logger.js';
import * as schema from './schema.js';

export const adminPool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 10
});

export const pool = new Pool({
  connectionString: env.APP_DB_URL || env.DATABASE_URL,
  max: 20
});

adminPool.on('error', (err) => {
  logger.error('pg_admin_pool_error', { message: err.message, code: err.code });
});

pool.on('error', (err) => {
  logger.error('pg_app_pool_error', { message: err.message, code: err.code });
});

export const db = drizzle(pool, { schema });

export async function withTx(fn) {
  const client = await pool.connect();
  let rollbackFailed = false;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rbErr) {
      rollbackFailed = true;
      logger.error('pg_rollback_error', { message: rbErr.message });
    }
    throw err;
  } finally {
    client.release(rollbackFailed);
  }
}

export async function closePools() {
  await pool.end();
  await adminPool.end();
}
