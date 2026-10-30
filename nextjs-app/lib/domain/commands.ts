import { insertEvent, loadEvents } from '@/lib/db/event-store';
import { replayEvents, isRenderable, MAX_RENDER_ATTEMPTS } from './replay';
import { inspectEmailZip } from '@/lib/zip/inspect';
import { DEFAULT_DEVICES, Device, EmailSubmittedData, PreviewRenderFailedData, PreviewRenderStartedData, PreviewRenderedData } from '@/types/events';
import {
  BeginPreviewRenderCommand,
  RecordPreviewRenderFailedCommand,
  RecordPreviewRenderedCommand,
  SubmitEmailCommand
} from '@/types/commands';

export class DomainError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'DomainError';
  }
}

// Slice: "Submit email". The API client mints the id; the system refuses a
// second submission under the same id instead of silently replacing it.
export function handleSubmitEmail(command: SubmitEmailCommand): EmailSubmittedData {
  const { emailId, apiKeyId, fileName, zip } = command;
  const devices: Device[] = command.devices && command.devices.length > 0
    ? Array.from(new Set(command.devices))
    : [...DEFAULT_DEVICES];

  const events = loadEvents(emailId);
  if (events.length > 0) {
    throw new DomainError(`Email ${emailId} has already been submitted`, 409);
  }

  const inspection = inspectEmailZip(zip); // throws ZipValidationError (400)

  const data: EmailSubmittedData = {
    apiKeyId,
    fileName,
    htmlEntry: inspection.htmlEntry,
    entryCount: inspection.entries.length,
    zipSize: zip.length,
    devices
  };

  insertEvent({
    aggregateId: emailId,
    eventType: 'EmailSubmitted',
    eventData: JSON.stringify(data),
    payloadBlob: zip,
    timestamp: Date.now(),
    version: 1
  });

  return data;
}

// Slice: "Render preview" (processor). Claims one device of one email.
export function handleBeginPreviewRender(command: BeginPreviewRenderCommand, now = Date.now()): PreviewRenderStartedData {
  const { emailId, device } = command;

  const events = loadEvents(emailId);
  const state = replayEvents(events);
  if (state.status === 'not-submitted') {
    throw new DomainError('Email not found', 404);
  }

  const preview = state.previews[device];
  if (!preview) {
    throw new DomainError(`Preview ${device} was not requested for this email`, 404);
  }
  if (!isRenderable(preview, now)) {
    throw new DomainError(`Preview ${device} is ${preview.status} and cannot be started`, 409);
  }

  const data: PreviewRenderStartedData = { device, attemptNumber: preview.attempts + 1 };
  insertEvent({
    aggregateId: emailId,
    eventType: 'PreviewRenderStarted',
    eventData: JSON.stringify(data),
    timestamp: now,
    version: events.length + 1
  });
  return data;
}

export function handleRecordPreviewRendered(command: RecordPreviewRenderedCommand, now = Date.now()): void {
  const { emailId, device, image, width, height, engine } = command;

  const events = loadEvents(emailId);
  const state = replayEvents(events);
  if (state.status === 'not-submitted') {
    throw new DomainError('Email not found', 404);
  }

  const preview = state.previews[device];
  if (!preview) {
    throw new DomainError(`Preview ${device} was not requested for this email`, 404);
  }
  if (preview.status !== 'processing') {
    throw new DomainError(`Preview ${device} is ${preview.status}, not processing`, 409);
  }

  const data: PreviewRenderedData = {
    device,
    width,
    height,
    contentType: 'image/png',
    byteSize: image.length,
    engine,
    renderedAt: now
  };
  insertEvent({
    aggregateId: emailId,
    eventType: 'PreviewRendered',
    eventData: JSON.stringify(data),
    payloadBlob: image,
    timestamp: now,
    version: events.length + 1
  });
}

export function handleRecordPreviewRenderFailed(command: RecordPreviewRenderFailedCommand, now = Date.now()): PreviewRenderFailedData {
  const { emailId, device, errorMessage } = command;

  const events = loadEvents(emailId);
  const state = replayEvents(events);
  if (state.status === 'not-submitted') {
    throw new DomainError('Email not found', 404);
  }

  const preview = state.previews[device];
  if (!preview) {
    throw new DomainError(`Preview ${device} was not requested for this email`, 404);
  }
  if (preview.status !== 'processing') {
    throw new DomainError(`Preview ${device} is ${preview.status}, not processing`, 409);
  }

  const data: PreviewRenderFailedData = {
    device,
    errorMessage: errorMessage.slice(0, 2000),
    attemptNumber: Math.min(preview.attempts, MAX_RENDER_ATTEMPTS)
  };
  insertEvent({
    aggregateId: emailId,
    eventType: 'PreviewRenderFailed',
    eventData: JSON.stringify(data),
    timestamp: now,
    version: events.length + 1
  });
  return data;
}
