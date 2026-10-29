import { describe, it, expect, afterAll } from 'vitest';
import { PNG } from './png.js';
import { buildZipSite } from '../src/render/zip-site.js';
import { DEVICE_PROFILES } from '../src/render/devices.js';
import { renderEmail, closeBrowsers } from '../src/render/render-email.js';
import { sampleEmailZip } from './fixtures.js';

// Drives real browsers (Chromium + WebKit). Skipped unless the browsers are
// installed: RENDER_TESTS=1 npx vitest run tests/render-email.test.ts
const enabled = process.env.RENDER_TESTS === '1';

describe.skipIf(!enabled)('renderEmail', () => {
  afterAll(async () => {
    await closeBrowsers();
  });

  for (const device of ['iphone', 'android'] as const) {
    it(`renders the sample email for ${device} as a full-page PNG at device resolution`, async () => {
      const site = buildZipSite(sampleEmailZip(), 'email.html');
      const profile = DEVICE_PROFILES[device];
      const result = await renderEmail(site, profile, { settleMs: 100 });

      expect(result.engine).toBe(profile.engine);
      expect(result.width).toBe(profile.viewport.width);
      // The sample is taller than one screen, so the full page is captured
      expect(result.height).toBeGreaterThan(profile.viewport.height);

      const png = PNG.parse(result.png);
      expect(png.width).toBe(profile.viewport.width * profile.deviceScaleFactor);
      expect(png.height).toBe(result.height * profile.deviceScaleFactor);
    });
  }

  it('shows the zipped image (red pixels appear where the hero image is)', async () => {
    const site = buildZipSite(sampleEmailZip(), 'email.html');
    const profile = DEVICE_PROFILES.android;
    const result = await renderEmail(site, profile, { settleMs: 100 });
    const png = PNG.parse(result.png);
    // The 200x200 hero image is centred near the top of a dark header; sample its middle
    const x = Math.round((profile.viewport.width / 2) * profile.deviceScaleFactor);
    const y = Math.round((24 + 100) * profile.deviceScaleFactor);
    const [r, g, b] = png.pixel(x, y);
    expect(r).toBeGreaterThan(200);
    expect(g).toBeLessThan(80);
    expect(b).toBeLessThan(80);
  });
});
