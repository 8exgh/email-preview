import { NextResponse } from 'next/server';

// Used by the Docker HEALTHCHECK and the deploy script, which asserts that
// the running container reports the commit it just deployed.
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'email-preview',
    commit: process.env.GIT_COMMIT || 'dev',
    buildTime: process.env.BUILD_TIME || 'unknown'
  });
}
