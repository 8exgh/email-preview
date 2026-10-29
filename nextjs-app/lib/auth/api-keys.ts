import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { ApiKeyRecord, getApiKeyByHash, insertApiKey, touchApiKey } from '@/lib/db/system';

// Client API keys: "ep_" + 40 hex characters. Only the SHA-256 hash is
// stored; the plaintext is shown once, when the admin creates the key.
export const API_KEY_PREFIX = 'ep_';
const API_KEY_PATTERN = /^ep_[0-9a-f]{40}$/;

export function hashApiKey(plaintext: string): string {
  return crypto.createHash('sha256').update(plaintext).digest('hex');
}

export function looksLikeApiKey(value: string): boolean {
  return API_KEY_PATTERN.test(value);
}

export interface CreatedApiKey {
  id: string;
  plaintext: string;
  prefix: string;
  description: string;
  createdAt: number;
}

export function createApiKey(description: string, createdBy: string, now = Date.now()): CreatedApiKey {
  const plaintext = API_KEY_PREFIX + crypto.randomBytes(20).toString('hex');
  const prefix = plaintext.slice(0, API_KEY_PREFIX.length + 8); // shown in lists: ep_1a2b3c4d
  const id = uuidv4();
  insertApiKey({
    id,
    key_hash: hashApiKey(plaintext),
    key_prefix: prefix,
    description,
    created_by: createdBy,
    created_at: now
  });
  return { id, plaintext, prefix, description, createdAt: now };
}

const TOUCH_INTERVAL_MS = 60 * 1000;

// Resolves a presented key to its record if it exists and is not revoked.
export function authenticateApiKey(plaintext: string, now = Date.now()): ApiKeyRecord | null {
  if (!looksLikeApiKey(plaintext)) return null;
  const record = getApiKeyByHash(hashApiKey(plaintext));
  if (!record || record.revoked_at) return null;
  if (!record.last_used_at || now - record.last_used_at > TOUCH_INTERVAL_MS) {
    touchApiKey(record.id, now);
  }
  return record;
}
