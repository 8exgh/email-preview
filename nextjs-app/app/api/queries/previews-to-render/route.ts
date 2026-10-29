import { NextRequest, NextResponse } from 'next/server';
import { requireProcessor } from '@/lib/auth/middleware';
import { getPreviewsToRender } from '@/lib/domain/queries';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/queries/previews-to-render');

export const dynamic = 'force-dynamic';

// Processor: the todo list, one task per (email, device) awaiting a render
export async function GET(request: NextRequest) {
  try {
    const auth = requireProcessor(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    return NextResponse.json({ tasks: getPreviewsToRender() });
  } catch (error: any) {
    log.error('Previews to render error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
