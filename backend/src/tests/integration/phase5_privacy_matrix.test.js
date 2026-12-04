import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { runMigrations } from '../../db/migrate.js';
import { runSeed, DEMO_PASSWORD } from '../../db/seed.js';
import { closePools } from '../../db/pool.js';
import { ClockService } from '../../modules/clock/clock.service.js';

describe('Phase 5 & 6: Privacy Isolation, IDOR Matrix, Duplicates & Variant D', () => {
  const app = createApp();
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

  it('blocks contractor from foreign company grievances, audit, PDF, and all internal notes', async () => {
    await ClockService.setFixedTime('2026-12-03T11:00:00+05:30');

    // Create a grievance as Vanguard
    const vMeta = await request(app).get('/api/grievances/meta').set('Cookie', vanguardCookies);
    const vGrievance = await request(app)
      .post('/api/grievances')
      .set('Cookie', vanguardCookies)
      .send({
        packageId: vMeta.body.packages[0].id,
        categoryId: vMeta.body.categories[0].id,
        subject: 'Vanguard confidential billing dispute',
        description: 'Only Vanguard and Rodic officers should view this grievance.'
      });
    expect(vGrievance.status).toBe(201);
    const vId = vGrievance.body.grievance.id;

    // Officer adds confidential internal note
    const secretText = 'SECRET_INTERNAL_AUDIT_MEMO_DO_NOT_LEAK_9911';
    const noteRes = await request(app)
      .post(`/api/grievances/${vId}/internal-notes`)
      .set('Cookie', l1Cookies)
      .send({ body: secretText });
    expect(noteRes.status).toBe(201);

    // Apex contractor tries to read Vanguard's grievance -> 404
    expect((await request(app).get(`/api/grievances/${vId}`).set('Cookie', apexCookies)).status).toBe(404);
    expect((await request(app).get(`/api/grievances/${vId}/audit`).set('Cookie', apexCookies)).status).toBe(404);
    expect((await request(app).get(`/api/export/grievances/${vId}/ack-pdf`).set('Cookie', apexCookies)).status).toBe(404);

    // Vanguard contractor tries to access internal notes on their OWN grievance -> 403
    expect((await request(app).get(`/api/grievances/${vId}/internal-notes`).set('Cookie', vanguardCookies)).status).toBe(403);
    expect((await request(app).post(`/api/grievances/${vId}/internal-notes`).set('Cookie', vanguardCookies).send({ body: 'hack' })).status).toBe(403);

    // Verify secretText never leaks in detail, audit, notifications, or Excel export
    const detail = await request(app).get(`/api/grievances/${vId}`).set('Cookie', vanguardCookies);
    expect(JSON.stringify(detail.body)).not.toContain(secretText);

    const audit = await request(app).get(`/api/grievances/${vId}/audit`).set('Cookie', vanguardCookies);
    expect(JSON.stringify(audit.body)).not.toContain(secretText);

    const notifs = await request(app).get('/api/notifications').set('Cookie', vanguardCookies);
    expect(JSON.stringify(notifs.body)).not.toContain(secretText);

    const xlsxRes = await request(app).get('/api/export/register.xlsx').set('Cookie', vanguardCookies);
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.body.toString('utf8')).not.toContain(secretText);
  });

  it('detects duplicate subjects within 30 days using pg_trgm', async () => {
    const meta = await request(app).get('/api/grievances/meta').set('Cookie', apexCookies);
    const pkgId = meta.body.packages[0].id;
    const catId = meta.body.categories[0].id;

    await request(app)
      .post('/api/grievances')
      .set('Cookie', apexCookies)
      .send({
        packageId: pkgId,
        categoryId: catId,
        subject: 'Concrete batching plant calibration approval delayed',
        description: 'Initial submission for batching plant calibration certificate.'
      });

    const dup = await request(app)
      .get('/api/grievances/check-duplicates')
      .query({ packageId: pkgId, categoryId: catId, subject: 'Concrete batching plant calibration delayed' })
      .set('Cookie', apexCookies);

    expect(dup.status).toBe(200);
    expect(dup.body.duplicates.length).toBeGreaterThan(0);
  });

  it('Variant D: routes to alternate officer when primary officer is on leave and logs both names', async () => {
    await ClockService.setFixedTime('2026-12-10T11:00:00+05:30');
    await request(app).put('/api/admin/variant').set('Cookie', adminCookies).send({ variant: 'D' });

    const users = await request(app).get('/api/admin/users').set('Cookie', adminCookies);
    const l1 = users.body.users.find((u) => u.email === 'l1.pkg1@rodic.in');
    const alt = users.body.users.find((u) => u.email === 'l2.alt@rodic.in');

    const leave = await request(app)
      .post('/api/admin/leaves')
      .set('Cookie', adminCookies)
      .send({
        officerId: l1.id,
        alternateOfficerId: alt.id,
        startDate: '2026-12-09',
        endDate: '2026-12-12',
        reason: 'Medical leave'
      });
    expect(leave.status).toBe(201);

    const meta = await request(app).get('/api/grievances/meta').set('Cookie', apexCookies);
    const created = await request(app)
      .post('/api/grievances')
      .set('Cookie', apexCookies)
      .send({
        packageId: meta.body.packages[0].id,
        categoryId: meta.body.categories[0].id,
        subject: 'Variant D leave reroute verification',
        description: 'Should route to alternate officer while primary L1 is on leave.'
      });

    expect(created.status).toBe(201);
    expect(created.body.grievance.l1OfficerId).toBe(l1.id);
    expect(created.body.grievance.currentOfficerId).toBe(alt.id);
    expect(created.body.events[0].originalOfficerId).toBe(l1.id);
    expect(created.body.events[0].actualOfficerId).toBe(alt.id);

    await request(app).delete(`/api/admin/leaves/${leave.body.leave.id}`).set('Cookie', adminCookies);
    await request(app).put('/api/admin/variant').set('Cookie', adminCookies).send({ variant: 'NONE' });
  });
});
