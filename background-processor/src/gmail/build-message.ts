import crypto from 'crypto';
import type { ZipSite } from '../render/zip-site.js';

// Turns the zipped email into something Gmail will show as the client would:
// relative image references become inline (cid:) attachments, and a unique
// token goes into the subject so the browser side can find exactly this
// message with a Gmail search.

export const TOKEN_PREFIX = 'epv';

export function newPreviewToken(): string {
  // Letters+digits only: Gmail search treats it as one word
  return TOKEN_PREFIX + crypto.randomBytes(12).toString('hex');
}

export function subjectFor(token: string, fileName: string): string {
  const base = fileName.replace(/\.zip$/i, '').slice(0, 60) || 'email';
  return `[${token}] ${base}`;
}

export interface BuiltMessage {
  html: string;
  attachments: Array<{ filename: string; content: Buffer; cid: string; contentType: string }>;
  inlined: string[];   // zip paths that were inlined
  missing: string[];   // relative references with no matching zip entry
}

const ATTR_PATTERN = /(\b(?:src|background)\s*=\s*)(["']?)([^"'\s>]+)\2/gi;
const CSS_URL_PATTERN = /url\(\s*(["']?)([^"')]+)\1\s*\)/gi;

function isRelative(ref: string): boolean {
  return !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|data:)/i.test(ref.trim());
}

function resolveAgainst(htmlEntry: string, ref: string): string {
  const dir = htmlEntry.includes('/') ? htmlEntry.slice(0, htmlEntry.lastIndexOf('/') + 1) : '';
  const raw = decodeURIComponent(ref.split(/[?#]/)[0]).replace(/\\/g, '/');
  const combined = raw.startsWith('/') ? raw.slice(1) : dir + raw;
  const out: string[] = [];
  for (const seg of combined.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { out.pop(); continue; }
    out.push(seg);
  }
  return out.join('/');
}

export function buildGmailMessage(site: ZipSite): BuiltMessage {
  const htmlFile = site.files.get(site.htmlEntry);
  if (!htmlFile) throw new Error(`HTML entry ${site.htmlEntry} missing from zip`);
  let html = htmlFile.body.toString('utf8');

  const cids = new Map<string, string>();
  const missing = new Set<string>();

  const toCid = (ref: string): string | null => {
    if (!isRelative(ref)) return null;
    const path = resolveAgainst(site.htmlEntry, ref);
    const file = site.files.get(path);
    if (!file) { missing.add(ref); return null; }
    if (!cids.has(path)) {
      cids.set(path, `${crypto.createHash('sha1').update(path).digest('hex').slice(0, 16)}@email-preview`);
    }
    return `cid:${cids.get(path)}`;
  };

  html = html.replace(ATTR_PATTERN, (whole, prefix: string, quote: string, ref: string) => {
    const cid = toCid(ref);
    return cid ? `${prefix}${quote || '"'}${cid}${quote || '"'}` : whole;
  });
  html = html.replace(CSS_URL_PATTERN, (whole, quote: string, ref: string) => {
    const cid = toCid(ref);
    return cid ? `url(${quote}${cid}${quote})` : whole;
  });

  const attachments = Array.from(cids.entries()).map(([path, cid]) => {
    const file = site.files.get(path)!;
    return { filename: path.split('/').pop() || path, content: file.body, cid, contentType: file.contentType };
  });

  return { html, attachments, inlined: Array.from(cids.keys()), missing: Array.from(missing) };
}
