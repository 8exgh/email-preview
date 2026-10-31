import { Device } from '../render/devices.js';

function getApiUrl(): string {
  return (process.env.NEXTJS_API_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

function getApiKey(): string {
  return process.env.NEXTJS_API_KEY || process.env.BACKGROUND_PROCESSOR_API_KEY || '';
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { 'X-API-Key': getApiKey(), ...extra };
}

export interface RenderTask {
  emailId: string;
  device: Device;
  attemptNumber: number;
}

export interface EmailSource {
  emailId: string;
  fileName: string;
  htmlEntry: string;
  zip: Buffer;
}

async function errorText(response: Response): Promise<string> {
  try {
    const body = await response.json() as { error?: string };
    return body.error || response.statusText;
  } catch {
    return response.statusText;
  }
}

export async function getPreviewsToRender(devices: readonly Device[]): Promise<RenderTask[]> {
  const query = encodeURIComponent(devices.join(','));
  const response = await fetch(`${getApiUrl()}/api/queries/previews-to-render?devices=${query}`, { headers: headers() });
  if (!response.ok) throw new Error(`Failed to get previews to render: ${await errorText(response)}`);
  const data = await response.json() as { tasks: RenderTask[] };
  return data.tasks;
}

export async function getEmailSource(emailId: string): Promise<EmailSource> {
  const response = await fetch(
    `${getApiUrl()}/api/queries/email-source?emailId=${encodeURIComponent(emailId)}`,
    { headers: headers() }
  );
  if (!response.ok) throw new Error(`Failed to get email source: ${await errorText(response)}`);
  const zip = Buffer.from(await response.arrayBuffer());
  return {
    emailId,
    fileName: decodeURIComponent(response.headers.get('x-file-name') || 'email.zip'),
    htmlEntry: decodeURIComponent(response.headers.get('x-html-entry') || ''),
    zip
  };
}

export class ClaimRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClaimRejected';
  }
}

// 409 means someone else already claimed it (or it is finished): not an error
export async function beginPreviewRender(emailId: string, device: Device): Promise<number> {
  const response = await fetch(`${getApiUrl()}/api/commands/begin-preview-render`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ emailId, device })
  });
  if (response.status === 409) throw new ClaimRejected(await errorText(response));
  if (!response.ok) throw new Error(`Failed to begin preview render: ${await errorText(response)}`);
  const data = await response.json() as { attemptNumber: number };
  return data.attemptNumber;
}

export async function recordPreviewRendered(params: {
  emailId: string;
  device: Device;
  png: Buffer;
  width: number;
  height: number;
  engine: string;
}): Promise<void> {
  const form = new FormData();
  form.set('emailId', params.emailId);
  form.set('device', params.device);
  form.set('width', String(params.width));
  form.set('height', String(params.height));
  form.set('engine', params.engine);
  form.set('image', new Blob([new Uint8Array(params.png)], { type: 'image/png' }), `${params.emailId}-${params.device}.png`);

  const response = await fetch(`${getApiUrl()}/api/commands/record-preview-rendered`, {
    method: 'POST',
    headers: headers(),
    body: form
  });
  if (!response.ok) throw new Error(`Failed to record preview rendered: ${await errorText(response)}`);
}

export async function recordPreviewRenderFailed(emailId: string, device: Device, errorMessage: string): Promise<void> {
  const response = await fetch(`${getApiUrl()}/api/commands/record-preview-render-failed`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ emailId, device, errorMessage })
  });
  if (!response.ok) throw new Error(`Failed to record preview render failure: ${await errorText(response)}`);
}

export interface GmailAccountResponse {
  address: string;
  appPassword: string;
  session: unknown | null;
}

export class GmailNotConfigured extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GmailNotConfigured';
  }
}

export async function getGmailAccount(): Promise<GmailAccountResponse> {
  const response = await fetch(`${getApiUrl()}/api/queries/gmail-account`, { headers: headers() });
  if (response.status === 404) throw new GmailNotConfigured(await errorText(response));
  if (!response.ok) throw new Error(`Failed to get Gmail account: ${await errorText(response)}`);
  return await response.json() as GmailAccountResponse;
}

export async function recordGmailResult(ok: boolean, error: string | null): Promise<void> {
  const response = await fetch(`${getApiUrl()}/api/commands/record-gmail-result`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ ok, error })
  });
  if (!response.ok) throw new Error(`Failed to record Gmail result: ${await errorText(response)}`);
}
