import crypto from 'node:crypto';
import { env } from '../../config/env.js';

const DEV_FALLBACK_KEY_MATERIAL = 'marketlens-dev-broker-vault-key-change-in-production';

function deriveKey(): Buffer {
  const secret = env.AUTH_SECRET.trim() || DEV_FALLBACK_KEY_MATERIAL;
  return crypto.createHash('sha256').update(`broker-vault:${secret}`).digest();
}

export function encryptBrokerCredentials(payload: Record<string, string>): {
  encryptedCredentials: string;
  iv: string;
  authTag: string;
} {
  const key = deriveKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedCredentials: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptBrokerCredentials(record: {
  encryptedCredentials: string;
  iv: string;
  authTag: string;
}): Record<string, string> {
  if (!record.encryptedCredentials || !record.iv || !record.authTag) return {};
  const key = deriveKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(record.iv, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(record.authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(record.encryptedCredentials, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as Record<string, string>;
}
