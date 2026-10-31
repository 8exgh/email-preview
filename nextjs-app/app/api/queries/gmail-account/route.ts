import { NextRequest, NextResponse } from 'next/server';
import { requireProcessor } from '@/lib/auth/middleware';
import { getGmailAccount } from '@/lib/db/system';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/queries/gmail-account');

export const dynamic = 'force-dynamic';

// Processor: the Gmail credentials and browser session for gmail previews
export async function GET(request: NextRequest) {
  try {
    const auth = requireProcessor(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const account = getGmailAccount();
    if (!account) return NextResponse.json({ error: 'Gmail account not configured' }, { status: 404 });

    // session is a fallback: the processor prefers the Chromium profile signed
    // in on its own host through the gmail-login workflow
    return NextResponse.json({
      address: account.address,
      appPassword: account.app_password,
      session: account.session_json ? JSON.parse(account.session_json) : null
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: any) {
    log.error('Gmail account query error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
