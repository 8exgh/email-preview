import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireProcessor } from '@/lib/auth/middleware';
import { handleRecordPreviewRenderFailed, DomainError } from '@/lib/domain/commands';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/commands/record-preview-render-failed');

const Schema = z.object({
  emailId: z.string().uuid(),
  device: z.enum(['iphone', 'android', 'gmail', 'outlook']),
  errorMessage: z.string().trim().min(1).max(4000)
});

// Processor: the attempt failed. The preview goes back to "submitted" for a
// retry, or to "failed" once the attempts are used up.
export async function POST(request: NextRequest) {
  try {
    const auth = requireProcessor(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const validation = Schema.safeParse(await request.json().catch(() => ({})));
    if (!validation.success) {
      return NextResponse.json({ error: 'Invalid input', details: validation.error.issues }, { status: 400 });
    }

    const failed = handleRecordPreviewRenderFailed(validation.data);
    log.warn(`Render failed: ${validation.data.emailId}/${validation.data.device} attempt ${failed.attemptNumber}: ${validation.data.errorMessage}`);
    return NextResponse.json({ ok: true, attemptNumber: failed.attemptNumber });
  } catch (error: any) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    log.error('Record preview render failed error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
