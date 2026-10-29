import { describe, it, expect } from 'vitest';
import { inspectEmailZip, chooseHtmlEntry, isUnsafeEntryName, ZipValidationError } from '@/lib/zip/inspect';
import { makeZip, SAMPLE_HTML, TINY_PNG } from './fixtures';

describe('inspectEmailZip', () => {
  it('accepts an html file with images and finds the entry', () => {
    const result = inspectEmailZip(makeZip({ 'newsletter.html': SAMPLE_HTML, 'img/a.png': TINY_PNG, 'img/b.png': TINY_PNG }));
    expect(result.htmlEntry).toBe('newsletter.html');
    expect(result.entries.sort()).toEqual(['img/a.png', 'img/b.png', 'newsletter.html']);
  });

  it('ignores macOS junk entries', () => {
    const result = inspectEmailZip(makeZip({ 'email.html': SAMPLE_HTML, '__MACOSX/._email.html': 'x', '.DS_Store': 'x' }));
    expect(result.entries).toEqual(['email.html']);
  });

  it('prefers the shallowest index.html when there are several html files', () => {
    expect(chooseHtmlEntry(['parts/header.html', 'index.html', 'parts/index.html'])).toBe('index.html');
  });

  it('rejects ambiguous html files', () => {
    expect(() => chooseHtmlEntry(['a.html', 'b.html'])).toThrowError(ZipValidationError);
  });

  // adm-zip strips traversal when it writes archives, so the check is exercised
  // directly; it guards against archives produced by other tools.
  it('treats traversal and absolute paths as unsafe', () => {
    expect(isUnsafeEntryName('../evil.png')).toBe(true);
    expect(isUnsafeEntryName('images/../../evil.png')).toBe(true);
    expect(isUnsafeEntryName('/etc/passwd')).toBe(true);
    expect(isUnsafeEntryName('C:/windows/evil.png')).toBe(true);
    expect(isUnsafeEntryName('images/logo.png')).toBe(false);
  });

  it('rejects things that are not zips', () => {
    expect(() => inspectEmailZip(Buffer.from('not a zip'))).toThrowError(/not a valid zip/);
    expect(() => inspectEmailZip(Buffer.alloc(0))).toThrowError(/empty/);
  });
});
