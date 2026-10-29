import { Device } from './events';

export interface SubmitEmailCommand {
  emailId: string;      // minted by the API client; unique across the system
  apiKeyId: string;     // the key that submitted it (owner)
  fileName: string;
  zip: Buffer;
}

export interface BeginPreviewRenderCommand {
  emailId: string;
  device: Device;
}

export interface RecordPreviewRenderedCommand {
  emailId: string;
  device: Device;
  image: Buffer;        // PNG
  width: number;
  height: number;
  engine: string;
}

export interface RecordPreviewRenderFailedCommand {
  emailId: string;
  device: Device;
  errorMessage: string;
}
