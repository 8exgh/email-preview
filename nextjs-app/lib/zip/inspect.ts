import AdmZip from 'adm-zip';

// Validates a submitted zip before it is accepted into the event store.
// The zip must hold exactly one HTML email (plus any images it references by
// relative path). Nothing is extracted to disk here or in the processor.

export const MAX_ZIP_BYTES = 25 * 1024 * 1024;        // the upload itself
export const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024; // zip-bomb guard
export const MAX_ENTRIES = 500;

export class ZipValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipValidationError';
  }
}

export interface ZipInspection {
  htmlEntry: string;
  entries: string[];          // file entries, normalized (forward slashes, no leading ./)
  uncompressedBytes: number;
}

const HTML_PATTERN = /\.html?$/i;
const JUNK_PATTERN = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|\._)/;

export function normalizeEntryName(name: string): string {
  return name.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
}

export function isUnsafeEntryName(name: string): boolean {
  if (name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return true;
  return name.split('/').some(segment => segment === '..');
}

// Picks the email's HTML file: the only HTML entry, else the shallowest
// index.html, else an error asking the client to be explicit.
export function chooseHtmlEntry(entries: string[]): string {
  const html = entries.filter(e => HTML_PATTERN.test(e));
  if (html.length === 0) {
    throw new ZipValidationError('The zip does not contain an .html file');
  }
  if (html.length === 1) return html[0];
  const indexes = html
    .filter(e => /(^|\/)index\.html?$/i.test(e))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  if (indexes.length > 0) return indexes[0];
  throw new ZipValidationError(`The zip contains ${html.length} .html files; include exactly one, or name the email index.html`);
}

export function inspectEmailZip(zip: Buffer): ZipInspection {
  if (zip.length === 0) throw new ZipValidationError('The uploaded file is empty');
  if (zip.length > MAX_ZIP_BYTES) {
    throw new ZipValidationError(`The zip is larger than ${MAX_ZIP_BYTES / 1024 / 1024} MB`);
  }

  let archive: AdmZip;
  try {
    archive = new AdmZip(zip);
  } catch {
    throw new ZipValidationError('The uploaded file is not a valid zip archive');
  }

  const entries: string[] = [];
  let uncompressedBytes = 0;
  for (const entry of archive.getEntries()) {
    if (entry.isDirectory) continue;
    const name = normalizeEntryName(entry.entryName);
    if (JUNK_PATTERN.test(name)) continue; // macOS resource forks and friends
    if (isUnsafeEntryName(name)) {
      throw new ZipValidationError(`Unsafe path in zip: ${entry.entryName}`);
    }
    uncompressedBytes += entry.header.size;
    if (uncompressedBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new ZipValidationError('The zip expands to more than 100 MB');
    }
    entries.push(name);
    if (entries.length > MAX_ENTRIES) {
      throw new ZipValidationError(`The zip has more than ${MAX_ENTRIES} files`);
    }
  }

  if (entries.length === 0) throw new ZipValidationError('The zip contains no files');

  return { htmlEntry: chooseHtmlEntry(entries), entries, uncompressedBytes };
}
