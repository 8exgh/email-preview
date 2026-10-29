import crypto from 'crypto';
import {
  consumeLoginCode,
  deleteExpiredLoginCodes,
  getLatestLoginCode,
  incrementLoginCodeAttempts,
  insertLoginCode
} from '@/lib/db/system';

export const CODE_TTL_MINUTES = 10;
export const MAX_CODE_ATTEMPTS = 5;
export const RESEND_COOLDOWN_MS = 30 * 1000;

function hashCode(email: string, code: string): string {
  const pepper = process.env.JWT_SECRET || '';
  return crypto.createHash('sha256').update(`${email}:${code}:${pepper}`).digest('hex');
}

export function generateCode(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export type IssueResult = { issued: true; code: string } | { issued: false; retryAfterMs: number };

// Creates a fresh code for the email, unless one was issued moments ago.
export function issueLoginCode(email: string, now = Date.now()): IssueResult {
  const normalized = email.trim().toLowerCase();
  const latest = getLatestLoginCode(normalized);
  if (latest && !latest.consumed_at && now - latest.created_at < RESEND_COOLDOWN_MS) {
    return { issued: false, retryAfterMs: RESEND_COOLDOWN_MS - (now - latest.created_at) };
  }
  deleteExpiredLoginCodes(now);
  const code = generateCode();
  insertLoginCode({
    email: normalized,
    codeHash: hashCode(normalized, code),
    expiresAt: now + CODE_TTL_MINUTES * 60 * 1000,
    createdAt: now
  });
  return { issued: true, code };
}

export type VerifyResult = 'ok' | 'invalid' | 'expired' | 'too-many-attempts';

// Only the most recent code counts; wrong guesses are counted against it.
export function verifyLoginCode(email: string, code: string, now = Date.now()): VerifyResult {
  const normalized = email.trim().toLowerCase();
  const latest = getLatestLoginCode(normalized);
  if (!latest || latest.consumed_at) return 'invalid';
  if (latest.expires_at < now) return 'expired';
  if (latest.attempts >= MAX_CODE_ATTEMPTS) return 'too-many-attempts';

  const expected = Buffer.from(latest.code_hash, 'hex');
  const actual = Buffer.from(hashCode(normalized, code.trim()), 'hex');
  const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  if (!matches) {
    incrementLoginCodeAttempts(latest.id);
    return latest.attempts + 1 >= MAX_CODE_ATTEMPTS ? 'too-many-attempts' : 'invalid';
  }

  consumeLoginCode(latest.id, now);
  return 'ok';
}
