import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { runMigrations } from '../../db/migrate.js';
import { runSeed, DEMO_PASSWORD } from '../../db/seed.js';
import { closePools } from '../../db/pool.js';

describe('Phase 1: Health, Auth & RBAC Foundation', () => {
  const app = createApp();

  beforeAll(async () => {
    await runMigrations();
    await runSeed();
  });

  afterAll(async () => {
    await closePools();
  });

  it('returns health check with clock state', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.clock).toBeDefined();
  });

  it.each([
    ['contractor1@apexinfra.com', 'contractor'],
    ['l1.pkg1@rodic.in', 'l1_officer'],
    ['l2.director@rodic.in', 'l2_officer'],
    ['l3.chief@rodic.in', 'l3_officer'],
    ['admin@rodic.in', 'admin']
  ])('logs in %s with role %s via httpOnly cookie and fetches /me', async (email, expectedRole) => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email, password: DEMO_PASSWORD });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe(expectedRole);
    const cookies = loginRes.headers['set-cookie'];
    expect(cookies).toBeDefined();

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', cookies);

    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe(email);
    expect(meRes.body.user.role).toBe(expectedRole);
  });

  it('rejects unauthenticated /api/auth/me and wrong passwords', async () => {
    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@rodic.in', password: 'WrongPassword' });
    expect(badLogin.status).toBe(401);
  });
});
