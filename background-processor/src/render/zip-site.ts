import AdmZip from 'adm-zip';

// Turns the submitted zip into an in-memory "site" that the browser can load:
// the HTML entry becomes the page, every other entry (images) is served from
// the same fake origin by path, so relative <img src> references resolve.
// Nothing touches the disk.

export const EMAIL_ORIGIN = 'https://email.preview.invalid';

export interface ZipSite {
  htmlEntry: string;
  pageUrl: string;
  files: Map<string, { body: Buffer; contentType: string }>;
  lookup(url: string): { body: Buffer; contentType: string } | null;
}

const CONTENT_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  txt: 'text/plain; charset=utf-8'
};

export function contentTypeFor(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return CONTENT_TYPES[ext] || 'application/octet-stream';
}

export function normalizeEntryName(name: string): string {
  return name.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
}

// Resolves "a/b/../c" style paths the way a browser does, so a lookup for the
// URL the browser actually requests matches the zip entry.
export function normalizeUrlPath(pathname: string): string {
  const segments: string[] = [];
  for (const segment of pathname.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  return segments.join('/');
}

export function buildZipSite(zip: Buffer, htmlEntry: string): ZipSite {
  const archive = new AdmZip(zip);
  const files = new Map<string, { body: Buffer; contentType: string }>();
  for (const entry of archive.getEntries()) {
    if (entry.isDirectory) continue;
    const name = normalizeEntryName(entry.entryName);
    if (name.split('/').some(s => s === '..')) continue; // never honour traversal
    files.set(name, { body: entry.getData(), contentType: contentTypeFor(name) });
  }

  const normalizedHtml = normalizeEntryName(htmlEntry);
  if (!files.has(normalizedHtml)) {
    throw new Error(`HTML entry ${htmlEntry} is not in the zip`);
  }

  const encodedPath = normalizedHtml.split('/').map(encodeURIComponent).join('/');
  const pageUrl = `${EMAIL_ORIGIN}/${encodedPath}`;

  return {
    htmlEntry: normalizedHtml,
    pageUrl,
    files,
    lookup(url: string) {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        return null;
      }
      if (parsed.origin !== EMAIL_ORIGIN) return null;
      let path: string;
      try {
        path = decodeURIComponent(parsed.pathname);
      } catch {
        path = parsed.pathname;
      }
      const key = normalizeUrlPath(path);
      return files.get(key) || null;
    }
  };
}
