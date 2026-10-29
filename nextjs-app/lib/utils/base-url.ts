import { NextRequest } from 'next/server';

// Download links in query responses are absolute. APP_BASE_URL wins (set in
// production to the public hostname); otherwise the request's own origin,
// honouring the proxy headers Cloudflare sets.
export function publicBaseUrl(request: NextRequest): string {
  const configured = process.env.APP_BASE_URL;
  if (configured) return configured.replace(/\/+$/, '');
  const proto = request.headers.get('x-forwarded-proto') || new URL(request.url).protocol.replace(':', '');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || new URL(request.url).host;
  return `${proto}://${host}`;
}
