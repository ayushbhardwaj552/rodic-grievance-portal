import { z } from 'zod';

export const DEV_JWT_FALLBACK = 'dev-super-secret-change-in-production-min-32-chars';

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  INSTANCE_ID: z.string().default('app-1'),
  DATABASE_URL: z
    .string()
    .default('postgres://rodic_admin:rodic_admin_secret@localhost:5432/rodic_grievance'),
  APP_DB_URL: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default('12h'),
  COOKIE_NAME: z.string().default('rodic_token'),
  COOKIE_SECURE: z.string().optional(),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  CORS_ORIGINS: z.string().optional(),
  ENABLE_TEST_CLOCK: z.string().optional(),
  ESCALATION_POLL_MS: z.coerce.number().int().positive().default(15000),
  UPLOAD_DIR: z.string().default('./uploads'),
  VARIANT: z.enum(['NONE', 'A', 'B', 'C', 'D']).default('NONE'),
  DUPLICATE_SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.35)
});

export function parseEnv(rawInput = process.env) {
  const parsed = rawEnvSchema.parse(rawInput);
  const isProd = parsed.NODE_ENV === 'production';

  const jwtSecret = parsed.JWT_SECRET ?? (isProd ? '' : DEV_JWT_FALLBACK);
  if (isProd && (jwtSecret.length < 32 || jwtSecret === DEV_JWT_FALLBACK)) {
    throw new Error(
      'Invalid configuration: JWT_SECRET must be explicitly set (>= 32 chars, non-default) in production'
    );
  }
  if (!isProd && jwtSecret.length < 16) {
    throw new Error('Invalid configuration: JWT_SECRET must be at least 16 characters');
  }

  const rawCors = parsed.CORS_ORIGINS ?? (isProd ? '' : 'http://localhost:3000,http://localhost:5173');
  const corsOrigins = rawCors
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (corsOrigins.includes('*')) {
    throw new Error('Invalid configuration: CORS_ORIGINS cannot contain wildcard "*" with credentials');
  }
  if (isProd && corsOrigins.length === 0) {
    throw new Error('Invalid configuration: CORS_ORIGINS must specify at least one origin in production');
  }

  const enableTestClock =
    parsed.ENABLE_TEST_CLOCK !== undefined
      ? parsed.ENABLE_TEST_CLOCK === 'true'
      : !isProd;

  const cookieSecure =
    parsed.COOKIE_SECURE !== undefined
      ? parsed.COOKIE_SECURE === 'true'
      : isProd;

  if (parsed.COOKIE_SAMESITE === 'none' && !cookieSecure) {
    throw new Error('Invalid configuration: COOKIE_SAMESITE=none requires COOKIE_SECURE=true');
  }

  return {
    ...parsed,
    JWT_SECRET: jwtSecret,
    CORS_ORIGINS: corsOrigins,
    ENABLE_TEST_CLOCK: enableTestClock,
    COOKIE_SECURE: cookieSecure
  };
}

export const env = parseEnv();
