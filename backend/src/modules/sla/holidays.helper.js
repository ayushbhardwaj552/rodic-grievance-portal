import { pool } from '../../db/pool.js';

export async function getHolidaysSet(client) {
  const runner = client ?? pool;
  const res = await runner.query("SELECT to_char(holiday_date, 'YYYY-MM-DD') AS ymd FROM holidays");
  return new Set(res.rows.map((r) => r.ymd));
}
