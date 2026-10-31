import { describe, it, expect } from 'vitest';
import { DEVICE_PROFILES, isDevice } from '../src/render/devices.js';

describe('device profiles', () => {
  it('renders iPhone in WebKit and Android in Chromium at phone widths', () => {
    expect(DEVICE_PROFILES.iphone.engine).toBe('webkit');
    expect(DEVICE_PROFILES.android.engine).toBe('chromium');
    expect(DEVICE_PROFILES.iphone.viewport.width).toBe(393);
    expect(DEVICE_PROFILES.android.viewport.width).toBe(360);
    for (const profile of Object.values(DEVICE_PROFILES)) {
      expect(profile.isMobile).toBe(true);
      expect(profile.deviceScaleFactor).toBe(3);
      expect(profile.userAgent).toContain('Mobile');
    }
  });

  it('gives Gmail a tall desktop viewport so the message pane is not clipped', async () => {
    const { GMAIL_VIEWPORT } = await import('../src/render/devices.js');
    expect(GMAIL_VIEWPORT.width).toBe(1280);
    expect(GMAIL_VIEWPORT.height).toBeGreaterThanOrEqual(3000);
  });

  it('recognizes only the two devices', () => {
    expect(isDevice('iphone')).toBe(true);
    expect(isDevice('android')).toBe(true);
    expect(isDevice('pixel')).toBe(false);
  });
});
