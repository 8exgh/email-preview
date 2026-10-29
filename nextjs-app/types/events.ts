// The two render targets. Each submitted email gets one preview per device,
// and each preview moves independently through submitted -> processing -> ready.
export type Device = 'iphone' | 'android';
export const DEVICES: readonly Device[] = ['iphone', 'android'] as const;

export function isDevice(value: unknown): value is Device {
  return value === 'iphone' || value === 'android';
}

export type EventType =
  | 'EmailSubmitted'
  | 'PreviewRenderStarted'
  | 'PreviewRendered'
  | 'PreviewRenderFailed';

export interface EmailSubmittedData {
  apiKeyId: string;
  fileName: string;
  htmlEntry: string;     // path of the HTML file inside the zip
  entryCount: number;    // files inside the zip (html + images)
  zipSize: number;       // bytes; the zip itself rides on payload_blob
  devices: Device[];     // targets requested at submission time
}

export interface PreviewRenderStartedData {
  device: Device;
  attemptNumber: number;
}

export interface PreviewRenderedData {
  device: Device;
  width: number;         // CSS pixels of the viewport
  height: number;        // CSS pixels of the full page
  contentType: 'image/png';
  byteSize: number;      // the PNG rides on payload_blob
  engine: string;        // webkit | chromium
  renderedAt: number;
}

export interface PreviewRenderFailedData {
  device: Device;
  errorMessage: string;
  attemptNumber: number;
}

export type EventData =
  | EmailSubmittedData
  | PreviewRenderStartedData
  | PreviewRenderedData
  | PreviewRenderFailedData;

// Matches the events table (snake case). payload_blob is only selected when
// a caller asks for it: list queries never drag zips and PNGs into memory.
export interface Event {
  id: number;
  aggregate_id: string;
  event_type: EventType;
  event_data: string; // JSON
  payload_blob?: Buffer | null;
  timestamp: number;
  version: number;
}

export type PreviewStatus = 'submitted' | 'processing' | 'ready' | 'failed';

export interface PreviewState {
  status: PreviewStatus;
  attempts: number;        // render attempts started so far
  startedAt?: number;      // last PreviewRenderStarted
  renderedAt?: number;
  width?: number;
  height?: number;
  byteSize?: number;
  engine?: string;
  errorMessage?: string;   // last failure
}

export type EmailStatus = 'not-submitted' | 'submitted' | 'processing' | 'ready' | 'failed';

export interface EmailState {
  status: EmailStatus;
  apiKeyId?: string;
  fileName?: string;
  htmlEntry?: string;
  entryCount?: number;
  zipSize?: number;
  submittedAt?: number;
  previews: Record<Device, PreviewState>;
}
