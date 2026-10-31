import { NextRequest, NextResponse } from 'next/server';
import { requireProcessor } from '@/lib/auth/middleware';
import { getPreviewsToRender } from '@/lib/domain/queries';
import { Device, isDevice } from '@/types/events';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/queries/previews-to-render');

export const dynamic = 'force-dynamic';

// Processor: the todo list, one task per (email, device) awaiting a render.
// ?devices=iphone,android,gmail limits it to what the caller can render: the
// Linux processor and the Windows (Outlook) worker share this queue.
export async function GET(request: NextRequest) {
  try {
    const auth = requireProcessor(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const raw = request.nextUrl.searchParams.get('devices');
    let onlyDevices: Device[] | undefined;
    if (raw !== null) {
      const parsed = raw.split(',').map(d => d.trim().toLowerCase()).filter(Boolean);
      if (parsed.length === 0 || !parsed.every(isDevice)) {
        return NextResponse.json({ error: 'devices must be a comma-separated list of iphone, android, gmail, outlook' }, { status: 400 });
      }
      onlyDevices = parsed as Device[];
    }

    return NextResponse.json({ tasks: getPreviewsToRender(Date.now(), onlyDevices) });
  } catch (error: any) {
    log.error('Previews to render error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
