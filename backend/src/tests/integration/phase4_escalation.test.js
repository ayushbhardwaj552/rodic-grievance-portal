import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { runMigrations } from '../../db/migrate.js';
import { runSeed, DEMO_PASSWORD } from '../../db/seed.js';
import { closePools, pool } from '../../db/pool.js';
import { ClockService } from '../../modules/clock/clock.service.js';
import { runAutoCloseSweep, runEscalationSweep } from '../../modules/escalation/escalation.service.js';

describe('Phase 4: Concurrent Exactly-Once Escalation, Breach & Auto-Close', () => {
  const app = createApp();
  let contractorCookies;
  let l1Cookies;

  beforeAll(async () => {
    await runMigrations();
    await runSeed();

    const [cRes, l1Res] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: 'contractor1@apexinfra.com', password: DEMO_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'l1.pkg1@rodic.in', password: DEMO_PASSWORD })
    ]);
    contractorCookies = cRes.headers['set-cookie'];
    l1Cookies = l1Res.headers['set-cookie'];
  });

  afterAll(async () => {
    await ClockService.reset();
    await closePools();
  });

  it('escalates L1 -> L2 -> L3 -> Breached exactly once even under 10 concurrent sweeps', async () => {
    await ClockService.setFixedTime('2026-12-01T10:00:00+05:30');
    const meta = await request(app).get('/api/grievances/meta').set('Cookie', contractorCookies);

    const created = await request(app)
      .post('/api/grievances')
      .set('Cookie', contractorCookies)
      .send({
        packageId: meta.body.packages[0].id,
        categoryId: meta.body.categories[0].id,
        subject: 'Concurrency escalation test grievance',
        description: 'Must escalate once per level across concurrent workers.'
      });
    const gid = created.body.grievance.id;

    // Not due yet -> 0 escalations
    await ClockService.setFixedTime('2026-12-01T16:00:00+05:30');
    await runEscalationSweep({ useAdvisoryLock: false });
    let escRows = await pool.query('SELECT * FROM escalations WHERE grievance_id = $1', [gid]);
    expect(escRows.rowCount).toBe(0);

    // Jump past L1 ack_due -> fire 10 concurrent sweeps WITHOUT advisory lock
    await ClockService.setFixedTime('2026-12-08T10:00:00+05:30');
    await Promise.all(
      Array.from({ length: 10 }, () => runEscalationSweep({ useAdvisoryLock: false }))
    );

    escRows = await pool.query('SELECT * FROM escalations WHERE grievance_id = $1 ORDER BY from_level', [gid]);
    expect(escRows.rowCount).toBe(1);
    expect(escRows.rows[0].from_level).toBe(1);
    expect(escRows.rows[0].to_level).toBe(2);

    // Jump past L2 deadline -> fire concurrent sweeps -> L2 -> L3 once
    await ClockService.setFixedTime('2026-12-20T10:00:00+05:30');
    await Promise.all(
      Array.from({ length: 6 }, () => runEscalationSweep({ useAdvisoryLock: false }))
    );
    escRows = await pool.query('SELECT * FROM escalations WHERE grievance_id = $1 ORDER BY from_level', [gid]);
    expect(escRows.rowCount).toBe(2);
    expect(escRows.rows[1].from_level).toBe(2);
    expect(escRows.rows[1].to_level).toBe(3);

    // Jump past L3 deadline -> marked Breached once
    await ClockService.setFixedTime('2027-01-05T10:00:00+05:30');
    await Promise.all(
      Array.from({ length: 4 }, () => runEscalationSweep({ useAdvisoryLock: false }))
    );

    const gFinal = await pool.query('SELECT status, breached FROM grievances WHERE id = $1', [gid]);
    expect(gFinal.rows[0].status).toBe('Breached');
    expect(gFinal.rows[0].breached).toBe(true);
  });

  it('never escalates Resolved grievances and auto-closes them after 10 working days', async () => {
    await ClockService.setFixedTime('2026-12-01T10:00:00+05:30');
    const meta = await request(app).get('/api/grievances/meta').set('Cookie', contractorCookies);
    const created = await request(app)
      .post('/api/grievances')
      .set('Cookie', contractorCookies)
      .send({
        packageId: meta.body.packages[0].id,
        categoryId: meta.body.categories[0].id,
        subject: 'Auto close after 10 working days test',
        description: 'Resolved grievance must never escalate and should auto-close after 10 working days.'
      });
    const gid = created.body.grievance.id;

    await request(app).post(`/api/grievances/${gid}/acknowledge`).set('Cookie', l1Cookies);
    await request(app)
      .post(`/api/grievances/${gid}/resolve`)
      .set('Cookie', l1Cookies)
      .send({ message: 'Resolved cleanly on same day.' });

    // Jump 30 days -> must NOT escalate, MUST auto-close
    await ClockService.setFixedTime('2027-01-05T12:00:00+05:30');
    await runEscalationSweep({ useAdvisoryLock: false });
    await runAutoCloseSweep();

    const row = await pool.query('SELECT status, current_level FROM grievances WHERE id = $1', [gid]);
    expect(row.rows[0].status).toBe('Closed');
    expect(row.rows[0].current_level).toBe(1);
  });
});
