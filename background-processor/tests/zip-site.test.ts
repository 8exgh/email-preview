import { describe, it, expect } from 'vitest';
import { buildZipSite, EMAIL_ORIGIN, normalizeUrlPath, contentTypeFor } from '../src/render/zip-site.js';
import { makeZip, SAMPLE_HTML, TINY_PNG } from './fixtures.js';

describe('buildZipSite', () => {
  it('serves the html entry and relative assets from the fake origin', () => {
    const site = buildZipSite(makeZip({ 'email.html': SAMPLE_HTML, 'images/hero.png': TINY_PNG }), 'email.html');
    expect(site.pageUrl).toBe(`${EMAIL_ORIGIN}/email.html`);
    expect(site.lookup(`${EMAIL_ORIGIN}/email.html`)?.contentType).toContain('text/html');
    expect(site.lookup(`${EMAIL_ORIGIN}/images/hero.png`)?.body.equals(TINY_PNG)).toBe(true);
    expect(site.lookup(`${EMAIL_ORIGIN}/images/../images/hero.png`)?.body.equals(TINY_PNG)).toBe(true);
    expect(site.lookup(`${EMAIL_ORIGIN}/missing.png`)).toBeNull();
    expect(site.lookup('https://example.com/hero.png')).toBeNull();
  });

  it('handles an html entry inside a folder and encoded names', () => {
    const site = buildZipSite(makeZip({ 'campaign/my email.html': SAMPLE_HTML, 'campaign/img/a b.png': TINY_PNG }), 'campaign/my email.html');
    expect(site.pageUrl).toBe(`${EMAIL_ORIGIN}/campaign/my%20email.html`);
    expect(site.lookup(`${EMAIL_ORIGIN}/campaign/img/a%20b.png`)).not.toBeNull();
  });

  it('refuses an html entry that is not in the zip', () => {
    expect(() => buildZipSite(makeZip({ 'a.html': SAMPLE_HTML }), 'b.html')).toThrowError(/not in the zip/);
  });
});

describe('helpers', () => {
  it('normalizes url paths like a browser', () => {
    expect(normalizeUrlPath('/a/./b/../c.png')).toBe('a/c.png');
    expect(normalizeUrlPath('/../../x')).toBe('x');
  });

  it('maps extensions to content types', () => {
    expect(contentTypeFor('a.JPG')).toBe('image/jpeg');
    expect(contentTypeFor('a.unknown')).toBe('application/octet-stream');
  });
});
