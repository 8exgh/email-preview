import { NextRequest, NextResponse } from 'next/server';
import { requireProcessor } from '@/lib/auth/middleware';
import { getEmailSource } from '@/lib/domain/queries';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/queries/email-source');

export const dynamic = 'force-dynamic';

// Processor: the submitted zip itself. The HTML entry travels in a header so
// the processor does not have to re-run the selection logic.
export async function GET(request: NextRequest) {
  try {
    const auth = requireProcessor(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const emailId = request.nextUrl.searchParams.get('emailId');
    if (!emailId) return NextResponse.json({ error: 'Missing emailId' }, { status: 400 });

    const source = getEmailSource(emailId);
    if (!source) return NextResponse.json({ error: 'Email not found' }, { status: 404 });

    return new NextResponse(new Uint8Array(source.zip), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(source.zip.length),
        'X-Html-Entry': encodeURIComponent(source.htmlEntry),
        'X-File-Name': encodeURIComponent(source.fileName),
        'Cache-Control': 'no-store'
      }
    });
  } catch (error: any) {
    log.error('Email source error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
