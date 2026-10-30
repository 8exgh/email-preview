// Captures a signed-in Gmail browser session for the "gmail" preview.
//
//   npm run gmail:login            (writes ./gmail-session.json)
//   npm run gmail:login -- out.json
//
// Opens a visible Chrome (falls back to Playwright's Chromium), lets you sign
// in to the preview Gmail account, waits until the inbox has loaded, saves the
// cookies + storage as Playwright storageState, and exits. Upload the file on
// the admin "Gmail" page. Nothing is sent anywhere by this script.
import { chromium } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';

async function main(): Promise<void> {
  const out = path.resolve(process.argv[2] || 'gmail-session.json');
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-preview-gmail-'));

  const launch = async (channel?: 'chrome') =>
    chromium.launchPersistentContext(profileDir, {
      headless: false,
      channel,
      viewport: { width: 1200, height: 900 },
      args: ['--disable-blink-features=AutomationControlled']
    });

  let context;
  try {
    context = await launch('chrome');
  } catch {
    console.log('Google Chrome not found; using Playwright Chromium (Google may be stricter about the sign-in).');
    context = await launch();
  }

  const page = context.pages()[0] || (await context.newPage());
  await page.goto('https://mail.google.com/');
  console.log('Sign in to the preview Gmail account in the window that opened.');
  console.log('This script finishes on its own once the inbox has loaded (up to 10 minutes).');

  const deadline = Date.now() + 10 * 60 * 1000;
  let loaded = false;
  while (Date.now() < deadline) {
    const url = page.url();
    if (/mail\.google\.com\/mail\/u\/\d+\/#/.test(url)) {
      const rows = await page.locator('tr.zA').count().catch(() => 0);
      const composeButton = await page.locator('div[gh="cm"], div[role="button"]:has-text("Compose")').count().catch(() => 0);
      if (rows > 0 || composeButton > 0) {
        loaded = true;
        break;
      }
    }
    await page.waitForTimeout(1000);
  }
  if (!loaded) {
    console.error('Timed out waiting for the Gmail inbox to load.');
    await context.close();
    process.exit(1);
  }

  await context.storageState({ path: out });
  await context.close();
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.chmodSync(out, 0o600);
  console.log(`Saved Gmail session to ${out}`);
  console.log('Upload it at https://email-preview.fusenv.com/admin/gmail. Treat the file like a password.');
}

main().catch(error => {
  console.error(error.message || error);
  process.exit(1);
});
