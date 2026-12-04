import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { runMigrations } from '../../db/migrate.js';
import { runSeed, DEMO_PASSWORD } from '../../db/seed.js';
import { adminPool, closePools, pool } from '../../db/pool.js';
import { ClockService } from '../../modules/clock/clock.service.js';

describe('Phase 3: Lifecycle, Routing Snapshot & Audit Immutability', () => {
  const app = createApp();
  let contractorCookies;
  let l1Cookies;
  let adminCookies;

  beforeAll(async () => {
    await runMigrations();
    await runSeed();

    const [cRes, l1Res, aRes] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: 'contractor1@apexinfra.com', password: DEMO_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'l1.pkg1@rodic.in', password: DEMO_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'admin@rodic.in', password: DEMO_PASSWORD })
    ]);
    contractorCookies = cRes.headers['set-cookie'];
    l1Cookies = l1Res.headers['set-cookie'];
    adminCookies = aRes.headers['set-cookie'];
  });

  beforeEach(async () => {
    await ClockService.setFixedTime('2026-12-03T11:00:00+05:30');
  });

  afterAll(async () => {
    await ClockService.reset();
    await closePools();
  });

  it('snapshots routing at creation so subsequent routing edits affect only new grievances', async () => {
    const meta = await request(app).get('/api/grievances/meta').set('Cookie', contractorCookies);
    const pkg1 = meta.body.packages.find((p) => p.code === 'PKG-01');
    const cat = meta.body.categories[0];

    const g1 = await request(app)
      .post('/api/grievances')
      .set('Cookie', contractorCookies)
      .send({
        packageId: pkg1.id,
        categoryId: cat.id,
        subject: 'Routing snapshot existing grievance',
        description: 'Existing grievance must retain original L1 officer after routing update.'
      });
    expect(g1.status).toBe(201);
    const origL1 = g1.body.grievance.l1OfficerId;

    const users = await request(app).get('/api/admin/users').set('Cookie', adminCookies);
    const otherL1 = users.body.users.find((u) => u.email === 'l1.pkg3@rodic.in');

    const upd = await request(app)
      .put('/api/routing')
      .set('Cookie', adminCookies)
      .send({ packageId: pkg1.id, categoryId: cat.id, level: 1, officerId: otherL1.id });
    expect(upd.status).toBe(200);

    const g2 = await request(app)
      .post('/api/grievances')
      .set('Cookie', contractorCookies)
      .send({
        packageId: pkg1.id,
        categoryId: cat.id,
        subject: 'Routing snapshot new grievance after edit',
        description: 'New grievance must pick up the updated L1 officer.'
      });
    expect(g2.status).toBe(201);
    expect(g2.body.grievance.l1OfficerId).toBe(otherL1.id);

    const g1After = await request(app).get(`/api/grievances/${g1.body.grievance.id}`).set('Cookie', contractorCookies);
    expect(g1After.body.grievance.l1OfficerId).toBe(origL1);

    // Restore original routing rule
    await request(app)
      .put('/api/routing')
      .set('Cookie', adminCookies)
      .send({ packageId: pkg1.id, categoryId: cat.id, level: 1, officerId: origL1 });
  });

  it('enforces allowed and forbidden status transitions and rejects double-transitions', async () => {
    const meta = await request(app).get('/api/grievances/meta').set('Cookie', contractorCookies);
    const created = await request(app)
      .post('/api/grievances')
      .set('Cookie', contractorCookies)
      .send({
        packageId: meta.body.packages[0].id,
        categoryId: meta.body.categories[0].id,
        subject: 'Transition matrix test grievance',
        description: 'Testing allowed and forbidden state machine transitions.'
      });
    const gid = created.body.grievance.id;

    // Cannot resolve directly from Submitted without Acknowledge
    const badResolve = await request(app)
      .post(`/api/grievances/${gid}/resolve`)
      .set('Cookie', l1Cookies)
      .send({ message: 'Premature resolve' });
    expect(badResolve.status).toBe(409);

    // Acknowledge once -> 200; second acknowledge -> 409
    const ack1 = await request(app).post(`/api/grievances/${gid}/acknowledge`).set('Cookie', l1Cookies);
    expect(ack1.status).toBe(200);
    expect(ack1.body.grievance.status).toBe('Acknowledged');

    const ack2 = await request(app).post(`/api/grievances/${gid}/acknowledge`).set('Cookie', l1Cookies);
    expect(ack2.status).toBe(409);

    // Resolve -> Accept -> Closed
    const res1 = await request(app)
      .post(`/api/grievances/${gid}/resolve`)
      .set('Cookie', l1Cookies)
      .send({ message: 'Bill verified and cleared for disbursement.' });
    expect(res1.status).toBe(200);
    expect(res1.body.grievance.status).toBe('Resolved');

    const acc = await request(app).post(`/api/grievances/${gid}/accept`).set('Cookie', contractorCookies);
    expect(acc.status).toBe(200);
    expect(acc.body.grievance.status).toBe('Closed');
  });

  it('enforces append-only immutability on audit_log at the PostgreSQL layer', async () => {
    const row = await pool.query('SELECT id FROM audit_log LIMIT 1');
    const id = row.rows[0]?.id;
    expect(id).toBeDefined();

    await expect(pool.query('UPDATE audit_log SET action = $1 WHERE id = $2', ['tampered', id])).rejects.toThrow();
    await expect(adminPool.query('DELETE FROM audit_log WHERE id = $1', [id])).rejects.toThrow();
  });
});
