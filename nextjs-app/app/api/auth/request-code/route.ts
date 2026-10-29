import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isAdminEmail } from '@/lib/auth/admins';
import { issueLoginCode, CODE_TTL_MINUTES } from '@/lib/auth/login-codes';
import { sendLoginCode } from '@/lib/email/mailer';
import { isRateLimited } from '@/lib/utils/rate-limit';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/auth/request-code');

const Schema = z.object({ email: z.string().trim().toLowerCase().email() });

// Step 1 of the admin sign in. The response is the same whether or not the
// address is an admin, so the endpoint does not reveal the allow-list.
export async function POST(request: NextRequest) {
  try {
    const validation = Schema.safeParse(await request.json().catch(() => ({})));
    if (!validation.success) {
      return NextResponse.json({ error: 'A valid email address is required' }, { status: 400 });
    }
    const { email } = validation.data;

    const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown';
    if (isRateLimited(`request-code:${ip}`, 5_000)) {
      return NextResponse.json({ error: 'Too many requests; try again shortly' }, { status: 429 });
    }

    if (!isAdminEmail(email)) {
      log.warn(`Sign-in code requested for a non-admin address (${email})`);
      return NextResponse.json({ ok: true, message: 'If that address is an admin, a code is on its way' });
    }

    const result = issueLoginCode(email);
    if (!result.issued) {
      return NextResponse.json(
        { error: `A code was sent recently; try again in ${Math.ceil(result.retryAfterMs / 1000)}s` },
        { status: 429 }
      );
    }

    await sendLoginCode(email, result.code, CODE_TTL_MINUTES);
    log.info(`Sign-in code issued for ${email}`);
    return NextResponse.json({ ok: true, message: 'If that address is an admin, a code is on its way' });
  } catch (error: any) {
    log.error('Request code error:', error);
    return NextResponse.json({ error: 'Could not send the sign-in code' }, { status: 500 });
  }
}
