import { NextRequest, NextResponse } from 'next/server';
import { requireClientOrAdmin } from '@/lib/auth/middleware';
import { listEmails } from '@/lib/domain/queries';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/queries/emails');

export const dynamic = 'force-dynamic';

// API client: the emails this key submitted. Admin: all of them.
export async function GET(request: NextRequest) {
  try {
    const auth = requireClientOrAdmin(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const emails = auth.principal.kind === 'client'
      ? listEmails(auth.principal.apiKeyId).map(({ apiKeyId: _omit, ...rest }) => rest)
      : listEmails();
    return NextResponse.json({ emails }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: any) {
    log.error('List emails error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
