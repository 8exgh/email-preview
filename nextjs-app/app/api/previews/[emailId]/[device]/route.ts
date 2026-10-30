import { NextRequest, NextResponse } from 'next/server';
import { requireClientOrAdmin, canAccessEmail } from '@/lib/auth/middleware';
import { getEmailState, getPreviewAsset } from '@/lib/domain/queries';
import { isDevice } from '@/types/events';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/previews');

export const dynamic = 'force-dynamic';

// API client (or admin): download a ready preview as PNG.
// GET /api/previews/<emailId>/<iphone|android>
export async function GET(request: NextRequest, context: { params: Promise<{ emailId: string; device: string }> }) {
  try {
    const auth = requireClientOrAdmin(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const { emailId, device } = await context.params;
    if (!isDevice(device)) return NextResponse.json({ error: 'Unknown device' }, { status: 404 });

    const state = getEmailState(emailId);
    if (!state || !canAccessEmail(auth.principal, state.apiKeyId!)) {
      return NextResponse.json({ error: 'Email not found' }, { status: 404 });
    }

    const preview = state.previews[device];
    if (!preview) return NextResponse.json({ error: `Preview for ${device} was not requested` }, { status: 404 });
    if (preview.status !== 'ready') {
      return NextResponse.json(
        { error: `Preview for ${device} is ${preview.status}`, status: preview.status },
        { status: 409 }
      );
    }

    const asset = getPreviewAsset(emailId, device);
    if (!asset) return NextResponse.json({ error: 'Preview asset missing' }, { status: 500 });

    const inline = request.nextUrl.searchParams.get('inline') === '1';
    return new NextResponse(new Uint8Array(asset.image), {
      status: 200,
      headers: {
        'Content-Type': asset.contentType,
        'Content-Length': String(asset.image.length),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${asset.fileName}"`,
        // The PNG for a given (email, device) never changes once ready
        'Cache-Control': 'private, max-age=31536000, immutable'
      }
    });
  } catch (error: any) {
    log.error('Preview download error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
