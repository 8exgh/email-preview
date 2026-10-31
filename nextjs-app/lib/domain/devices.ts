import { Device } from '@/types/events';

// Presentation metadata for the two targets. The actual emulation settings
// (viewport, scale factor, user agent, engine) live in the background
// processor, which is the only component that drives a browser.
export const DEVICE_INFO: Record<Device, { label: string; engine: string }> = {
  iphone: { label: 'iPhone 15 Pro', engine: 'webkit' },
  android: { label: 'Samsung Galaxy S24', engine: 'chromium' },
  gmail: { label: 'Gmail (web)', engine: 'gmail-web' },
  outlook: { label: 'Outlook (classic, Windows)', engine: 'outlook-desktop' }
};
