import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/middleware';
import { listEmails } from '@/lib/domain/queries';
import { listApiKeys } from '@/lib/db/system';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/admin/emails');

// Admin: every submission across all API keys, with the key's description
export async function GET(request: NextRequest) {
  try {
    const auth = requireAdmin(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    const descriptions = new Map(listApiKeys().map(k => [k.id, `${k.key_prefix}… ${k.description}`]));
    const emails = listEmails().map(e => ({ ...e, apiKey: descriptions.get(e.apiKeyId) || e.apiKeyId }));
    return NextResponse.json({ emails });
  } catch (error: any) {
    log.error('List emails error:', error);
    return NextResponse.json({ error: 'Could not list emails' }, { status: 500 });
  }
}
