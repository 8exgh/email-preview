import {
  beginPreviewRender,
  ClaimRejected,
  getEmailSource,
  getOutlookTasks,
  recordPreviewRendered,
  recordPreviewRenderFailed
} from '../utils/api-client.js';
import { renderOutlook } from '../outlook/render-outlook.js';

// One job cycle: ask for outlook tasks, then for each one claim it
// (-> processing), render it in Outlook, report (-> ready) or report failure
// (-> submitted for retry, or failed after the last attempt).
export async function runRenderOutlookJob(): Promise<void> {
  let tasks;
  try {
    tasks = await getOutlookTasks();
  } catch (error: any) {
    console.error('[Outlook] Could not fetch tasks:', error.message);
    return;
  }
  if (tasks.length === 0) return;
  console.log(`[Outlook] ${tasks.length} preview(s) to render`);

  for (const task of tasks) {
    const label = `${task.emailId}/outlook`;
    try {
      const attempt = await beginPreviewRender(task.emailId, 'outlook');
      console.log(`[Outlook] ${label}: attempt ${attempt} started`);
    } catch (error: any) {
      if (error instanceof ClaimRejected) console.log(`[Outlook] ${label}: skipped (${error.message})`);
      else console.error(`[Outlook] ${label}: could not claim:`, error.message);
      continue;
    }

    try {
      const source = await getEmailSource(task.emailId);
      const started = Date.now();
      const result = await renderOutlook(source.zip, source.htmlEntry, source.fileName, task.emailId);
      await recordPreviewRendered({ emailId: task.emailId, device: 'outlook', png: result.png, width: result.width, height: result.height, engine: result.engine });
      console.log(`[Outlook] ${label}: ready ${result.width}x${result.height}, ${result.png.length} bytes, ${Date.now() - started}ms (${result.engine}${result.outlookVersion ? `, Outlook ${result.outlookVersion}` : ''})`);
    } catch (error: any) {
      const message = error?.message || String(error);
      console.error(`[Outlook] ${label}: failed:`, message);
      try {
        await recordPreviewRenderFailed(task.emailId, 'outlook', message);
      } catch (recordError: any) {
        console.error(`[Outlook] ${label}: could not record failure:`, recordError.message);
      }
    }
  }
}
