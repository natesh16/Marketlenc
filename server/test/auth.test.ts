import { describe, expect, it } from 'vitest';
import {
  generateStrongPassword,
  hashPassword,
  validatePasswordStrength,
  verifyPassword,
} from '../src/services/auth/password.js';
import { signAuthToken, verifyAuthToken } from '../src/services/auth/token.js';

describe('auth password utilities', () => {
  it('hashes passwords with unique salts and verifies correctly', async () => {
    const plain = 'MarketLenc@99181';
    const hashA = await hashPassword(plain);
    const hashB = await hashPassword(plain);

    expect(hashA).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(hashA).not.toBe(hashB);
    expect(await verifyPassword(plain, hashA)).toBe(true);
    expect(await verifyPassword(plain, hashB)).toBe(true);
    expect(await verifyPassword(`${plain}x`, hashA)).toBe(false);
    expect(await verifyPassword(plain, 'invalid-hash')).toBe(false);
  });

  it('auto-generates strong passwords that pass strength validation', () => {
    for (let i = 0; i < 10; i += 1) {
      const pwd = generateStrongPassword(16);
      expect(pwd.length).toBe(16);
      const strength = validatePasswordStrength(pwd);
      expect(strength.valid).toBe(true);
      expect(strength.score).toBe(5);
      expect(strength.errors).toEqual([]);
    }
  });

  it('rejects weak passwords with descriptive errors', () => {
    const weak = validatePasswordStrength('short');
    expect(weak.valid).toBe(false);
    expect(weak.errors.length).toBeGreaterThanOrEqual(4);
  });
});

describe('auth token utilities', () => {
  it('signs and verifies access tokens for marketlenc@5553', () => {
    const token = signAuthToken({ id: 'marketlens-primary', loginId: 'marketlenc@5553', role: 'admin' });
    const payload = verifyAuthToken(token);

    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe('marketlens-primary');
    expect(payload?.loginId).toBe('marketlenc@5553');
    expect(payload?.role).toBe('admin');

    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
    expect(verifyAuthToken(tampered)).toBeNull();
  });
});
