import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/middleware';
import { getGmailAccount, saveGmailSession } from '@/lib/db/system';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/admin/gmail-account/session');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_SESSION_BYTES = 2 * 1024 * 1024;

// Admin: upload the Playwright storage state captured by
// `npm run gmail:login` in background-processor. multipart field "session"
// (a JSON file) or a raw JSON body.
export async function POST(request: NextRequest) {
  try {
    const auth = requireAdmin(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });
    if (!getGmailAccount()) {
      return NextResponse.json({ error: 'Set the Gmail address and app password first' }, { status: 409 });
    }

    let text: string;
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('session');
      if (!(file instanceof File)) return NextResponse.json({ error: 'Attach the session JSON as the "session" field' }, { status: 400 });
      if (file.size > MAX_SESSION_BYTES) return NextResponse.json({ error: 'Session file is too large' }, { status: 413 });
      text = await file.text();
    } else {
      text = await request.text();
      if (text.length > MAX_SESSION_BYTES) return NextResponse.json({ error: 'Session is too large' }, { status: 413 });
    }

    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: 'The session is not valid JSON' }, { status: 400 });
    }
    const cookies: any[] = Array.isArray(parsed?.cookies) ? parsed.cookies : [];
    const googleCookies = cookies.filter(c => typeof c?.domain === 'string' && /google\.com$/.test(c.domain));
    if (googleCookies.length === 0) {
      return NextResponse.json({ error: 'The session has no google.com cookies; sign in to Gmail before saving it' }, { status: 400 });
    }

    saveGmailSession(JSON.stringify(parsed));
    log.info(`Gmail session uploaded (${googleCookies.length} google.com cookies)`);
    return NextResponse.json({ ok: true, cookies: googleCookies.length });
  } catch (error: any) {
    log.error('Upload Gmail session error:', error);
    return NextResponse.json({ error: 'Could not save the Gmail session' }, { status: 500 });
  }
}
