import {
  Device,
  DEFAULT_DEVICES,
  isDevice,
  EmailState,
  EmailStatus,
  Event,
  PreviewRenderFailedData,
  PreviewRenderStartedData,
  PreviewRenderedData,
  PreviewState,
  EmailSubmittedData
} from '@/types/events';

export const MAX_RENDER_ATTEMPTS = 5;

// A render that has been "processing" longer than this is presumed lost
// (processor crashed mid-render) and is offered to the processor again.
export const STALE_RENDER_MS = 10 * 60 * 1000;

function emptyPreview(): PreviewState {
  return { status: 'submitted', attempts: 0 };
}

export function initialState(): EmailState {
  return { status: 'not-submitted', devices: [], previews: {} };
}

// Pure fold over the aggregate's events. Per-device status:
//   submitted  -> PreviewRenderStarted -> processing
//   processing -> PreviewRendered      -> ready
//   processing -> PreviewRenderFailed  -> submitted (retry) or failed (attempts exhausted)
export function replayEvents(events: Event[]): EmailState {
  let state = initialState();

  for (const event of events) {
    const data = JSON.parse(event.event_data);

    switch (event.event_type) {
      case 'EmailSubmitted': {
        const d = data as EmailSubmittedData;
        const devices = (d.devices && d.devices.length > 0 ? d.devices : [...DEFAULT_DEVICES]).filter(isDevice);
        const previews: Partial<Record<Device, PreviewState>> = {};
        for (const device of devices) previews[device] = emptyPreview();
        state = {
          ...state,
          status: 'submitted',
          apiKeyId: d.apiKeyId,
          fileName: d.fileName,
          htmlEntry: d.htmlEntry,
          entryCount: d.entryCount,
          zipSize: d.zipSize,
          submittedAt: event.timestamp,
          devices,
          previews
        };
        break;
      }

      case 'PreviewRenderStarted': {
        const d = data as PreviewRenderStartedData;
        state = withPreview(state, d.device, p => ({
          ...p,
          status: 'processing',
          attempts: Math.max(p.attempts, d.attemptNumber),
          startedAt: event.timestamp
        }));
        break;
      }

      case 'PreviewRendered': {
        const d = data as PreviewRenderedData;
        state = withPreview(state, d.device, p => ({
          ...p,
          status: 'ready',
          renderedAt: d.renderedAt,
          width: d.width,
          height: d.height,
          byteSize: d.byteSize,
          engine: d.engine,
          errorMessage: undefined
        }));
        break;
      }

      case 'PreviewRenderFailed': {
        const d = data as PreviewRenderFailedData;
        state = withPreview(state, d.device, p => {
          const attempts = Math.max(p.attempts, d.attemptNumber);
          return {
            ...p,
            attempts,
            status: attempts >= MAX_RENDER_ATTEMPTS ? 'failed' : 'submitted',
            errorMessage: d.errorMessage
          };
        });
        break;
      }
    }
  }

  if (state.status !== 'not-submitted') {
    state = { ...state, status: overallStatus(state) };
  }

  return state;
}

function withPreview(state: EmailState, device: Device, update: (p: PreviewState) => PreviewState): EmailState {
  // Events for a device that was not requested are ignored rather than
  // inventing a preview the client never asked for.
  const current = state.previews[device];
  if (!current) return state;
  return {
    ...state,
    previews: { ...state.previews, [device]: update(current) }
  };
}

// The email as a whole: ready when every device is ready, failed when any
// device has exhausted its attempts, processing once any work has started,
// submitted until then.
export function overallStatus(state: EmailState): EmailStatus {
  const statuses = state.devices.map(d => state.previews[d]!.status);
  if (statuses.some(s => s === 'failed')) return 'failed';
  if (statuses.every(s => s === 'ready')) return 'ready';
  if (statuses.some(s => s === 'processing' || s === 'ready')) return 'processing';
  return 'submitted';
}

// Whether the processor may (re)start a render for this device now.
export function isRenderable(preview: PreviewState, now: number): boolean {
  if (preview.attempts >= MAX_RENDER_ATTEMPTS) return false;
  if (preview.status === 'submitted') return true;
  if (preview.status === 'processing') {
    return now - (preview.startedAt || 0) > STALE_RENDER_MS;
  }
  return false;
}
