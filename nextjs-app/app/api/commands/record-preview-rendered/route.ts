import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireProcessor } from '@/lib/auth/middleware';
import { handleRecordPreviewRendered, DomainError } from '@/lib/domain/commands';
import { getLogger } from '@/lib/logger';

const log = getLogger('api/commands/record-preview-rendered');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

const FieldsSchema = z.object({
  emailId: z.string().uuid(),
  device: z.enum(['iphone', 'android', 'gmail', 'outlook']),
  width: z.coerce.number().int().positive(),
  height: z.coerce.number().int().positive(),
  engine: z.string().trim().min(1).max(40)
});

// Processor: multipart/form-data with the PNG as "image" plus the fields above
export async function POST(request: NextRequest) {
  try {
    const auth = requireProcessor(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ error: 'Expected multipart/form-data' }, { status: 400 });
    }

    const validation = FieldsSchema.safeParse({
      emailId: form.get('emailId'),
      device: form.get('device'),
      width: form.get('width'),
      height: form.get('height'),
      engine: form.get('engine')
    });
    if (!validation.success) {
      return NextResponse.json({ error: 'Invalid input', details: validation.error.issues }, { status: 400 });
    }

    const upload = form.get('image');
    if (!(upload instanceof File)) {
      return NextResponse.json({ error: 'Attach the PNG as the "image" form field' }, { status: 400 });
    }
    if (upload.size === 0 || upload.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: 'Image is empty or too large' }, { status: 400 });
    }
    const image = Buffer.from(await upload.arrayBuffer());

    handleRecordPreviewRendered({ ...validation.data, image });
    log.info(`Render ready: ${validation.data.emailId}/${validation.data.device} ${validation.data.width}x${validation.data.height} (${image.length} bytes, ${validation.data.engine})`);
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    log.error('Record preview rendered error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
