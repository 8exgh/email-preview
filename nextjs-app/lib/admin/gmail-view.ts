import { getGmailAccount } from '@/lib/db/system';

// What the admin UI may see about the Gmail account: never the app password
// or the browser session, only whether they are present and how they fared.
export function gmailAccountView() {
  const account = getGmailAccount();
  if (!account) return { configured: false as const };
  return {
    configured: true as const,
    address: account.address,
    hasAppPassword: Boolean(account.app_password),
    hasSession: Boolean(account.session_json),
    sessionUploadedAt: account.session_uploaded_at,
    updatedAt: account.updated_at,
    lastOkAt: account.last_ok_at,
    lastError: account.last_error,
    lastErrorAt: account.last_error_at
  };
}
