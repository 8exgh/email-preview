import AdmZip from 'adm-zip';

// A 1x1 PNG, enough for an <img> that resolves inside the zip
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);

export const SAMPLE_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:24px;background:#0f172a;color:#fff">
      <img src="images/logo.png" width="1" height="1" alt="">
      <h1 style="margin:0;font-size:22px">Hello from Email Preview</h1>
    </td></tr>
    <tr><td style="padding:24px;font-size:16px;line-height:1.5">
      This is a sample email with an image referenced relative to the HTML file.
    </td></tr>
  </table>
</body></html>`;

export function makeZip(files: Record<string, Buffer | string>): Buffer {
  const zip = new AdmZip();
  for (const [name, body] of Object.entries(files)) {
    zip.addFile(name, Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8'));
  }
  return zip.toBuffer();
}

export function sampleEmailZip(): Buffer {
  return makeZip({ 'email.html': SAMPLE_HTML, 'images/logo.png': TINY_PNG });
}

export const EMAIL_ID = '11111111-1111-4111-8111-111111111111';
export const API_KEY_ID = 'key-1';
