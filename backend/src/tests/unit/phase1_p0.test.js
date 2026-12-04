import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import { DEV_JWT_FALLBACK, parseEnv } from '../../config/env.js';
import { createApp } from '../../app.js';
import { adminPool, pool, withTx } from '../../db/pool.js';
import { runEscalationSweep } from '../../modules/escalation/escalation.service.js';

describe('Phase 1 P0 Fixes: Env Guards, CORS Allowlist, Pool Error Handling & Lock Release', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects missing, default, or short JWT_SECRET in production', () => {
    const baseProd = {
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://portal.rodic.in'
    };

    expect(() => parseEnv(baseProd)).toThrow(/JWT_SECRET/);
    expect(() => parseEnv({ ...baseProd, JWT_SECRET: DEV_JWT_FALLBACK })).toThrow(/JWT_SECRET/);
    expect(() => parseEnv({ ...baseProd, JWT_SECRET: 'too-short-secret' })).toThrow(/JWT_SECRET/);
  });

  it('disables ENABLE_TEST_CLOCK, normalizes CORS trailing slashes, and enables COOKIE_SECURE by default in production', () => {
    const cfg = parseEnv({
      NODE_ENV: 'production',
      JWT_SECRET: 'prod-strong-secret-key-at-least-32-characters-long',
      CORS_ORIGINS: 'https://portal.rodic.in/, https://rodic-grievance-portal.vercel.app///'
    });

    expect(cfg.ENABLE_TEST_CLOCK).toBe(false);
    expect(cfg.COOKIE_SECURE).toBe(true);
    expect(cfg.COOKIE_SAMESITE).toBe('lax');
    expect(cfg.CORS_ORIGINS).toEqual([
      'https://portal.rodic.in',
      'https://rodic-grievance-portal.vercel.app'
    ]);
  });

  it('requires COOKIE_SECURE=true when COOKIE_SAMESITE=none', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        COOKIE_SAMESITE: 'none',
        COOKIE_SECURE: 'false'
      })
    ).toThrow(/COOKIE_SAMESITE=none/);

    const crossOriginProd = parseEnv({
      NODE_ENV: 'production',
      JWT_SECRET: 'prod-strong-secret-key-at-least-32-characters-long',
      CORS_ORIGINS: 'https://rodic-frontend.vercel.app',
      COOKIE_SECURE: 'true',
      COOKIE_SAMESITE: 'none'
    });
    expect(crossOriginProd.COOKIE_SECURE).toBe(true);
    expect(crossOriginProd.COOKIE_SAMESITE).toBe('none');
  });

  it('rejects wildcard or missing CORS_ORIGINS in production', () => {
    const prodWithSecret = {
      NODE_ENV: 'production',
      JWT_SECRET: 'prod-strong-secret-key-at-least-32-characters-long'
    };

    expect(() => parseEnv(prodWithSecret)).toThrow(/CORS_ORIGINS/);
    expect(() => parseEnv({ ...prodWithSecret, CORS_ORIGINS: '*' })).toThrow(/wildcard/);
  });

  it('enforces explicit CORS origin allowlist on API requests', async () => {
    const app = createApp();

    const allowed = await request(app)
      .options('/api/auth/login')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'POST');
    expect(allowed.status).toBe(204);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');

    const blocked = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(blocked.status).toBe(403);
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('attaches error listeners on both pg pools and releases client cleanly on advisory lock failure', async () => {
    expect(pool.listenerCount('error')).toBeGreaterThanOrEqual(1);
    expect(adminPool.listenerCount('error')).toBeGreaterThanOrEqual(1);

    const mockClient = {
      query: vi.fn().mockRejectedValueOnce(new Error('DB connection dropped during pg_try_advisory_lock')),
      release: vi.fn()
    };
    vi.spyOn(pool, 'connect').mockResolvedValueOnce(mockClient);

    await expect(runEscalationSweep({ useAdvisoryLock: true })).rejects.toThrow(/pg_try_advisory_lock/);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
    expect(mockClient.release).toHaveBeenCalledWith(true);
  });

  it('destroys socket only when ROLLBACK fails inside withTx, not on normal app error', async () => {
    const healthyClient = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn()
    };
    vi.spyOn(pool, 'connect').mockResolvedValueOnce(healthyClient);

    await expect(
      withTx(async () => {
        throw new Error('Normal validation/app error');
      })
    ).rejects.toThrow('Normal validation/app error');
    expect(healthyClient.release).toHaveBeenCalledWith(false);

    const brokenClient = {
      query: vi
        .fn()
        .mockResolvedValueOnce({}) // BEGIN
        .mockRejectedValueOnce(new Error('ROLLBACK failed')), // ROLLBACK
      release: vi.fn()
    };
    vi.spyOn(pool, 'connect').mockResolvedValueOnce(brokenClient);

    await expect(
      withTx(async () => {
        throw new Error('Query failed');
      })
    ).rejects.toThrow('Query failed');
    expect(brokenClient.release).toHaveBeenCalledWith(true);
  });
});
