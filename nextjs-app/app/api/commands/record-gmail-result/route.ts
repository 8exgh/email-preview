import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireProcessor } from '@/lib/auth/middleware';
import { recordGmailResult } from '@/lib/db/system';

const Schema = z.object({
  ok: z.boolean(),
  error: z.string().trim().max(2000).nullable().optional()
});

// Processor: whether the last Gmail round trip worked, so the admin page can
// show when the session needs re-capturing. Not a domain event.
export async function POST(request: NextRequest) {
  const auth = requireProcessor(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

  const validation = Schema.safeParse(await request.json().catch(() => ({})));
  if (!validation.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  recordGmailResult(validation.data.ok, validation.data.error ?? null);
  return NextResponse.json({ ok: true });
}
