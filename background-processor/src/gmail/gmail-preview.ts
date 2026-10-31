import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import type { ZipSite } from '../render/zip-site.js';
import { GMAIL_VIEWPORT } from '../render/devices.js';
import { buildGmailMessage, newPreviewToken, subjectFor } from './build-message.js';

// The "gmail" preview: send the email from the configured Gmail account to
// itself, then open Gmail in a browser carrying the admin's saved session,
// search for the token, open the message and screenshot Gmail's rendering.

export interface GmailAccount {
  address: string;
  appPassword: string;
  session: unknown | null;   // Playwright storageState uploaded by the admin (fallback)
}

// Preferred: a persistent Chromium profile on the server, signed in through
// the gmail-login container on the same host/IP. Falls back to the uploaded
// storageState when the profile has never been signed in.
export function gmailProfileDir(): string | null {
  const dir = process.env.GMAIL_PROFILE_DIR;
  if (!dir) return null;
  try {
    return fs.existsSync(path.join(dir, 'Default', 'Cookies')) ? dir : null;
  } catch {
    return null;
  }
}

export interface GmailPreviewResult {
  png: Buffer;
  width: number;
  height: number;
  engine: 'gmail-web';
  token: string;
}

export class GmailSessionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GmailSessionError';
  }
}

export interface GmailPreviewOptions {
  searchTimeoutMs?: number;   // how long to keep looking for the delivered email (default 90s)
  settleMs?: number;
  browser?: Browser;          // for tests
}

// The test email only has to ARRIVE in the preview account. It is sent from
// that account when it has an app password; otherwise from the system SMTP
// sender (SMTP_USER / SMTP_PASSWORD, the 8examples Gmail in production).
export function pickSender(account: GmailAccount): { host: string; port: number; user: string; pass: string } {
  const appPassword = (account.appPassword || '').replace(/ /g, '');
  if (appPassword) return { host: 'smtp.gmail.com', port: 465, user: account.address, pass: appPassword };
  const user = process.env.SMTP_USER;
  const pass = (process.env.SMTP_PASSWORD || '').replace(/ /g, '');
  if (!user || !pass) {
    throw new Error('The Gmail account has no app password and no SMTP_USER/SMTP_PASSWORD fallback sender is configured');
  }
  return { host: process.env.SMTP_HOST || 'smtp.gmail.com', port: parseInt(process.env.SMTP_PORT || '465', 10), user, pass };
}

export async function sendToSelf(account: GmailAccount, site: ZipSite, fileName: string, token: string): Promise<void> {
  const message = buildGmailMessage(site);
  const sender = pickSender(account);
  const transport = nodemailer.createTransport({
    host: sender.host,
    port: sender.port,
    secure: sender.port === 465,
    auth: { user: sender.user, pass: sender.pass },
    connectionTimeout: 15_000,
    socketTimeout: 30_000
  });
  await transport.sendMail({
    from: sender.user,
    to: account.address,
    subject: subjectFor(token, fileName),
    html: message.html,
    text: `Email preview ${token}`,
    attachments: message.attachments,
    headers: { 'X-Email-Preview-Token': token }
  });
}

let sharedBrowser: Browser | null = null;

async function getBrowser(provided?: Browser): Promise<Browser> {
  if (provided) return provided;
  if (sharedBrowser && sharedBrowser.isConnected()) return sharedBrowser;
  sharedBrowser = await chromium.launch({ headless: true });
  return sharedBrowser;
}

export async function closeGmailBrowser(): Promise<void> {
  try {
    await sharedBrowser?.close();
  } catch {
    // shutting down
  }
  sharedBrowser = null;
}

function looksLikeSignIn(page: Page): boolean {
  const url = page.url();
  return /accounts\.google\.com|ServiceLogin|signin/i.test(url);
}

async function openMessage(page: Page, token: string, searchTimeoutMs: number): Promise<void> {
  const deadline = Date.now() + searchTimeoutMs;
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt++;
    await page.goto(`https://mail.google.com/mail/u/0/#search/${encodeURIComponent(token)}`, { waitUntil: 'domcontentloaded' });
    if (looksLikeSignIn(page)) {
      throw new GmailSessionError('Gmail asked to sign in: the server profile/session has expired; run the gmail-login workflow again');
    }
    // Conversation rows carry the subject; the token is in the subject
    const row = page.locator(`tr.zA:has-text("${token}")`).first();
    try {
      await row.waitFor({ state: 'visible', timeout: 8_000 });
      await row.click();
      // The opened message body
      await page.locator('div.a3s').first().waitFor({ state: 'visible', timeout: 15_000 });
      return;
    } catch {
      if (looksLikeSignIn(page)) {
        throw new GmailSessionError('Gmail asked to sign in: the server profile/session has expired; run the gmail-login workflow again');
      }
      // not delivered/indexed yet; wait and search again
      await page.waitForTimeout(Math.min(5_000, Math.max(0, deadline - Date.now())));
    }
  }
  throw new Error(`The test email (${token}) did not appear in Gmail within ${Math.round(searchTimeoutMs / 1000)}s`);
}

export async function renderGmailPreview(
  account: GmailAccount,
  site: ZipSite,
  fileName: string,
  options: GmailPreviewOptions = {}
): Promise<GmailPreviewResult> {
  const searchTimeoutMs = options.searchTimeoutMs ?? 90_000;
  const settleMs = options.settleMs ?? 1_500;

  const token = newPreviewToken();
  await sendToSelf(account, site, fileName, token);

  const profileDir = gmailProfileDir();
  if (!profileDir && !account.session) {
    throw new GmailSessionError('No Gmail sign-in on this server (run the gmail-login workflow) and no uploaded session');
  }

  let context: BrowserContext | null = null;
  try {
    if (profileDir) {
      context = await chromium.launchPersistentContext(profileDir, {
        headless: true,
        viewport: { width: GMAIL_VIEWPORT.width, height: GMAIL_VIEWPORT.height },
        deviceScaleFactor: GMAIL_VIEWPORT.deviceScaleFactor,
        locale: 'en-US',
        colorScheme: 'light',
        args: ['--disable-blink-features=AutomationControlled', '--password-store=basic'],
        ignoreDefaultArgs: ['--enable-automation']
      });
    } else {
      const browser = await getBrowser(options.browser);
      context = await browser.newContext({
        storageState: account.session as any,
        viewport: { width: GMAIL_VIEWPORT.width, height: GMAIL_VIEWPORT.height },
        deviceScaleFactor: GMAIL_VIEWPORT.deviceScaleFactor,
        locale: 'en-US',
        colorScheme: 'light'
      });
    }
    const page = profileDir ? (context.pages()[0] || (await context.newPage())) : await context.newPage();
    page.setDefaultTimeout(30_000);

    await openMessage(page, token, searchTimeoutMs);

    // Let inline images and web fonts finish
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(settleMs);

    // Gmail's message pane: the body container plus its header is the most
    // useful crop. Fall back to the full viewport if the structure changed.
    const body = page.locator('div.a3s').first();
    const container = body.locator('xpath=ancestor::div[contains(@class,"adn")][1]');
    const target = (await container.count()) > 0 ? container : body;
    const box = await target.boundingBox();
    const png = box
      ? await target.screenshot({ type: 'png', animations: 'disabled' })
      : await page.screenshot({ type: 'png', fullPage: true });
    const width = box ? Math.round(box.width) : GMAIL_VIEWPORT.width;
    const height = box ? Math.round(box.height) : GMAIL_VIEWPORT.height;

    return { png: Buffer.from(png), width, height, engine: 'gmail-web', token };
  } finally {
    // Persistent contexts must close so the profile's cookie database is
    // flushed and unlocked for the next render.
    await context?.close().catch(() => undefined);
  }
}
