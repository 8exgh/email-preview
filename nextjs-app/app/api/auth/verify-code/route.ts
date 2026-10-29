import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isAdminEmail } from '@/lib/auth/admins';
import { verifyLoginCode } from '@/lib/auth/login-codes';
import { signAdminToken } from '@/lib/auth/jwt';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/auth/verify-code');

const Schema = z.object({
  email: z.string().trim().toLowerCase().email(),
  code: z.string().trim().regex(/^\d{6}$/, 'The code is 6 digits')
});

// Step 2 of the admin sign in: exchange the emailed code for a JWT.
export async function POST(request: NextRequest) {
  try {
    const validation = Schema.safeParse(await request.json().catch(() => ({})));
    if (!validation.success) {
      return NextResponse.json({ error: 'Email and 6-digit code are required' }, { status: 400 });
    }
    const { email, code } = validation.data;

    if (!isAdminEmail(email)) {
      return NextResponse.json({ error: 'Invalid code' }, { status: 401 });
    }

    const result = verifyLoginCode(email, code);
    if (result !== 'ok') {
      log.warn(`Sign-in code rejected for ${email}: ${result}`);
      const message = result === 'expired'
        ? 'That code has expired; request a new one'
        : result === 'too-many-attempts'
          ? 'Too many attempts; request a new code'
          : 'Invalid code';
      return NextResponse.json({ error: message }, { status: 401 });
    }

    const token = signAdminToken(email);
    log.info(`Admin signed in: ${email}`);
    return NextResponse.json({ token, email });
  } catch (error: any) {
    log.error('Verify code error:', error);
    return NextResponse.json({ error: 'Could not verify the code' }, { status: 500 });
  }
}
