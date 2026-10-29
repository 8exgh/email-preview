#!/usr/bin/env node
// Builds samples/sample-email.zip: one HTML email plus a generated hero image,
// for the http/ requests and the README walkthrough.
//   node nextjs-app/scripts/make-sample-email.js
const AdmZip = require('adm-zip');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

function crcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
}
const TABLE = crcTable();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, body) {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length, 0);
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), body]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(typed), 0);
  return Buffer.concat([len, typed, crc]);
}
// A horizontal gradient so the image is obviously an image in the preview
function gradientPng(width, height) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1); raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const t = x / (width - 1);
      raw[row + 1 + x * 3] = Math.round(37 + (236 - 37) * t);
      raw[row + 2 + x * 3] = Math.round(99 + (72 - 99) * t);
      raw[row + 3 + x * 3] = Math.round(235 + (153 - 235) * t);
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Spring launch</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;">
  <tr><td align="center" style="padding:16px;">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;">
      <tr><td>
        <img src="images/hero.png" alt="Spring launch" width="600" style="display:block;width:100%;height:auto;">
      </td></tr>
      <tr><td style="padding:28px 24px 8px;font-size:24px;font-weight:bold;color:#111827;">The spring collection is here</td></tr>
      <tr><td style="padding:0 24px 20px;font-size:16px;line-height:1.6;color:#374151;">
        Lighter layers, brighter colours, and the return of the field jacket you asked us about all winter.
        Members get early access until Sunday.
      </td></tr>
      <tr><td align="center" style="padding:4px 24px 28px;">
        <a href="https://example.com/spring" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 28px;border-radius:6px;font-size:16px;">Shop early access</a>
      </td></tr>
      <tr><td style="padding:0 24px 24px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td width="50%" valign="top" style="padding-right:8px;">
              <img src="images/swatch-a.png" alt="" width="100%" style="display:block;width:100%;height:auto;border-radius:6px;">
              <p style="margin:8px 0 0;font-size:14px;color:#111827;font-weight:bold;">Field jacket</p>
              <p style="margin:2px 0 0;font-size:14px;color:#6b7280;">$189</p>
            </td>
            <td width="50%" valign="top" style="padding-left:8px;">
              <img src="images/swatch-b.png" alt="" width="100%" style="display:block;width:100%;height:auto;border-radius:6px;">
              <p style="margin:8px 0 0;font-size:14px;color:#111827;font-weight:bold;">Linen overshirt</p>
              <p style="margin:2px 0 0;font-size:14px;color:#6b7280;">$120</p>
            </td>
          </tr>
        </table>
      </td></tr>
      <tr><td style="padding:16px 24px 24px;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.5;color:#9ca3af;">
        You are receiving this because you signed up at example.com.
        <a href="https://example.com/unsubscribe" style="color:#9ca3af;">Unsubscribe</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>
`;

const zip = new AdmZip();
zip.addFile('index.html', Buffer.from(html, 'utf8'));
zip.addFile('images/hero.png', gradientPng(600, 260));
zip.addFile('images/swatch-a.png', gradientPng(280, 180));
zip.addFile('images/swatch-b.png', gradientPng(280, 180));

const out = path.resolve(__dirname, '../../samples/sample-email.zip');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, zip.toBuffer());
console.log(`wrote ${out} (${fs.statSync(out).size} bytes)`);
