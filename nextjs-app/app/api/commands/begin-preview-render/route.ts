import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireProcessor } from '@/lib/auth/middleware';
import { handleBeginPreviewRender, DomainError } from '@/lib/domain/commands';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/commands/begin-preview-render');

const Schema = z.object({
  emailId: z.string().uuid(),
  device: z.enum(['iphone', 'android', 'gmail', 'outlook'])
});

// Processor: claim one (email, device) before rendering it. A 409 means
// another worker got there first (or the preview is already done).
export async function POST(request: NextRequest) {
  try {
    const auth = requireProcessor(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const validation = Schema.safeParse(await request.json().catch(() => ({})));
    if (!validation.success) {
      return NextResponse.json({ error: 'Invalid input', details: validation.error.issues }, { status: 400 });
    }

    const started = handleBeginPreviewRender(validation.data);
    log.info(`Render started: ${validation.data.emailId}/${validation.data.device} attempt ${started.attemptNumber}`);
    return NextResponse.json({ ok: true, attemptNumber: started.attemptNumber });
  } catch (error: any) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    log.error('Begin preview render error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
