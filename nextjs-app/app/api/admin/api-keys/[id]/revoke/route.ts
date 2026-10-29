import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/middleware';
import { getApiKeyById, revokeApiKey } from '@/lib/db/system';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/admin/api-keys/revoke');

// Admin: revoke a key. Revoked keys stay listed (with their description) so
// the history of what was issued is preserved; they just stop authenticating.
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAdmin(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

  const { id } = await context.params;
  const existing = getApiKeyById(id);
  if (!existing) return NextResponse.json({ error: 'API key not found' }, { status: 404 });
  if (existing.revoked_at) return NextResponse.json({ error: 'API key already revoked' }, { status: 409 });

  revokeApiKey(id, Date.now());
  log.info(`API key ${existing.key_prefix}… revoked ("${existing.description}")`);
  return NextResponse.json({ ok: true });
}
