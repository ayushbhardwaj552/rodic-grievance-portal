import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { runMigrations } from '../../db/migrate.js';
import { runSeed, DEMO_PASSWORD } from '../../db/seed.js';
import { closePools, pool } from '../../db/pool.js';
import { ClockService } from '../../modules/clock/clock.service.js';
import { runEscalationSweep } from '../../modules/escalation/escalation.service.js';
import { toIstDateString } from '../../modules/sla/ist.js';

describe('Panel Exact 4-Step End-to-End Scenario', () => {
  let app = createApp();
  let apexCookies;
  let vanguardCookies;
  let l1Cookies;
  let adminCookies;

  beforeAll(async () => {
    await runMigrations();
    await runSeed();

    const [a, v, l1, adm] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: 'contractor1@apexinfra.com', password: DEMO_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'contractor2@vanguard.com', password: DEMO_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'l1.pkg1@rodic.in', password: DEMO_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'admin@rodic.in', password: DEMO_PASSWORD })
    ]);
    apexCookies = a.headers['set-cookie'];
    vanguardCookies = v.headers['set-cookie'];
    l1Cookies = l1.headers['set-cookie'];
    adminCookies = adm.headers['set-cookie'];
  });

  afterAll(async () => {
    await ClockService.reset();
    await closePools();
  });

  it('executes steps 1–4 cleanly across test clock, pause/resume, server restart, and privacy block', async () => {
    // Ensure Monday 2026-12-14 is a holiday; Fri Dec 11 is followed by 2nd Sat Dec 12 & Sun Dec 13 (both off)
    await request(app)
      .post('/api/admin/holidays')
      .set('Cookie', adminCookies)
      .send({ holidayDate: '2026-12-14', name: 'Panel Test Monday Holiday' });

    // STEP 1: Set test clock to Friday Dec 11 2026 at 17:00 IST and raise grievance
    await request(app)
      .post('/api/clock/set')
      .set('Cookie', adminCookies)
      .send({ isoTime: '2026-12-11T17:00:00+05:30' });

    const meta = await request(app).get('/api/grievances/meta').set('Cookie', apexCookies);
    const created = await request(app)
      .post('/api/grievances')
      .set('Cookie', apexCookies)
      .send({
        packageId: meta.body.packages[0].id,
        categoryId: meta.body.categories[0].id,
        subject: 'Panel E2E Friday 17:00 Grievance',
        description: 'Raised Friday 17:00 IST before Monday holiday to verify working-day SLA.'
      });

    expect(created.status).toBe(201);
    const gid = created.body.grievance.id;
    // Ack due = 2 working days: Tue Dec 15 (1), Wed Dec 16 (2)
    expect(toIstDateString(new Date(created.body.grievance.ackDue))).toBe('2026-12-16');
    // Original 7-working-day deadline: Dec 15(1),16(2),17(3),18(4),19[3rd Sat](5),21(6),22(7)
    expect(toIstDateString(new Date(created.body.grievance.deadlineOriginal))).toBe('2026-12-22');

    // STEP 2: Acknowledge, put on Awaiting contractor for 2 working days, then reply
    await request(app).post(`/api/grievances/${gid}/acknowledge`).set('Cookie', l1Cookies);
    await request(app)
      .post('/api/clock/set')
      .set('Cookie', adminCookies)
      .send({ isoTime: '2026-12-15T11:00:00+05:30' }); // Tuesday 11:00

    await request(app)
      .post(`/api/grievances/${gid}/request-info`)
      .set('Cookie', l1Cookies)
      .send({ message: 'Please attach certified measurement sheet.' });

    // Advance exactly 2 working days (Tue Dec 15 -> Thu Dec 17)
    await request(app)
      .post('/api/clock/set')
      .set('Cookie', adminCookies)
      .send({ isoTime: '2026-12-17T11:00:00+05:30' });

    const replied = await request(app)
      .post(`/api/grievances/${gid}/reply`)
      .set('Cookie', apexCookies)
      .send({ message: 'Measurement sheet attached.' });

    expect(replied.status).toBe(200);
    expect(replied.body.grievance.pausedWorkingDays).toBe(2);
    // Original deadline stays Dec 22; current deadline shifts +2 working days -> Dec 23(1), Dec 24(2)
    expect(toIstDateString(new Date(replied.body.grievance.deadlineOriginal))).toBe('2026-12-22');
    expect(toIstDateString(new Date(replied.body.grievance.deadlineCurrent))).toBe('2026-12-24');

    // Officer adds confidential internal note before escalation
    await request(app)
      .post(`/api/grievances/${gid}/internal-notes`)
      .set('Cookie', l1Cookies)
      .send({ body: 'PANEL_SECRET_INTERNAL_NOTE_42' });

    // STEP 3: Jump past L1 deadline -> escalate -> simulate server restart -> jump again -> exactly 1 escalation per level
    await request(app)
      .post('/api/clock/set')
      .set('Cookie', adminCookies)
      .send({ isoTime: '2026-12-25T10:00:00+05:30' });
    await runEscalationSweep({ useAdvisoryLock: true });

    // Simulate server restart by reinstantiating Express app & running boot catch-up sweep
    app = createApp();
    await runEscalationSweep({ useAdvisoryLock: true });

    let escRows = await pool.query('SELECT * FROM escalations WHERE grievance_id = $1 ORDER BY from_level', [gid]);
    expect(escRows.rowCount).toBe(1);
    expect(escRows.rows[0].from_level).toBe(1);
    expect(escRows.rows[0].to_level).toBe(2);

    // Jump past L2 deadline -> escalate to L3
    await request(app)
      .post('/api/clock/set')
      .set('Cookie', adminCookies)
      .send({ isoTime: '2027-01-04T10:00:00+05:30' });
    await runEscalationSweep({ useAdvisoryLock: true });

    escRows = await pool.query('SELECT * FROM escalations WHERE grievance_id = $1 ORDER BY from_level', [gid]);
    expect(escRows.rowCount).toBe(2);
    expect(escRows.rows[1].from_level).toBe(2);
    expect(escRows.rows[1].to_level).toBe(3);

    // STEP 4: Logged in as another company's contractor (Vanguard), request Apex's grievance AND internal note -> 404/403
    const foreignGrievance = await request(app)
      .get(`/api/grievances/${gid}`)
      .set('Cookie', vanguardCookies);
    expect(foreignGrievance.status).toBe(404);

    const internalNoteReq = await request(app)
      .get(`/api/grievances/${gid}/internal-notes`)
      .set('Cookie', apexCookies);
    expect(internalNoteReq.status).toBe(403);
  });
});
