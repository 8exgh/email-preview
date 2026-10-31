import AdmZip from 'adm-zip';
import { solidPng } from './png.js';

export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);

// A solid red PNG so a rendered screenshot can be checked for the colour
export const RED_PNG = solidPng(8, 8, [220, 20, 20]);

export const SAMPLE_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Sample</title></head>
<body style="margin:0;font-family:Arial,sans-serif;background:#ffffff">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:24px;background:#0f172a;color:#ffffff">
      <img src="images/hero.png" width="200" height="200" alt="" style="display:block;width:200px;height:200px">
      <h1 style="margin:16px 0 0;font-size:22px">Hello from Email Preview</h1>
    </td></tr>
    <tr><td style="padding:24px;font-size:16px;line-height:1.5;color:#111111">
      This is a sample email with an image referenced relative to the HTML file.
    </td></tr>
    <tr><td style="padding:0 24px 24px;font-size:14px;color:#666666">
      <img src="./images/../images/hero.png" width="40" height="40" alt="">
      Footer text long enough to wrap on a narrow phone screen and push the page height past the viewport when repeated.
      ${'More lines of footer text to make the email taller than one screen. '.repeat(40)}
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
  return makeZip({ 'email.html': SAMPLE_HTML, 'images/hero.png': RED_PNG });
}
