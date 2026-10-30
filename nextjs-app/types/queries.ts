import { Device, EmailStatus, PreviewStatus } from './events';

// What an API client sees for one submitted email: the overall status plus
// one entry per device, each with its own status and (once ready) a link.
export interface PreviewLink {
  device: Device;
  label: string;          // "iPhone 15 Pro", "Samsung Galaxy S24"
  engine: string;         // webkit | chromium
  status: PreviewStatus;
  attempts: number;
  downloadUrl: string | null;
  width?: number;
  height?: number;
  renderedAt?: number;
  errorMessage?: string;
}

export interface EmailPreviewStatus {
  emailId: string;
  status: EmailStatus;
  fileName: string;
  htmlEntry: string;
  submittedAt: number;
  devices: Device[];
  previews: Partial<Record<Device, PreviewLink>>;
}

export interface ListedEmail {
  emailId: string;
  apiKeyId: string;
  status: EmailStatus;
  fileName: string;
  submittedAt: number;
  devices: Device[];
  previews: Partial<Record<Device, { status: PreviewStatus; attempts: number }>>;
}

// Todo-list read model for the background processor
export interface RenderTask {
  emailId: string;
  device: Device;
  attemptNumber: number;  // the attempt the processor is about to start
}

export interface EmailSource {
  emailId: string;
  fileName: string;
  htmlEntry: string;
  zip: Buffer;
}
