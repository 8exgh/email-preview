import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { chromium, webkit } from 'playwright';
import { runRenderPreviewsJob } from './jobs/render-previews.js';
import { closeBrowsers } from './render/render-email.js';
import { closeGmailBrowser, gmailProfileDir } from './gmail/gmail-preview.js';

dotenv.config();

// node dist/index.js --check : what the deploy verifies before starting the service
async function check(): Promise<void> {
  const result: Record<string, unknown> = {};
  for (const [name, type] of [['chromium', chromium], ['webkit', webkit]] as const) {
    const exe = type.executablePath();
    result[name] = fs.existsSync(exe) ? exe : `MISSING (${exe})`;
  }
  const profileDir = process.env.GMAIL_PROFILE_DIR || null;
  const signedIn = gmailProfileDir();
  let loginInfo: unknown = null;
  if (profileDir) {
    try {
      loginInfo = JSON.parse(fs.readFileSync(path.join(profileDir, 'email-preview-login.json'), 'utf8'));
    } catch {
      loginInfo = null;
    }
  }
  result.gmailProfile = { dir: profileDir, signedIn: Boolean(signedIn), lastLogin: loginInfo };
  try {
    const response = await fetch(`${(process.env.NEXTJS_API_URL || '').replace(/\/+$/, '')}/api/health`, { signal: AbortSignal.timeout(5000) });
    result.backend = response.ok ? await response.json() : `HTTP ${response.status}`;
  } catch (error: any) {
    result.backend = `unreachable: ${error.message}`;
  }
  console.log(JSON.stringify(result, null, 2));
  const missing = ['chromium', 'webkit'].filter(k => String(result[k]).startsWith('MISSING'));
  if (missing.length > 0) {
    console.error(`Browsers missing: ${missing.join(', ')} (run: npx playwright install ${missing.join(' ')})`);
    process.exit(1);
  }
}

function getPollingIntervalMs(): number {
  return parseInt(process.env.POLLING_INTERVAL_MS || '5000', 10);
}

// Written every cycle; the deploy script treats a stale heartbeat as unhealthy
const HEARTBEAT_FILE = process.env.HEARTBEAT_FILE || '/tmp/email-preview-processor-heartbeat';

function getPollingIntervalMsSafe(): number {
  return getPollingIntervalMs();
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function heartbeat(): void {
  try {
    fs.writeFileSync(HEARTBEAT_FILE, String(Date.now()));
  } catch {
    // heartbeat is best-effort
  }
}

let stopping = false;

async function runJobLoop(): Promise<void> {
  console.log('=================================');
  console.log('Email Preview Processor Starting');
  console.log('=================================');
  console.log(`Build: ${process.env.GIT_COMMIT || 'dev'} (${process.env.BUILD_TIME || 'unknown build time'})`);
  console.log(`NextJS API URL: ${process.env.NEXTJS_API_URL}`);
  console.log(`Polling Interval: ${getPollingIntervalMsSafe()}ms`);
  console.log(`Gmail profile: ${process.env.GMAIL_PROFILE_DIR || '(none; uploaded session only)'}`);
  console.log(`Heartbeat: ${HEARTBEAT_FILE}`);
  console.log('=================================');
  while (!stopping) {
    try {
      heartbeat();
      await runRenderPreviewsJob();
    } catch (error: any) {
      console.error('[Job Loop] Error:', error.message);
    }
    await sleep(getPollingIntervalMsSafe());
  }
}

async function shutdown(signal: string): Promise<void> {
  console.log(`[Shutdown] ${signal} received`);
  stopping = true;
  await closeBrowsers();
  await closeGmailBrowser();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

if (process.argv.includes('--check')) {
  check().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
} else {
  runJobLoop().catch(error => {
    console.error('[Fatal Error]:', error);
    process.exit(1);
  });
}
