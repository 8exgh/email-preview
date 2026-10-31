import { getDevicePayloadBlob, getPayloadBlob, loadAllEvents, loadEvents } from '@/lib/db/event-store';
import { replayEvents, isRenderable } from './replay';
import { DEVICE_INFO } from './devices';
import { Device, EmailState, Event } from '@/types/events';
import { EmailPreviewStatus, EmailSource, ListedEmail, PreviewLink, RenderTask } from '@/types/queries';

function groupEventsByAggregate(events: Event[]): Map<string, Event[]> {
  const byAggregate = new Map<string, Event[]>();
  for (const event of events) {
    let list = byAggregate.get(event.aggregate_id);
    if (!list) {
      list = [];
      byAggregate.set(event.aggregate_id, list);
    }
    list.push(event);
  }
  return byAggregate;
}

export function getEmailState(emailId: string): EmailState | null {
  const events = loadEvents(emailId);
  if (events.length === 0) return null;
  const state = replayEvents(events);
  return state.status === 'not-submitted' ? null : state;
}

export function downloadPath(emailId: string, device: Device): string {
  return `/api/previews/${encodeURIComponent(emailId)}/${device}`;
}

// The client-facing read model: per-device status and, once ready, the link.
export function toPreviewStatus(emailId: string, state: EmailState, baseUrl: string): EmailPreviewStatus {
  const previews: Partial<Record<Device, PreviewLink>> = {};
  for (const device of state.devices) {
    const p = state.previews[device]!;
    const ready = p.status === 'ready';
    previews[device] = {
      device,
      label: DEVICE_INFO[device].label,
      engine: p.engine || DEVICE_INFO[device].engine,
      status: p.status,
      attempts: p.attempts,
      downloadUrl: ready ? `${baseUrl}${downloadPath(emailId, device)}` : null,
      ...(ready ? { width: p.width, height: p.height, renderedAt: p.renderedAt } : {}),
      ...(p.errorMessage && !ready ? { errorMessage: p.errorMessage } : {})
    };
  }
  return {
    emailId,
    status: state.status,
    fileName: state.fileName!,
    htmlEntry: state.htmlEntry!,
    submittedAt: state.submittedAt!,
    devices: state.devices,
    previews
  };
}

export function getEmailPreviewStatus(emailId: string, baseUrl: string): EmailPreviewStatus | null {
  const state = getEmailState(emailId);
  return state ? toPreviewStatus(emailId, state, baseUrl) : null;
}

// All emails (admin) or one key's emails (API client), newest first.
export function listEmails(apiKeyId?: string): ListedEmail[] {
  const emails: ListedEmail[] = [];
  for (const [emailId, events] of groupEventsByAggregate(loadAllEvents())) {
    const state = replayEvents(events);
    if (state.status === 'not-submitted') continue;
    if (apiKeyId && state.apiKeyId !== apiKeyId) continue;
    const previews: ListedEmail['previews'] = {};
    for (const device of state.devices) {
      previews[device] = { status: state.previews[device]!.status, attempts: state.previews[device]!.attempts };
    }
    emails.push({
      emailId,
      apiKeyId: state.apiKeyId!,
      status: state.status,
      fileName: state.fileName!,
      submittedAt: state.submittedAt!,
      devices: state.devices,
      previews
    });
  }
  return emails.sort((a, b) => b.submittedAt - a.submittedAt);
}

// Todo list for the background processor: every (email, device) that is
// waiting, or whose previous attempt went stale, and still has attempts left.
export function getPreviewsToRender(now = Date.now(), onlyDevices?: Device[]): RenderTask[] {
  const tasks: RenderTask[] = [];
  for (const [emailId, events] of groupEventsByAggregate(loadAllEvents())) {
    const state = replayEvents(events);
    if (state.status === 'not-submitted') continue;
    for (const device of state.devices) {
      if (onlyDevices && !onlyDevices.includes(device)) continue;
      const preview = state.previews[device]!;
      if (isRenderable(preview, now)) {
        tasks.push({ emailId, device, attemptNumber: preview.attempts + 1 });
      }
    }
  }
  return tasks;
}

export function getEmailSource(emailId: string): EmailSource | null {
  const state = getEmailState(emailId);
  if (!state) return null;
  const zip = getPayloadBlob(emailId, 'EmailSubmitted');
  if (!zip) return null;
  return { emailId, fileName: state.fileName!, htmlEntry: state.htmlEntry!, zip };
}

export interface PreviewAsset {
  image: Buffer;
  contentType: 'image/png';
  fileName: string;
}

export function getPreviewAsset(emailId: string, device: Device): PreviewAsset | null {
  const state = getEmailState(emailId);
  if (!state || state.previews[device]?.status !== 'ready') return null;
  const image = getDevicePayloadBlob(emailId, 'PreviewRendered', device);
  if (!image) return null;
  return { image, contentType: 'image/png', fileName: `${emailId}-${device}.png` };
}
