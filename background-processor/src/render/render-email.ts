import { chromium, webkit, Browser, BrowserType } from 'playwright';
import { DeviceProfile } from './devices.js';
import { ZipSite } from './zip-site.js';

export interface RenderResult {
  png: Buffer;
  width: number;    // viewport CSS width
  height: number;   // full-page CSS height
  engine: string;
}

export interface RenderOptions {
  navigationTimeoutMs?: number;   // default 30s
  settleMs?: number;              // extra wait after load for lazy images; default 500ms
  maxPageHeightPx?: number;       // cap on CSS height captured; default 20000
  allowExternalRequests?: boolean; // hosted images in the email; default true
}

const browsers: Partial<Record<string, Browser>> = {};

function browserTypeFor(engine: DeviceProfile['engine']): BrowserType {
  return engine === 'webkit' ? webkit : chromium;
}

// One browser per engine for the life of the process; contexts are per render
export async function getBrowser(engine: DeviceProfile['engine']): Promise<Browser> {
  const existing = browsers[engine];
  if (existing && existing.isConnected()) return existing;
  const browser = await browserTypeFor(engine).launch({ headless: true });
  browsers[engine] = browser;
  return browser;
}

export async function closeBrowsers(): Promise<void> {
  for (const [engine, browser] of Object.entries(browsers)) {
    try {
      await browser?.close();
    } catch {
      // closing on shutdown; nothing to do
    }
    delete browsers[engine];
  }
}

// Renders the zip's HTML in an emulated device and returns a full-page PNG.
// Relative references are served from the zip; absolute http(s) references
// (hosted images, tracking pixels) go out to the network.
export async function renderEmail(site: ZipSite, profile: DeviceProfile, options: RenderOptions = {}): Promise<RenderResult> {
  const navigationTimeoutMs = options.navigationTimeoutMs ?? 30_000;
  const settleMs = options.settleMs ?? 500;
  const maxPageHeightPx = options.maxPageHeightPx ?? 20_000;
  const allowExternal = options.allowExternalRequests ?? true;

  const browser = await getBrowser(profile.engine);
  const context = await browser.newContext({
    viewport: profile.viewport,
    deviceScaleFactor: profile.deviceScaleFactor,
    userAgent: profile.userAgent,
    isMobile: profile.isMobile,
    hasTouch: profile.hasTouch,
    javaScriptEnabled: false, // email clients do not run scripts
    colorScheme: 'light',
    locale: 'en-US',
    serviceWorkers: 'block'
  });

  try {
    const page = await context.newPage();
    page.setDefaultTimeout(navigationTimeoutMs);

    await page.route('**/*', async route => {
      const url = route.request().url();
      const file = site.lookup(url);
      if (file) {
        await route.fulfill({ status: 200, body: file.body, contentType: file.contentType });
        return;
      }
      if (url.startsWith(site.pageUrl.split('/').slice(0, 3).join('/'))) {
        await route.fulfill({ status: 404, body: 'Not in zip', contentType: 'text/plain' });
        return;
      }
      if (allowExternal && /^https?:/.test(url)) {
        await route.continue();
        return;
      }
      await route.abort();
    });

    await page.goto(site.pageUrl, { waitUntil: 'load', timeout: navigationTimeoutMs });
    // Hosted images may still be arriving; give them a moment but never hang on them
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
    if (settleMs > 0) await page.waitForTimeout(settleMs);

    const fullHeight = await page.evaluate(() => {
      const doc = document.documentElement;
      const body = document.body;
      return Math.max(doc.scrollHeight, body ? body.scrollHeight : 0, doc.clientHeight);
    });
    const height = Math.min(Math.max(fullHeight, profile.viewport.height), maxPageHeightPx);

    const png = await page.screenshot({
      type: 'png',
      fullPage: height < maxPageHeightPx,
      clip: height >= maxPageHeightPx ? { x: 0, y: 0, width: profile.viewport.width, height } : undefined,
      animations: 'disabled',
      caret: 'hide'
    });

    return { png: Buffer.from(png), width: profile.viewport.width, height, engine: profile.engine };
  } finally {
    await context.close();
  }
}
