import { describe, it, expect } from 'vitest';
import { getGmailAccount, saveGmailAccount, saveGmailSession, recordGmailResult, clearGmailAccount } from '@/lib/db/system';
import { gmailAccountView } from '@/lib/admin/gmail-view';

describe('gmail account settings', () => {
  it('is unconfigured until saved, then tracks session and results', () => {
    expect(gmailAccountView()).toEqual({ configured: false });
    expect(saveGmailSession('{}', 1)).toBe(false); // nothing to attach a session to

    saveGmailAccount({ address: 'previews@gmail.com', appPassword: 'abcdefghijklmnop' }, 10);
    expect(getGmailAccount()?.app_password).toBe('abcdefghijklmnop');
    expect(gmailAccountView()).toMatchObject({ configured: true, address: 'previews@gmail.com', hasSession: false });

    expect(saveGmailSession('{"cookies":[]}', 20)).toBe(true);
    recordGmailResult(false, 'session expired', 30);
    expect(gmailAccountView()).toMatchObject({ hasSession: true, sessionUploadedAt: 20, lastError: 'session expired', lastErrorAt: 30 });

    // Re-saving credentials clears the error; a success records lastOkAt
    saveGmailAccount({ address: 'previews@gmail.com', appPassword: 'qrstuvwxyzabcdef' }, 40);
    expect(gmailAccountView()).toMatchObject({ lastError: null, hasSession: true });
    recordGmailResult(true, null, 50);
    expect(gmailAccountView()).toMatchObject({ lastOkAt: 50 });

    clearGmailAccount();
    expect(gmailAccountView()).toEqual({ configured: false });
  });
});
