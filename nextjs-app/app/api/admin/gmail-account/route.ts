import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth/middleware';
import { clearGmailAccount, saveGmailAccount } from '@/lib/db/system';
import { gmailAccountView } from '@/lib/admin/gmail-view';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/admin/gmail-account');

export const dynamic = 'force-dynamic';

// Admin: the Gmail account used for gmail previews (never returns the password or session)
export async function GET(request: NextRequest) {
  const auth = requireAdmin(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });
  return NextResponse.json(gmailAccountView());
}

const Schema = z.object({
  address: z.string().trim().toLowerCase().email(),
  // Optional: without it the processor sends the test email from the system
  // SMTP sender to this address instead of from the account itself
  appPassword: z.string().trim().max(100).optional().default('')
});

// Admin: set or replace the address (+ optional app password)
export async function PUT(request: NextRequest) {
  try {
    const auth = requireAdmin(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const validation = Schema.safeParse(await request.json().catch(() => ({})));
    if (!validation.success) {
      return NextResponse.json({ error: 'A Gmail address is required' }, { status: 400 });
    }
    const { address, appPassword } = validation.data;
    if (appPassword && appPassword.replace(/ /g, '').length < 8) {
      return NextResponse.json({ error: 'The app password looks too short; leave it empty to send from the system account instead' }, { status: 400 });
    }
    saveGmailAccount({ address, appPassword: appPassword.replace(/ /g, '') });
    log.info(`Gmail account set to ${address}`);
    return NextResponse.json(gmailAccountView());
  } catch (error: any) {
    log.error('Save Gmail account error:', error);
    return NextResponse.json({ error: 'Could not save the Gmail account' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const auth = requireAdmin(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });
  clearGmailAccount();
  log.info('Gmail account cleared');
  return NextResponse.json({ configured: false });
}
