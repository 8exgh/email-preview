import { describe, it, expect } from 'vitest';
import {
  handleSubmitEmail,
  handleBeginPreviewRender,
  handleRecordPreviewRendered,
  handleRecordPreviewRenderFailed,
  DomainError
} from '@/lib/domain/commands';
import {
  getEmailPreviewStatus,
  getPreviewsToRender,
  getEmailSource,
  getPreviewAsset,
  listEmails
} from '@/lib/domain/queries';
import { MAX_RENDER_ATTEMPTS, STALE_RENDER_MS } from '@/lib/domain/replay';
import { ZipValidationError } from '@/lib/zip/inspect';
import { sampleEmailZip, makeZip, EMAIL_ID, API_KEY_ID, TINY_PNG } from './fixtures';

const BASE = 'https://email-preview.test';

function submit(emailId = EMAIL_ID, apiKeyId = API_KEY_ID) {
  return handleSubmitEmail({ emailId, apiKeyId, fileName: 'campaign.zip', zip: sampleEmailZip() });
}

describe('submit email', () => {
  it('records the submission with the html entry and keeps the zip', () => {
    const data = submit();
    expect(data.htmlEntry).toBe('email.html');
    expect(data.entryCount).toBe(2);

    const status = getEmailPreviewStatus(EMAIL_ID, BASE)!;
    expect(status.status).toBe('submitted');
    expect(status.previews.iphone!).toMatchObject({ status: 'submitted', downloadUrl: null, label: 'iPhone 15 Pro' });
    expect(status.previews.android!).toMatchObject({ status: 'submitted', downloadUrl: null, label: 'Samsung Galaxy S24' });

    const source = getEmailSource(EMAIL_ID)!;
    expect(source.htmlEntry).toBe('email.html');
    expect(source.zip.equals(sampleEmailZip())).toBe(true);
  });

  it('rejects a second submission under the same id', () => {
    submit();
    expect(() => submit()).toThrowError(DomainError);
    try {
      submit();
    } catch (e: any) {
      expect(e.status).toBe(409);
    }
  });

  it('rejects a zip without html', () => {
    expect(() => handleSubmitEmail({ emailId: EMAIL_ID, apiKeyId: API_KEY_ID, fileName: 'x.zip', zip: makeZip({ 'a.png': TINY_PNG }) }))
      .toThrowError(ZipValidationError);
    expect(getEmailPreviewStatus(EMAIL_ID, BASE)).toBeNull();
  });
});

describe('render lifecycle', () => {
  it('walks each device submitted -> processing -> ready with a download link', () => {
    submit();
    expect(getPreviewsToRender().map(t => `${t.device}:${t.attemptNumber}`).sort()).toEqual(['android:1', 'iphone:1']);

    handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'iphone' });
    let status = getEmailPreviewStatus(EMAIL_ID, BASE)!;
    expect(status.status).toBe('processing');
    expect(status.previews.iphone!.status).toBe('processing');
    expect(status.previews.android!.status).toBe('submitted');
    expect(getPreviewsToRender().map(t => t.device)).toEqual(['android']);

    handleRecordPreviewRendered({ emailId: EMAIL_ID, device: 'iphone', image: TINY_PNG, width: 393, height: 1200, engine: 'webkit' });
    status = getEmailPreviewStatus(EMAIL_ID, BASE)!;
    expect(status.previews.iphone!).toMatchObject({
      status: 'ready',
      width: 393,
      height: 1200,
      engine: 'webkit',
      downloadUrl: `${BASE}/api/previews/${EMAIL_ID}/iphone`
    });
    expect(status.status).toBe('processing');

    handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'android' });
    handleRecordPreviewRendered({ emailId: EMAIL_ID, device: 'android', image: TINY_PNG, width: 360, height: 1100, engine: 'chromium' });
    status = getEmailPreviewStatus(EMAIL_ID, BASE)!;
    expect(status.status).toBe('ready');
    expect(status.previews.android!.downloadUrl).toBe(`${BASE}/api/previews/${EMAIL_ID}/android`);
    expect(getPreviewsToRender()).toEqual([]);

    const asset = getPreviewAsset(EMAIL_ID, 'android')!;
    expect(asset.image.equals(TINY_PNG)).toBe(true);
    expect(asset.fileName).toBe(`${EMAIL_ID}-android.png`);
  });

  it('refuses to start a preview that is already processing or ready', () => {
    submit();
    handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'iphone' });
    expect(() => handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'iphone' })).toThrowError(/processing/);
    handleRecordPreviewRendered({ emailId: EMAIL_ID, device: 'iphone', image: TINY_PNG, width: 393, height: 100, engine: 'webkit' });
    expect(() => handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'iphone' })).toThrowError(/ready/);
    expect(() => handleRecordPreviewRendered({ emailId: EMAIL_ID, device: 'iphone', image: TINY_PNG, width: 393, height: 100, engine: 'webkit' }))
      .toThrowError(/not processing/);
  });

  it('retries a failed render until the attempts are exhausted', () => {
    submit();
    for (let attempt = 1; attempt <= MAX_RENDER_ATTEMPTS; attempt++) {
      const started = handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'android' });
      expect(started.attemptNumber).toBe(attempt);
      handleRecordPreviewRenderFailed({ emailId: EMAIL_ID, device: 'android', errorMessage: `attempt ${attempt} failed` });
    }
    const status = getEmailPreviewStatus(EMAIL_ID, BASE)!;
    expect(status.previews.android!.status).toBe('failed');
    expect(status.previews.android!.errorMessage).toBe(`attempt ${MAX_RENDER_ATTEMPTS} failed`);
    expect(status.status).toBe('failed');
    expect(getPreviewsToRender().map(t => t.device)).toEqual(['iphone']);
    expect(() => handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'android' })).toThrowError(DomainError);
  });

  it('re-offers a render whose processor went silent', () => {
    submit();
    const t0 = Date.now();
    handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'iphone' }, t0);
    expect(getPreviewsToRender(t0 + 1000).map(t => t.device)).toEqual(['android']);
    const later = t0 + STALE_RENDER_MS + 1;
    expect(getPreviewsToRender(later).map(t => `${t.device}:${t.attemptNumber}`).sort()).toEqual(['android:1', 'iphone:2']);
    const restarted = handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'iphone' }, later);
    expect(restarted.attemptNumber).toBe(2);
  });
});

describe('listing', () => {
  it('scopes the list to the submitting key', () => {
    submit('22222222-2222-4222-8222-222222222222', 'key-a');
    submit('33333333-3333-4333-8333-333333333333', 'key-b');
    expect(listEmails('key-a').map(e => e.emailId)).toEqual(['22222222-2222-4222-8222-222222222222']);
    expect(listEmails().length).toBe(2);
  });
});

describe('requested devices', () => {
  it('defaults to iphone and android', () => {
    submit();
    const status = getEmailPreviewStatus(EMAIL_ID, BASE)!;
    expect(status.devices).toEqual(['iphone', 'android']);
    expect(status.previews.gmail).toBeUndefined();
    expect(getPreviewsToRender().map(t => t.device).sort()).toEqual(['android', 'iphone']);
  });

  it('includes gmail only when asked, and tracks it like the others', () => {
    handleSubmitEmail({ emailId: EMAIL_ID, apiKeyId: API_KEY_ID, fileName: 'c.zip', zip: sampleEmailZip(), devices: ['gmail', 'iphone', 'gmail'] });
    let status = getEmailPreviewStatus(EMAIL_ID, BASE)!;
    expect(status.devices).toEqual(['gmail', 'iphone']);
    expect(status.previews.android).toBeUndefined();
    expect(status.previews.gmail).toMatchObject({ status: 'submitted', label: 'Gmail (web)', engine: 'gmail-web' });

    handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'gmail' });
    handleRecordPreviewRendered({ emailId: EMAIL_ID, device: 'gmail', image: TINY_PNG, width: 1280, height: 1600, engine: 'gmail-web' });
    status = getEmailPreviewStatus(EMAIL_ID, BASE)!;
    expect(status.previews.gmail).toMatchObject({ status: 'ready', engine: 'gmail-web', downloadUrl: `${BASE}/api/previews/${EMAIL_ID}/gmail` });
    expect(status.status).toBe('processing'); // iphone still pending

    // A device that was not requested cannot be started or downloaded
    expect(() => handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'android' })).toThrowError(/not requested/);
    expect(getPreviewAsset(EMAIL_ID, 'android')).toBeNull();
  });
});

describe('outlook device and per-worker todo lists', () => {
  it('lets each worker ask only for the devices it renders', () => {
    handleSubmitEmail({ emailId: EMAIL_ID, apiKeyId: API_KEY_ID, fileName: 'c.zip', zip: sampleEmailZip(), devices: ['iphone', 'outlook', 'gmail'] });
    const all = getPreviewsToRender();
    expect(all.map(t => t.device).sort()).toEqual(['gmail', 'iphone', 'outlook']);
    expect(getPreviewsToRender(Date.now(), ['outlook']).map(t => t.device)).toEqual(['outlook']);
    expect(getPreviewsToRender(Date.now(), ['iphone', 'android', 'gmail']).map(t => t.device).sort()).toEqual(['gmail', 'iphone']);

    handleBeginPreviewRender({ emailId: EMAIL_ID, device: 'outlook' });
    handleRecordPreviewRendered({ emailId: EMAIL_ID, device: 'outlook', image: TINY_PNG, width: 1366, height: 900, engine: 'outlook-desktop' });
    const status = getEmailPreviewStatus(EMAIL_ID, BASE)!;
    expect(status.previews.outlook).toMatchObject({ status: 'ready', label: 'Outlook (classic, Windows)', engine: 'outlook-desktop', downloadUrl: `${BASE}/api/previews/${EMAIL_ID}/outlook` });
  });
});
