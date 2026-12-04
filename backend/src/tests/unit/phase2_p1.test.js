import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { createApp } from '../../app.js';
import { errorHandler } from '../../common/middleware/errorHandler.js';
import { parsePositiveIntId } from '../../common/middleware/validate.js';
import { assertOfficerAuthorized } from '../../modules/grievances/grievance.service.js';
import { cleanupUploadedFiles } from '../../modules/files/files.service.js';
import { pool } from '../../db/pool.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('Phase 2 P1 Fixes: Officer Auth, ID Validation, MulterError & File Cleanup', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('allows only current_officer_id or admin in assertOfficerAuthorized (blocks cross-package & on-leave officers)', () => {
    const grievance = { current_level: 1, current_officer_id: 10 };

    expect(() => assertOfficerAuthorized({ id: 10, role: 'l1_officer' }, grievance)).not.toThrow();
    expect(() => assertOfficerAuthorized({ id: 99, role: 'admin' }, grievance)).not.toThrow();

    // Another L1 officer (e.g. PKG-03 engineer) MUST be blocked
    expect(() => assertOfficerAuthorized({ id: 11, role: 'l1_officer' }, grievance)).toThrow(/currently assigned officer/);

    // Alternate officer (e.g. L2 user covering L1 leave) IS allowed when current_officer_id matches
    expect(() => assertOfficerAuthorized({ id: 25, role: 'l2_officer' }, { current_level: 1, current_officer_id: 25 })).not.toThrow();
  });

  it('rejects non-integer, zero, or negative IDs cleanly with 400 BadRequestError', async () => {
    expect(() => parsePositiveIntId('abc')).toThrow(/Invalid id parameter/);
    expect(() => parsePositiveIntId('0')).toThrow(/Invalid id parameter/);
    expect(() => parsePositiveIntId('-5')).toThrow(/Invalid id parameter/);
    expect(() => parsePositiveIntId('1.5')).toThrow(/Invalid id parameter/);
    expect(parsePositiveIntId('42')).toBe(42);

    // Mock auth middleware lookup so we exercise the route-level :id check directly via Supertest
    vi.spyOn(pool, 'query').mockResolvedValueOnce({
      rows: [{ id: 8, email: 'admin@rodic.in', full_name: 'Admin', role: 'admin', company_id: null, active: true }]
    });
    const jwt = (await import('jsonwebtoken')).default;
    const { env } = await import('../../config/env.js');
    const token = jwt.sign({ sub: 8, role: 'admin' }, env.JWT_SECRET);

    const app = createApp();
    const res = await request(app)
      .post('/api/grievances/not-a-number/acknowledge')
      .set('Cookie', [`${env.COOKIE_NAME}=${token}`]);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('maps MulterError to 400 UPLOAD_ERROR instead of 500 and cleans up orphaned files', async () => {
    const miniApp = express();
    miniApp.get('/err-size', (_req, _res, next) => {
      const e = new Error('File too large');
      e.name = 'MulterError';
      e.code = 'LIMIT_FILE_SIZE';
      next(e);
    });
    miniApp.use(errorHandler);

    const res = await request(miniApp).get('/err-size');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UPLOAD_ERROR');

    const tmpFile = path.join(os.tmpdir(), `rodic-orphan-${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, 'temp');
    expect(fs.existsSync(tmpFile)).toBe(true);
    await cleanupUploadedFiles([{ path: tmpFile }]);
    expect(fs.existsSync(tmpFile)).toBe(false);
  });
});
