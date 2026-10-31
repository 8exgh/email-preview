import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runRenderOutlookJob } from './jobs/render-outlook.js';
import { checkOutlook } from './outlook/render-outlook.js';

dotenv.config();

function getPollingIntervalMs(): number {
  return parseInt(process.env.POLLING_INTERVAL_MS || '10000', 10);
}

// Written every cycle; the deploy script treats a stale heartbeat as unhealthy
const HEARTBEAT_FILE = process.env.HEARTBEAT_FILE || path.join(os.tmpdir(), 'email-preview-windows-processor-heartbeat');

function heartbeat(): void {
  try {
    fs.writeFileSync(HEARTBEAT_FILE, String(Date.now()));
  } catch {
    // best effort
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  if (process.argv.includes('--check')) {
    const result = await checkOutlook();
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log('=================================');
  console.log('Email Preview Windows Processor (Outlook) Starting');
  console.log('=================================');
  console.log(`Build: ${process.env.GIT_COMMIT || 'dev'}`);
  console.log(`NextJS API URL: ${process.env.NEXTJS_API_URL}`);
  console.log(`Polling Interval: ${getPollingIntervalMs()}ms`);
  console.log(`Outlook mode: ${process.env.OUTLOOK_MODE || 'auto'}`);
  console.log(`Heartbeat: ${HEARTBEAT_FILE}`);
  console.log('=================================');

  let stopping = false;
  process.on('SIGTERM', () => { stopping = true; });
  process.on('SIGINT', () => { stopping = true; });

  while (!stopping) {
    try {
      heartbeat();
      await runRenderOutlookJob();
    } catch (error: any) {
      console.error('[Job Loop] Error:', error.message);
    }
    await sleep(getPollingIntervalMs());
  }
}

main().catch(error => {
  console.error('[Fatal Error]:', error);
  process.exit(1);
});
