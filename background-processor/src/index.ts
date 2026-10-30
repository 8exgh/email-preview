import dotenv from 'dotenv';
import fs from 'fs';
import { runRenderPreviewsJob } from './jobs/render-previews.js';
import { closeBrowsers } from './render/render-email.js';
import { closeGmailBrowser } from './gmail/gmail-preview.js';

dotenv.config();

function getPollingIntervalMs(): number {
  return parseInt(process.env.POLLING_INTERVAL_MS || '5000', 10);
}

// Written every cycle; the deploy script treats a stale heartbeat as unhealthy
const HEARTBEAT_FILE = process.env.HEARTBEAT_FILE || '/tmp/email-preview-processor-heartbeat';

console.log('=================================');
console.log('Email Preview Processor Starting');
console.log('=================================');
console.log(`Build: ${process.env.GIT_COMMIT || 'dev'} (${process.env.BUILD_TIME || 'unknown build time'})`);
console.log(`NextJS API URL: ${process.env.NEXTJS_API_URL}`);
console.log(`Polling Interval: ${getPollingIntervalMs()}ms`);
console.log('=================================');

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
  while (!stopping) {
    try {
      heartbeat();
      await runRenderPreviewsJob();
    } catch (error: any) {
      console.error('[Job Loop] Error:', error.message);
    }
    await sleep(getPollingIntervalMs());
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

runJobLoop().catch(error => {
  console.error('[Fatal Error]:', error);
  process.exit(1);
});
