import { describe, it, expect } from 'vitest';
import { replayEvents, MAX_RENDER_ATTEMPTS, STALE_RENDER_MS, isRenderable } from '@/lib/domain/replay';
import { Event } from '@/types/events';

function ev(type: Event['event_type'], data: object, version: number, timestamp = 1000 + version): Event {
  return { id: version, aggregate_id: 'e1', event_type: type, event_data: JSON.stringify(data), timestamp, version };
}

const submitted = ev('EmailSubmitted', { apiKeyId: 'k', fileName: 'a.zip', htmlEntry: 'a.html', entryCount: 1, zipSize: 10, devices: ['iphone', 'android'] }, 1);

describe('replayEvents', () => {
  it('is not-submitted with no events', () => {
    expect(replayEvents([]).status).toBe('not-submitted');
  });

  it('starts both devices as submitted', () => {
    const state = replayEvents([submitted]);
    expect(state.status).toBe('submitted');
    expect(state.previews.iphone!.status).toBe('submitted');
    expect(state.previews.android!.status).toBe('submitted');
    expect(state.submittedAt).toBe(1001);
  });

  it('moves one device to processing without touching the other', () => {
    const state = replayEvents([submitted, ev('PreviewRenderStarted', { device: 'iphone', attemptNumber: 1 }, 2)]);
    expect(state.status).toBe('processing');
    expect(state.previews.iphone!.status).toBe('processing');
    expect(state.previews.android!.status).toBe('submitted');
  });

  it('is ready only when every device is ready', () => {
    const partial = replayEvents([
      submitted,
      ev('PreviewRenderStarted', { device: 'iphone', attemptNumber: 1 }, 2),
      ev('PreviewRendered', { device: 'iphone', width: 393, height: 900, contentType: 'image/png', byteSize: 5, engine: 'webkit', renderedAt: 5 }, 3)
    ]);
    expect(partial.status).toBe('processing');
    expect(partial.previews.iphone!.status).toBe('ready');

    const all = replayEvents([
      submitted,
      ev('PreviewRenderStarted', { device: 'iphone', attemptNumber: 1 }, 2),
      ev('PreviewRendered', { device: 'iphone', width: 393, height: 900, contentType: 'image/png', byteSize: 5, engine: 'webkit', renderedAt: 5 }, 3),
      ev('PreviewRenderStarted', { device: 'android', attemptNumber: 1 }, 4),
      ev('PreviewRendered', { device: 'android', width: 360, height: 900, contentType: 'image/png', byteSize: 5, engine: 'chromium', renderedAt: 6 }, 5)
    ]);
    expect(all.status).toBe('ready');
  });

  it('returns a failed attempt to submitted until attempts run out, then failed', () => {
    const events: Event[] = [submitted];
    let version = 1;
    for (let attempt = 1; attempt <= MAX_RENDER_ATTEMPTS; attempt++) {
      events.push(ev('PreviewRenderStarted', { device: 'android', attemptNumber: attempt }, ++version));
      events.push(ev('PreviewRenderFailed', { device: 'android', errorMessage: 'boom', attemptNumber: attempt }, ++version));
      const state = replayEvents(events);
      if (attempt < MAX_RENDER_ATTEMPTS) {
        expect(state.previews.android!.status).toBe('submitted');
        expect(state.status).toBe('submitted');
      } else {
        expect(state.previews.android!.status).toBe('failed');
        expect(state.status).toBe('failed');
      }
      expect(state.previews.android!.attempts).toBe(attempt);
      expect(state.previews.android!.errorMessage).toBe('boom');
    }
  });
});

describe('isRenderable', () => {
  it('offers submitted previews with attempts left', () => {
    expect(isRenderable({ status: 'submitted', attempts: 0 }, 0)).toBe(true);
    expect(isRenderable({ status: 'submitted', attempts: MAX_RENDER_ATTEMPTS }, 0)).toBe(false);
  });

  it('offers a processing preview again only once it is stale', () => {
    const now = 10_000_000;
    expect(isRenderable({ status: 'processing', attempts: 1, startedAt: now - 1000 }, now)).toBe(false);
    expect(isRenderable({ status: 'processing', attempts: 1, startedAt: now - STALE_RENDER_MS - 1 }, now)).toBe(true);
  });

  it('never offers ready or failed previews', () => {
    expect(isRenderable({ status: 'ready', attempts: 1 }, 0)).toBe(false);
    expect(isRenderable({ status: 'failed', attempts: 5 }, 0)).toBe(false);
  });
});

describe('replay of submissions without a devices list (pre-gmail events)', () => {
  it('falls back to iphone and android and ignores events for other devices', () => {
    const legacy = ev('EmailSubmitted', { apiKeyId: 'k', fileName: 'a.zip', htmlEntry: 'a.html', entryCount: 1, zipSize: 10 }, 1);
    const state = replayEvents([legacy, ev('PreviewRenderStarted', { device: 'gmail', attemptNumber: 1 }, 2)]);
    expect(state.devices).toEqual(['iphone', 'android']);
    expect(state.previews.gmail).toBeUndefined();
    expect(state.status).toBe('submitted');
  });
});
