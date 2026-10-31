import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildZipSite } from './zip-site.js';
import { buildOutlookMessage, newPreviewToken, subjectFor } from './build-message.js';

// Renders one email in classic Outlook. The HTML and its inline images are
// written to a work directory, then scripts/render-outlook.ps1 drives Outlook
// through COM (create the message with cid: attachments, send it to the
// account itself and open the received copy, or open the compose window when
// there is no account) and captures the Outlook window to PNG.

export type OutlookMode = 'auto' | 'send' | 'compose';

export interface OutlookRenderResult {
  png: Buffer;
  width: number;
  height: number;
  engine: string;        // outlook-desktop (received view) | outlook-desktop-compose
  mode: 'send' | 'compose';
  outlookVersion?: string;
  token: string;
}

export interface OutlookRenderOptions {
  mode?: OutlookMode;
  timeoutSeconds?: number;     // how long to wait for the sent copy to arrive
  workRoot?: string;
  windowWidth?: number;
  windowHeight?: number;
}

const here = path.dirname(fileURLToPath(import.meta.url));
export const SCRIPT_PATH = path.resolve(here, '../../scripts/render-outlook.ps1');

export interface Manifest {
  subject: string;
  token: string;
  html: string;              // path to the html file
  attachments: Array<{ path: string; cid: string; filename: string }>;
}

// Writes the message to disk the way the PowerShell side expects it
export function stageMessage(zip: Buffer, htmlEntry: string, fileName: string, workDir: string, token = newPreviewToken()): Manifest {
  const site = buildZipSite(zip, htmlEntry);
  const message = buildOutlookMessage(site);
  fs.mkdirSync(path.join(workDir, 'att'), { recursive: true });
  const htmlPath = path.join(workDir, 'message.html');
  fs.writeFileSync(htmlPath, message.html, 'utf8');
  const attachments = message.attachments.map((a, index) => {
    const safe = a.filename.replace(/[^A-Za-z0-9._-]/g, '_');
    const file = path.join(workDir, 'att', `${index + 1}-${safe}`);
    fs.writeFileSync(file, a.content);
    return { path: file, cid: a.cid, filename: a.filename };
  });
  const manifest: Manifest = { subject: subjectFor(token, fileName), token, html: htmlPath, attachments };
  fs.writeFileSync(path.join(workDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

export function powershellExe(): string {
  const system = process.env.SystemRoot || 'C:\\Windows';
  return path.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

// A hung render usually means Outlook is sitting behind a modal dialog; the
// next attempt only stands a chance if that Outlook is gone.
export function killOutlook(): void {
  try {
    spawn('taskkill.exe', ['/F', '/IM', 'OUTLOOK.EXE'], { windowsHide: true, stdio: 'ignore' });
  } catch {
    // best effort
  }
}

export async function runPowerShell(args: string[], timeoutMs: number, script = SCRIPT_PATH): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(powershellExe(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], {
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      if (process.env.OUTLOOK_KILL_ON_TIMEOUT !== '0') killOutlook();
      reject(new Error(`render-outlook.ps1 did not finish within ${Math.round(timeoutMs / 1000)}s (Outlook was closed so the next attempt starts clean)`));
    }, timeoutMs);
    child.stdout.on('data', d => { stdout += d.toString(); });
    child.stderr.on('data', d => { stderr += d.toString(); });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => { clearTimeout(timer); resolve({ stdout, stderr, code }); });
  });
}

// The script prints one JSON object as its last stdout line
export function parseScriptResult(stdout: string): any {
  const lines = stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith('{')) {
      try {
        return JSON.parse(lines[i]);
      } catch {
        // keep looking
      }
    }
  }
  throw new Error(`render-outlook.ps1 produced no JSON result; output was: ${stdout.slice(-500)}`);
}

export async function renderOutlook(zip: Buffer, htmlEntry: string, fileName: string, emailId: string, options: OutlookRenderOptions = {}): Promise<OutlookRenderResult> {
  const mode = options.mode || (process.env.OUTLOOK_MODE as OutlookMode) || 'auto';
  const timeoutSeconds = options.timeoutSeconds ?? parseInt(process.env.OUTLOOK_TIMEOUT_SECONDS || '180', 10);
  const workRoot = options.workRoot || process.env.OUTLOOK_WORK_DIR || path.join(os.tmpdir(), 'email-preview-outlook');
  const workDir = path.join(workRoot, emailId);
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });

  try {
    const manifest = stageMessage(zip, htmlEntry, fileName, workDir);
    const outPath = path.join(workDir, 'outlook.png');
    const args = [
      '-Manifest', path.join(workDir, 'manifest.json'),
      '-Out', outPath,
      '-Mode', mode,
      '-TimeoutSeconds', String(timeoutSeconds),
      '-WindowWidth', String(options.windowWidth ?? parseInt(process.env.OUTLOOK_WINDOW_WIDTH || '1366', 10)),
      '-WindowHeight', String(options.windowHeight ?? parseInt(process.env.OUTLOOK_WINDOW_HEIGHT || '900', 10)),
      '-MaxWindowHeight', String(parseInt(process.env.OUTLOOK_MAX_WINDOW_HEIGHT || '6000', 10))
    ];
    const run = await runPowerShell(args, (timeoutSeconds + 90) * 1000);
    if (run.stderr.trim()) console.error(`[Outlook] ${run.stderr.trim().split(/\r?\n/).slice(-12).join(' | ')}`);
    if (run.code !== 0) {
      throw new Error(`render-outlook.ps1 exited with ${run.code}: ${(run.stderr || run.stdout).trim().split(/\r?\n/).slice(-3).join(' | ')}`);
    }
    const result = parseScriptResult(run.stdout);
    if (result.error) throw new Error(String(result.error));
    const png = fs.readFileSync(outPath);
    return {
      png,
      width: Number(result.width),
      height: Number(result.height),
      mode: result.mode === 'compose' ? 'compose' : 'send',
      engine: result.mode === 'compose' ? 'outlook-desktop-compose' : 'outlook-desktop',
      outlookVersion: result.outlookVersion,
      token: manifest.token
    };
  } finally {
    if (process.env.OUTLOOK_KEEP_WORK !== '1') fs.rmSync(workDir, { recursive: true, force: true });
  }
}

// Used by the deploy workflow: is Outlook automatable from this session?
export async function checkOutlook(): Promise<any> {
  const run = await runPowerShell(['-Check'], 150_000); // may have to start Outlook
  if (run.code !== 0) throw new Error(`Outlook check failed: ${(run.stderr || run.stdout).trim().slice(-500)}`);
  return parseScriptResult(run.stdout);
}
