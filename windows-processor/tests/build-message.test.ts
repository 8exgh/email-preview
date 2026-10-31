import { describe, it, expect } from 'vitest';
import { buildOutlookMessage, newPreviewToken, subjectFor } from '../src/outlook/build-message.js';
import { buildZipSite } from '../src/outlook/zip-site.js';
import { makeZip, TINY_PNG } from './fixtures.js';

const HTML = `<html><body style="background:url('bg/tile.png')">
<img src="images/hero.png"><img src='./images/hero.png?v=2'>
<table background="images/../images/hero.png"><tr><td><img src="https://cdn.example.com/x.png"><img src="data:image/png;base64,AAAA"><img src="images/missing.png"></td></tr></table>
</body></html>`;

describe('buildOutlookMessage', () => {
  it('inlines relative images as cid attachments and leaves absolute and data urls alone', () => {
    const site = buildZipSite(makeZip({ 'index.html': HTML, 'images/hero.png': TINY_PNG, 'bg/tile.png': TINY_PNG }), 'index.html');
    const message = buildOutlookMessage(site);
    expect(message.inlined.sort()).toEqual(['bg/tile.png', 'images/hero.png']);
    expect(message.attachments).toHaveLength(2);
    const heroCid = message.attachments.find(a => a.filename === 'hero.png')!.cid;
    expect(message.html).toContain(`src="cid:${heroCid}"`);
    expect(message.html).toContain(`src='cid:${heroCid}'`);
    expect(message.html).toContain(`background="cid:${heroCid}"`);
    expect(message.html).toContain(`url('cid:${message.attachments.find(a => a.filename === 'tile.png')!.cid}')`);
    expect(message.html).toContain('https://cdn.example.com/x.png');
    expect(message.html).toContain('data:image/png;base64,AAAA');
    expect(message.missing).toEqual(['images/missing.png']);
    expect(message.attachments[0].contentType).toBe('image/png');
  });

  it('resolves references relative to an html file inside a folder', () => {
    const site = buildZipSite(makeZip({ 'campaign/mail.html': '<img src="img/a.png"><img src="../shared/b.png">', 'campaign/img/a.png': TINY_PNG, 'shared/b.png': TINY_PNG }), 'campaign/mail.html');
    const message = buildOutlookMessage(site);
    expect(message.inlined.sort()).toEqual(['campaign/img/a.png', 'shared/b.png']);
    expect(message.missing).toEqual([]);
  });
});

describe('token and subject', () => {
  it('makes a single-word token Gmail search can match', () => {
    const token = newPreviewToken();
    expect(token).toMatch(/^epo[0-9a-f]{24}$/);
    expect(newPreviewToken()).not.toBe(token);
    expect(subjectFor(token, 'spring-launch.zip')).toBe(`[${token}] spring-launch`);
  });
});
