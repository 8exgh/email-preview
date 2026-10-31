// The two emulation targets. Dimensions are CSS pixels; deviceScaleFactor
// gives the PNG its physical resolution (393 x 3 = 1179 px wide for iPhone).
//
// iPhone renders in WebKit because Apple Mail on iOS is a WebKit view;
// Android renders in Chromium because Gmail/Samsung Email are Blink views.
export type Device = 'iphone' | 'android' | 'gmail' | 'outlook';

// What this (Linux) processor renders. outlook belongs to the Windows worker.
export const SUPPORTED_DEVICES: readonly Device[] = ['iphone', 'android', 'gmail'] as const;

export type Engine = 'webkit' | 'chromium';

// gmail is not an emulated device: see ../gmail/gmail-preview.ts. It renders
// in a desktop Chromium window at this size. Gmail's message pane scrolls
// inside the viewport rather than growing the page, so the viewport is tall
// enough for a long email to be fully visible in one capture.
export const GMAIL_VIEWPORT = {
  width: parseInt(process.env.GMAIL_VIEWPORT_WIDTH || '1280', 10),
  height: parseInt(process.env.GMAIL_VIEWPORT_HEIGHT || '3200', 10),
  deviceScaleFactor: 2
};

export interface DeviceProfile {
  device: Device;
  label: string;
  engine: Engine;
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  userAgent: string;
  isMobile: boolean;
  hasTouch: boolean;
}

export const DEVICE_PROFILES: Record<Exclude<Device, 'gmail' | 'outlook'>, DeviceProfile> = {
  iphone: {
    device: 'iphone',
    label: 'iPhone 15 Pro',
    engine: 'webkit',
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    isMobile: true,
    hasTouch: true
  },
  android: {
    device: 'android',
    label: 'Samsung Galaxy S24',
    engine: 'chromium',
    viewport: { width: 360, height: 780 },
    deviceScaleFactor: 3,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
    isMobile: true,
    hasTouch: true
  }
};

export function isDevice(value: unknown): value is Device {
  return value === 'iphone' || value === 'android' || value === 'gmail' || value === 'outlook';
}
