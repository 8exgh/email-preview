import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireClient } from '@/lib/auth/middleware';
import { handleSubmitEmail, DomainError } from '@/lib/domain/commands';
import { getEmailPreviewStatus } from '@/lib/domain/queries';
import { ZipValidationError, MAX_ZIP_BYTES } from '@/lib/zip/inspect';
import { publicBaseUrl } from '@/lib/utils/base-url';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/commands/submit-email');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FieldsSchema = z.object({
  emailId: z.string().uuid('emailId must be a UUID'),
  // "iphone,android,gmail" or repeated devices fields; default iphone + android
  devices: z.array(z.enum(['iphone', 'android', 'gmail', 'outlook'], { message: 'devices may contain iphone, android, gmail, outlook' })).min(1).optional()
});

function devicesFromForm(form: FormData): string[] | undefined {
  const raw = form.getAll('devices').flatMap(v => (typeof v === 'string' ? v.split(',') : []))
    .map(v => v.trim().toLowerCase()).filter(Boolean);
  return raw.length > 0 ? raw : undefined;
}

// API client: multipart/form-data with
//   emailId - a UUID the client minted; must be new to the system
//   zip     - the email's HTML file plus any images it references
//   devices - optional, e.g. "iphone,android,gmail,outlook" (default iphone,android)
// Replies with the same document the status query returns, so a client can
// store the download links' shape straight away.
export async function POST(request: NextRequest) {
  try {
    const auth = requireClient(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });
    if (auth.principal.kind !== 'client') return NextResponse.json({ error: 'API key required' }, { status: 401 });
    const apiKeyId = auth.principal.apiKeyId;

    const contentLength = parseInt(request.headers.get('content-length') || '0', 10);
    if (contentLength > MAX_ZIP_BYTES + 64 * 1024) {
      return NextResponse.json({ error: `The upload is larger than ${MAX_ZIP_BYTES / 1024 / 1024} MB` }, { status: 413 });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ error: 'Expected multipart/form-data with fields emailId and zip' }, { status: 400 });
    }

    const validation = FieldsSchema.safeParse({ emailId: form.get('emailId'), devices: devicesFromForm(form) });
    if (!validation.success) {
      return NextResponse.json({ error: validation.error.issues[0]?.message || 'Invalid input' }, { status: 400 });
    }
    const { emailId, devices } = validation.data;

    const upload = form.get('zip') ?? form.get('file');
    if (!(upload instanceof File)) {
      return NextResponse.json({ error: 'Attach the zip as the "zip" form field' }, { status: 400 });
    }
    const zip = Buffer.from(await upload.arrayBuffer());

    const submitted = handleSubmitEmail({
      emailId,
      apiKeyId,
      fileName: upload.name || 'email.zip',
      zip,
      devices
    });

    log.info(`Email ${emailId} submitted by key ${apiKeyId} for ${submitted.devices.join('+')} (${submitted.htmlEntry}, ${submitted.entryCount} files, ${zip.length} bytes)`);

    const status = getEmailPreviewStatus(emailId, publicBaseUrl(request));
    return NextResponse.json(status, { status: 201 });
  } catch (error: any) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof ZipValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    log.error('Submit email error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
