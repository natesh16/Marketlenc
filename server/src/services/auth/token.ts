import crypto from 'node:crypto';
import { env } from '../../config/env.js';

export interface AuthTokenPayload {
  sub: string;
  loginId: string;
  role: string;
  iat: number;
  exp: number;
}

const DEV_FALLBACK_SECRET = 'marketlens-dev-auth-secret-change-in-production';

function getSecret(): string {
  const configured = env.AUTH_SECRET.trim();
  if (configured) return configured;
  if (env.isProduction) {
    throw new Error('AUTH_SECRET must be configured in production');
  }
  return DEV_FALLBACK_SECRET;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

/**
 * Signs an HMAC-SHA256 JWT-style access token for an authenticated user.
 */
export function signAuthToken(user: { id: string; loginId: string; role: string }): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = Math.max(1, env.AUTH_TOKEN_TTL_HOURS) * 3600;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      loginId: user.loginId,
      role: user.role,
      iat: nowSec,
      exp: nowSec + ttlSec,
    } satisfies AuthTokenPayload),
  );
  const data = `${header}.${payload}`;
  const sig = base64UrlEncode(crypto.createHmac('sha256', getSecret()).update(data).digest());
  return `${data}.${sig}`;
}

/**
 * Verifies an HMAC-SHA256 access token and returns its payload if valid and unexpired.
 */
export function verifyAuthToken(token: string): AuthTokenPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return null;

  const data = `${header}.${payload}`;
  const expectedSig = base64UrlEncode(crypto.createHmac('sha256', getSecret()).update(data).digest());

  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(payload).toString('utf8')) as AuthTokenPayload;
    if (!parsed.sub || !parsed.loginId || typeof parsed.exp !== 'number') return null;
    if (Math.floor(Date.now() / 1000) >= parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
