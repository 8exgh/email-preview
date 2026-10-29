import { describe, it, expect } from 'vitest';
import { createApiKey, authenticateApiKey } from '@/lib/auth/api-keys';
import { revokeApiKey, listApiKeys } from '@/lib/db/system';
import { issueLoginCode, verifyLoginCode, MAX_CODE_ATTEMPTS, CODE_TTL_MINUTES, RESEND_COOLDOWN_MS } from '@/lib/auth/login-codes';
import { signAdminToken, verifyAdminToken } from '@/lib/auth/jwt';
import { isAdminEmail } from '@/lib/auth/admins';

describe('API keys', () => {
  it('authenticates a created key and stops after revocation', () => {
    const created = createApiKey('Studio renderer', 'sean@besavvier.com');
    expect(created.plaintext).toMatch(/^ep_[0-9a-f]{40}$/);
    expect(authenticateApiKey(created.plaintext)?.id).toBe(created.id);
    expect(authenticateApiKey('ep_' + '0'.repeat(40))).toBeNull();
    expect(authenticateApiKey('garbage')).toBeNull();

    expect(revokeApiKey(created.id, Date.now())).toBe(true);
    expect(authenticateApiKey(created.plaintext)).toBeNull();
    expect(revokeApiKey(created.id, Date.now())).toBe(false);
  });

  it('never stores the plaintext', () => {
    const created = createApiKey('x', 'admin');
    const stored = listApiKeys()[0];
    expect(stored.key_hash).not.toContain(created.plaintext);
    expect(stored.key_prefix).toBe(created.plaintext.slice(0, 11));
  });
});

describe('login codes', () => {
  const email = 'sean@besavvier.com';

  it('verifies the latest code once', () => {
    const t0 = 1_700_000_000_000;
    const issued = issueLoginCode(email, t0);
    expect(issued.issued).toBe(true);
    if (!issued.issued) return;
    expect(verifyLoginCode(email, '000000', t0 + 1)).toBe(issued.code === '000000' ? 'ok' : 'invalid');
    expect(verifyLoginCode(email, issued.code, t0 + 1)).toBe('ok');
    expect(verifyLoginCode(email, issued.code, t0 + 2)).toBe('invalid'); // consumed
  });

  it('expires codes and limits guesses', () => {
    const t0 = 1_700_000_000_000;
    const issued = issueLoginCode(email, t0);
    if (!issued.issued) throw new Error('expected a code');
    expect(verifyLoginCode(email, issued.code, t0 + CODE_TTL_MINUTES * 60_000 + 1)).toBe('expired');

    const second = issueLoginCode(email, t0 + RESEND_COOLDOWN_MS + 1);
    if (!second.issued) throw new Error('expected a code');
    const wrong = second.code === '123456' ? '654321' : '123456';
    for (let i = 1; i <= MAX_CODE_ATTEMPTS; i++) {
      expect(verifyLoginCode(email, wrong, t0 + RESEND_COOLDOWN_MS + 2)).toBe(i === MAX_CODE_ATTEMPTS ? 'too-many-attempts' : 'invalid');
    }
    expect(verifyLoginCode(email, second.code, t0 + RESEND_COOLDOWN_MS + 3)).toBe('too-many-attempts');
  });

  it('throttles resends', () => {
    const t0 = 1_700_000_000_000;
    expect(issueLoginCode(email, t0).issued).toBe(true);
    const again = issueLoginCode(email, t0 + 1000);
    expect(again.issued).toBe(false);
    if (!again.issued) expect(again.retryAfterMs).toBe(RESEND_COOLDOWN_MS - 1000);
  });
});

describe('admin session', () => {
  it('round-trips an admin token', () => {
    const token = signAdminToken('sean@besavvier.com');
    expect(verifyAdminToken(token)).toMatchObject({ sub: 'sean@besavvier.com', role: 'admin' });
    expect(verifyAdminToken(token + 'x')).toBeNull();
  });

  it('defaults the allow-list to the operator', () => {
    expect(isAdminEmail('Sean@BeSavvier.com')).toBe(true);
    expect(isAdminEmail('someone@example.com')).toBe(false);
  });
});
