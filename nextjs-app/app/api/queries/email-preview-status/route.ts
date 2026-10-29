import { NextRequest, NextResponse } from 'next/server';
import { requireClientOrAdmin, canAccessEmail } from '@/lib/auth/middleware';
import { getEmailState, toPreviewStatus } from '@/lib/domain/queries';
import { publicBaseUrl } from '@/lib/utils/base-url';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/queries/email-preview-status');

export const dynamic = 'force-dynamic';

// API client (or admin): GET ?emailId=<uuid>
// Each device reports submitted | processing | ready | failed and, when
// ready, the absolute URL to download its PNG.
export async function GET(request: NextRequest) {
  try {
    const auth = requireClientOrAdmin(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const emailId = request.nextUrl.searchParams.get('emailId');
    if (!emailId) return NextResponse.json({ error: 'Missing emailId' }, { status: 400 });

    const state = getEmailState(emailId);
    // A key cannot tell whether an id exists for someone else: both are 404
    if (!state || !canAccessEmail(auth.principal, state.apiKeyId!)) {
      return NextResponse.json({ error: 'Email not found' }, { status: 404 });
    }

    return NextResponse.json(toPreviewStatus(emailId, state, publicBaseUrl(request)), {
      headers: { 'Cache-Control': 'no-store' }
    });
  } catch (error: any) {
    log.error('Email preview status error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
