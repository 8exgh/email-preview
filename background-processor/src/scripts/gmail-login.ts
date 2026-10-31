// Signs the preview Gmail account into a browser profile the processor will
// reuse, or (legacy) captures a storageState file.
//
//   node dist/scripts/gmail-login.js --profile /app/gmail-profile
//       Headed Chromium on a persistent profile. Used on Server14 inside the
//       email-preview-gmail-login container, where the admin drives it through
//       noVNC. Exits 0 once the inbox has loaded (cookies flushed to the
//       profile), 1 on timeout. The processor then opens the same profile.
//
//   node dist/scripts/gmail-login.js [out.json]
//       Local fallback: headed browser on this machine, writes storageState.
import { chromium, BrowserContext, Page } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';

const LOGIN_TIMEOUT_MINUTES = parseInt(process.env.LOGIN_TIMEOUT_MINUTES || '15', 10);

// Signed in and looking at the mailbox: the URL is under /mail/ (not an
// accounts.google.com sign-in page) and either the tab title says Gmail with
// an Inbox, or the message list / Compose button exists.
async function inboxLoaded(page: Page): Promise<boolean> {
  const url = page.url();
  if (!/^https:\/\/mail\.google\.com\/mail\//.test(url)) return false;
  const title = await page.title().catch(() => '');
  if (/^(Inbox|Gmail)\b/.test(title) && /Gmail/.test(title)) return true;
  const rows = await page.locator('tr.zA').count().catch(() => 0);
  const compose = await page.locator('div[gh="cm"], div[role="button"]:has-text("Compose")').count().catch(() => 0);
  return rows > 0 || compose > 0;
}

async function waitForInbox(context: BrowserContext): Promise<boolean> {
  const deadline = Date.now() + LOGIN_TIMEOUT_MINUTES * 60 * 1000;
  while (Date.now() < deadline) {
    for (const page of context.pages()) {
      if (await inboxLoaded(page).catch(() => false)) return true;
    }
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
  return false;
}

async function profileMode(profileDir: string): Promise<void> {
  fs.mkdirSync(profileDir, { recursive: true });
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    viewport: { width: 1280, height: 860 },
    locale: 'en-US',
    // basic password store: the headless service has no keyring, so cookies
    // must be encrypted the same way here or it cannot read them
    args: ['--disable-blink-features=AutomationControlled', '--no-first-run', '--no-default-browser-check', '--password-store=basic'],
    ignoreDefaultArgs: ['--enable-automation']
  });
  const page = context.pages()[0] || (await context.newPage());
  await page.goto('https://mail.google.com/', { waitUntil: 'domcontentloaded' }).catch(() => undefined);
  console.log(`Sign in to the preview Gmail account in the browser. Waiting up to ${LOGIN_TIMEOUT_MINUTES} minutes for the inbox.`);

  const ok = await waitForInbox(context);
  if (!ok) {
    console.error('Timed out waiting for the Gmail inbox.');
    await context.close();
    process.exit(1);
  }
  // A moment for Gmail to settle, then close cleanly so the cookie database is flushed
  await new Promise(resolve => setTimeout(resolve, 3000));
  const title = await (context.pages()[0]?.title().catch(() => '') ?? '');
  await context.close();
  fs.writeFileSync(path.join(profileDir, 'email-preview-login.json'), JSON.stringify({ loggedInAt: Date.now(), title }, null, 2));
  console.log(`Gmail inbox reached; profile saved in ${profileDir}. The processor will use it for gmail previews.`);
}

async function storageStateMode(out: string): Promise<void> {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-preview-gmail-'));
  const launch = async (channel?: 'chrome') =>
    chromium.launchPersistentContext(profileDir, {
      headless: false,
      channel,
      viewport: { width: 1200, height: 900 },
      args: ['--disable-blink-features=AutomationControlled'],
      ignoreDefaultArgs: ['--enable-automation']
    });
  let context: BrowserContext;
  try {
    context = await launch('chrome');
  } catch {
    console.log('Google Chrome not found; using Playwright Chromium.');
    context = await launch();
  }
  const page = context.pages()[0] || (await context.newPage());
  await page.goto('https://mail.google.com/');
  console.log(`Sign in to the preview Gmail account. Waiting up to ${LOGIN_TIMEOUT_MINUTES} minutes for the inbox.`);
  const ok = await waitForInbox(context);
  if (!ok) {
    console.error('Timed out waiting for the Gmail inbox to load.');
    await context.close();
    process.exit(1);
  }
  await context.storageState({ path: out });
  await context.close();
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.chmodSync(out, 0o600);
  console.log(`Saved Gmail session to ${out}. Upload it on the admin Gmail page; treat it like a password.`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileFlag = args.indexOf('--profile');
  if (profileFlag >= 0) {
    const dir = args[profileFlag + 1] || process.env.GMAIL_PROFILE_DIR;
    if (!dir) throw new Error('--profile needs a directory');
    await profileMode(path.resolve(dir));
    return;
  }
  await storageStateMode(path.resolve(args[0] || 'gmail-session.json'));
}

main().catch(error => {
  console.error(error.message || error);
  process.exit(1);
});
