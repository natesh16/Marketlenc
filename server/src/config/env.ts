import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// The root .env is the single source of provider secrets (shared with the
// Python service). A service-local .env may override deployment specifics.
const rootEnv = path.resolve(process.cwd(), '..', '.env');
if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv });
dotenv.config();

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(5000),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/marketlens'),
  MONGODB_URI_DEV: z.string().optional().default(''),
  MONGODB_URI_PROD: z.string().optional().default(''),
  MONGODB_MAX_POOL: z.coerce.number().int().positive().default(20),
  UPLOAD_DIR: z.string().default('./storage/uploads'),
  CLIENT_DIST: z.string().default('../client/dist'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(25),
  MAX_INLINE_PARSE_MB: z.coerce.number().positive().default(8),
  PYTHON_SERVICE_URL: z.string().default('http://127.0.0.1:8001'),
  PYTHON_SERVICE_TOKEN: z.string().default(''),
  PYTHON_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  RESEARCH_TIMEOUT_MS: z.coerce.number().int().positive().default(240000),
  RESEARCH_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  RESEARCH_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(2),
  RESEARCH_CACHE_MINUTES: z.coerce.number().int().min(0).default(15),
  QUOTE_POLL_INTERVAL_MS: z.coerce.number().int().min(2000).default(10000),
  QUOTE_SNAPSHOT_PERSIST_MS: z.coerce.number().int().min(5000).default(60000),
  ALERT_SWEEP_INTERVAL_MS: z.coerce.number().int().min(15000).default(60000),
  RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600),
  RATE_LIMIT_RESEARCH_MAX: z.coerce.number().int().positive().default(30),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  NSE_HOLIDAYS: z.string().optional(),
  RESEND_API_KEY: z.string().optional().default(''),
  RESEND_FROM_EMAIL: z.string().optional().default(''),
  ALERT_EMAIL_TO: z.string().optional().default(''),
  ALERT_EMAIL_ENABLED: z
    .string()
    .optional()
    .default('true')
    .transform((value) => value !== 'false'),
  AUTH_SECRET: z.string().optional().default(''),
  AUTH_TOKEN_TTL_HOURS: z.coerce.number().int().positive().default(24),
  AUTH_LOGIN_ID: z.string().optional().default('marketlenc@5553'),
  AUTH_PASSWORD: z.string().optional().default('MarketLenc@99181'),
  DATA_RETENTION_HOURS: z.coerce.number().positive().default(24),
  DATA_CLEANUP_INTERVAL_MS: z.coerce.number().int().min(60_000).default(15 * 60 * 1000),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export function resolveMongoUri(config: {
  NODE_ENV: 'development' | 'test' | 'production';
  MONGODB_URI: string;
  MONGODB_URI_DEV?: string;
  MONGODB_URI_PROD?: string;
}): string {
  const prodUri = config.MONGODB_URI_PROD?.trim();
  const devUri = config.MONGODB_URI_DEV?.trim();
  if (config.NODE_ENV === 'production') {
    return prodUri || config.MONGODB_URI;
  }
  return devUri || config.MONGODB_URI;
}

export const env = {
  ...parsed.data,
  MONGODB_URI: resolveMongoUri(parsed.data),
  isProduction: parsed.data.NODE_ENV === 'production',
  uploadRoot: path.resolve(parsed.data.UPLOAD_DIR),
  pythonBase: parsed.data.PYTHON_SERVICE_URL.replace(/\/$/, ''),
};

export const DEFAULT_NSE_HOLIDAYS = [
  '2026-01-26',
  '2026-04-03',
  '2026-05-01',
  '2026-10-02',
  '2026-12-25',
];

export function nseHolidays(): Set<string> {
  if (!env.NSE_HOLIDAYS) return new Set(DEFAULT_NSE_HOLIDAYS);
  return new Set(env.NSE_HOLIDAYS.split(',').map((item) => item.trim()).filter(Boolean));
}

export type Env = typeof env;
