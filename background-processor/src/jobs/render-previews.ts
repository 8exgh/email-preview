import {
  beginPreviewRender,
  ClaimRejected,
  getEmailSource,
  getGmailAccount,
  getPreviewsToRender,
  recordGmailResult,
  recordPreviewRendered,
  recordPreviewRenderFailed,
  RenderTask
} from '../utils/api-client.js';
import { DEVICE_PROFILES, SUPPORTED_DEVICES } from '../render/devices.js';
import { buildZipSite, ZipSite } from '../render/zip-site.js';
import { renderEmail } from '../render/render-email.js';
import { renderGmailPreview } from '../gmail/gmail-preview.js';

async function renderForDevice(task: RenderTask, site: ZipSite, fileName: string) {
  if (task.device === 'gmail') {
    const account = await getGmailAccount(); // throws GmailNotConfigured -> recorded as a failed attempt
    try {
      const result = await renderGmailPreview(account, site, fileName);
      await recordGmailResult(true, null).catch(() => undefined);
      return result;
    } catch (error: any) {
      await recordGmailResult(false, error?.message || String(error)).catch(() => undefined);
      throw error;
    }
  }
  if (task.device === 'outlook') throw new Error('outlook renders on the Windows worker');
  return renderEmail(site, DEVICE_PROFILES[task.device]);
}

// One job cycle: ask for the todo list, then for each (email, device):
//   claim it (-> processing), render, report (-> ready) or report failure
//   (-> submitted for retry, or failed after the last attempt).
export async function runRenderPreviewsJob(): Promise<void> {
  let tasks: RenderTask[];
  try {
    tasks = (await getPreviewsToRender(SUPPORTED_DEVICES)).filter(t => SUPPORTED_DEVICES.includes(t.device));
  } catch (error: any) {
    console.error('[Render Previews] Could not fetch tasks:', error.message);
    return;
  }

  if (tasks.length === 0) return;
  console.log(`[Render Previews] ${tasks.length} preview(s) to render`);

  // Sources are shared across both devices of the same email
  const sources = new Map<string, Promise<Awaited<ReturnType<typeof getEmailSource>>>>();

  for (const task of tasks) {
    const label = `${task.emailId}/${task.device}`;
    try {
      const attempt = await beginPreviewRender(task.emailId, task.device);
      console.log(`[Render Previews] ${label}: attempt ${attempt} started`);
    } catch (error: any) {
      if (error instanceof ClaimRejected) {
        console.log(`[Render Previews] ${label}: skipped (${error.message})`);
      } else {
        console.error(`[Render Previews] ${label}: could not claim:`, error.message);
      }
      continue;
    }

    try {
      if (!sources.has(task.emailId)) sources.set(task.emailId, getEmailSource(task.emailId));
      const source = await sources.get(task.emailId)!;
      const site = buildZipSite(source.zip, source.htmlEntry);

      const started = Date.now();
      const result = await renderForDevice(task, site, source.fileName);
      await recordPreviewRendered({ emailId: task.emailId, device: task.device, png: result.png, width: result.width, height: result.height, engine: result.engine });
      console.log(`[Render Previews] ${label}: ready ${result.width}x${result.height} css px, ${result.png.length} bytes, ${Date.now() - started}ms (${result.engine})`);
    } catch (error: any) {
      const message = error?.message || String(error);
      console.error(`[Render Previews] ${label}: failed:`, message);
      try {
        await recordPreviewRenderFailed(task.emailId, task.device, message);
      } catch (recordError: any) {
        console.error(`[Render Previews] ${label}: could not record failure:`, recordError.message);
      }
    }
  }
}
