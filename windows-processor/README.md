# Windows processor (Outlook previews)

A second background worker, for the Windows VM, that renders the `outlook`
device: classic Outlook for Windows, which lays email out with Word's engine
and therefore cannot run on Linux.

It polls the same backend as the Linux processor, asking only for outlook
tasks (`/api/queries/previews-to-render?devices=outlook`), claims each one
with `begin-preview-render`, renders it, and reports `record-preview-rendered`
or `record-preview-render-failed`.

## How a render works

1. The zip's HTML is rewritten so relative images become `cid:` references
   and the images are written next to it (`src/outlook/build-message.ts`).
2. `scripts/render-outlook.ps1` builds the message through Outlook's COM
   object model with those images as hidden inline attachments, then:
   - **send** (default when Outlook has an account): sends it to the
     account's own address, waits for the received copy, opens it. This is
     the reading view a recipient gets.
   - **compose** (no account, or `OUTLOOK_MODE=compose`): opens the unsent
     message's window. Same Word engine, but with the compose chrome.
3. The Outlook window starts at `OUTLOOK_WINDOW_WIDTH x OUTLOOK_WINDOW_HEIGHT`
   (1366x900), then grows until the whole message fits without scrolling
   (measured from Word's scroll bar and document position; capped at
   `OUTLOOK_MAX_WINDOW_HEIGHT`, 6000) and is captured with `PrintWindow`,
   which renders the parts of the window that lie off the physical screen.
   The message is deleted afterwards.

## Requirements on the VM

- Windows 10/11 with **classic Outlook** installed and a profile set up (open
  Outlook once by hand). The worker starts Outlook itself with
  `/profile <OUTLOOK_PROFILE>` (default `EmailPreview`) when it is not
  running, so it never waits on the "Choose Profile" prompt. An account is
  needed for the `send` mode.
- Node.js 20+ (the deploy installs it with winget if missing).
- An **interactive desktop session**: Outlook windows must exist on a screen.
  The GitHub runner must run as a logged-in process (`run.cmd`), not as a
  Windows service, and the worker runs as a logon scheduled task in that
  same session. Keep the VM logged in (auto-logon) and do not lock the screen
  with a password-protected screensaver.
- For hosted images to show in the `send` mode, add the account's own
  address to Outlook's Safe Senders, or turn off "Don't download pictures
  automatically" in Trust Center. Zipped images are embedded and always show.
- Outlook's Object Model Guard ("A program is trying to access email address
  information… Allow / Deny") blocks COM calls behind a modal dialog, which
  the worker only sees as a timeout. The deploy runs
  `scripts/trust-programmatic-access.ps1`, which sets the per-user Outlook
  security policy keys to approve programmatic access automatically; run it
  by hand once if you set the VM up manually. On a timeout the worker kills
  OUTLOOK.EXE so the next attempt starts without the dialog.

## Running by hand

```powershell
cd C:\email-preview\windows-processor
npm ci; npm run build
node dist\index.js --check          # prints Outlook version, account, session
node dist\index.js                  # worker loop
```

`.env` (see `.env.example`) holds `NEXTJS_API_URL` and this worker's
`NEXTJS_API_KEY`, which must be one of the backend's
`BACKGROUND_PROCESSOR_API_KEYS_EXTRA`.
