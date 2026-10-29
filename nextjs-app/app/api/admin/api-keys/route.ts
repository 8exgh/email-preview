import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth/middleware';
import { createApiKey } from '@/lib/auth/api-keys';
import { listApiKeys } from '@/lib/db/system';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/admin/api-keys');

// Admin: list keys (never the secret, only the prefix)
export async function GET(request: NextRequest) {
  const auth = requireAdmin(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

  const keys = listApiKeys().map(k => ({
    id: k.id,
    prefix: k.key_prefix,
    description: k.description,
    createdBy: k.created_by,
    createdAt: k.created_at,
    lastUsedAt: k.last_used_at,
    revokedAt: k.revoked_at
  }));
  return NextResponse.json({ keys });
}

const CreateSchema = z.object({
  description: z.string().trim().min(1, 'Say what the key is for').max(200)
});

// Admin: create a key. The plaintext is returned exactly once.
export async function POST(request: NextRequest) {
  try {
    const auth = requireAdmin(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const validation = CreateSchema.safeParse(await request.json().catch(() => ({})));
    if (!validation.success) {
      return NextResponse.json({ error: validation.error.issues[0]?.message || 'Invalid input' }, { status: 400 });
    }

    const email = auth.principal.kind === 'admin' ? auth.principal.email : 'admin';
    const created = createApiKey(validation.data.description, email);
    log.info(`API key ${created.prefix}… created by ${email}: "${created.description}"`);

    return NextResponse.json({
      id: created.id,
      key: created.plaintext,
      prefix: created.prefix,
      description: created.description,
      createdAt: created.createdAt
    }, { status: 201 });
  } catch (error: any) {
    log.error('Create API key error:', error);
    return NextResponse.json({ error: 'Could not create the API key' }, { status: 500 });
  }
}
