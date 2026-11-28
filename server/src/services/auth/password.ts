import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);

const HASH_PREFIX = 'scrypt';
const SALT_BYTES = 16;
const KEY_LENGTH = 64;

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{}?';
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS;

export interface PasswordStrengthResult {
  valid: boolean;
  score: number;
  errors: string[];
}

/**
 * Hashes a plaintext password using scrypt with a random 16-byte salt.
 */
export async function hashPassword(password: string): Promise<string> {
  if (!password) {
    throw new Error('Password must not be empty');
  }
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;
  return `${HASH_PREFIX}$${salt}$${derived.toString('hex')}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash using constant-time comparison.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== HASH_PREFIX) return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  const expected = Buffer.from(keyHex, 'hex');
  if (expected.length !== KEY_LENGTH) return false;

  const actual = (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Generates a cryptographically random strong password containing uppercase,
 * lowercase, numeric, and special characters.
 */
export function generateStrongPassword(length = 16): string {
  const targetLength = Math.max(12, Math.min(64, Math.floor(length)));
  const chars: string[] = [
    UPPER[crypto.randomInt(UPPER.length)],
    LOWER[crypto.randomInt(LOWER.length)],
    DIGITS[crypto.randomInt(DIGITS.length)],
    SYMBOLS[crypto.randomInt(SYMBOLS.length)],
  ];

  while (chars.length < targetLength) {
    chars.push(ALL_CHARS[crypto.randomInt(ALL_CHARS.length)]);
  }

  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

/**
 * Validates password strength against security requirements.
 */
export function validatePasswordStrength(password: string): PasswordStrengthResult {
  const errors: string[] = [];
  let score = 0;

  if (password.length >= 10) score += 1;
  else errors.push('Must be at least 10 characters long');

  if (/[A-Z]/.test(password)) score += 1;
  else errors.push('Must include at least one uppercase letter');

  if (/[a-z]/.test(password)) score += 1;
  else errors.push('Must include at least one lowercase letter');

  if (/[0-9]/.test(password)) score += 1;
  else errors.push('Must include at least one number');

  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  else errors.push('Must include at least one special character');

  return {
    valid: errors.length === 0,
    score,
    errors,
  };
}
