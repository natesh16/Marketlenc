import { env } from './env.js';

/**
 * Normalize one configured origin.
 * Accepts values like:
 *   https://app.vercel.app
 *   https://app.vercel.app/          (trailing slash)
 *   "https://app.vercel.app"         (quoted)
 *   app.vercel.app                   (missing scheme -> https)
 *   https://*.vercel.app             (wildcard for preview deployments)
 */
function normalizeOrigin(value: string): string | null {
  const raw = value.trim().replace(/^["']|["']$/g, '');
  if (!raw) return null;
  if (raw === '*') return '*';
  if (raw.includes('*')) return raw.replace(/\/+$/, '');
  try {
    return new URL(raw).origin;
  } catch {
    try {
      return new URL(`https://${raw}`).origin;
    } catch {
      return raw.replace(/\/+$/, '');
    }
  }
}

export const allowedOrigins = env.CLIENT_ORIGIN.split(/[\s,;]+/)
  .map(normalizeOrigin)
  .filter((value): value is string => Boolean(value));

export function isOriginAllowed(origin: string): boolean {
  return allowedOrigins.some((allowed) => {
    if (allowed === '*') return true;
    if (!allowed.includes('*')) return origin === allowed;
    const pattern = new RegExp(
      `^${allowed
        .split('*')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*')}$`,
    );
    return pattern.test(origin);
  });
}
