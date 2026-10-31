# Email Preview

Submit a zipped HTML email through the API and get back what it looks like on
an **iPhone 15 Pro** (rendered in WebKit, as Apple Mail does), a
**Samsung Galaxy S24** (rendered in Chromium, as Gmail on Android does), and,
on request, in **Gmail's web UI** (the email is really sent through a Gmail
account and screenshotted in Gmail) and in **classic Outlook for Windows**
(rendered by Outlook itself on a Windows VM), as PNGs at device resolution.

CQRS + Event Sourcing in the Adam Dymitruk / Martin Dilger event-modelling
style, same shape as `inventory-shopify` and `starter-sites`: a Next.js
backend owns the event store and exposes command and query endpoints; a
background processor polls a todo-list read model, does the work, and reports
back through commands. Live at https://email-preview.fusenv.com.

## How it flows

```mermaid
sequenceDiagram
    participant C as API client
    participant API as Backend (command/query API)
    participant ES as Event store (SQLite)
    participant P as Background processor (Playwright)

    C->>API: POST /api/commands/submit-email (X-API-Key, emailId, zip)
    API->>API: validate zip (one .html + images)
    API->>ES: EmailSubmitted (zip on the event)
    API-->>C: 201 status: iphone submitted, android submitted

    loop every 5 s
        P->>API: GET /api/queries/previews-to-render
        API-->>P: [{emailId, device: iphone}, {emailId, device: android}]
        P->>API: POST begin-preview-render (iphone)
        API->>ES: PreviewRenderStarted
        P->>API: GET email-source (zip)
        P->>P: WebKit, 393x852 @3x, full page
        P->>API: POST record-preview-rendered (PNG)
        API->>ES: PreviewRendered (PNG on the event)
        Note over P: same for android in Chromium, 360x780 @3x
    end

    C->>API: GET /api/queries/email-preview-status?emailId=
    API-->>C: iphone ready + downloadUrl, android processing
    C->>API: GET /api/previews/{emailId}/iphone
    API-->>C: image/png
```

Each device moves independently through `submitted → processing → ready`
(or `failed` after 5 attempts). The full event model is in
[docs/event-model.md](docs/event-model.md).

## Using the API

Ask the admin for an API key (see [Admin](#admin)). Every client request
carries it as `X-API-Key: ep_…` (or `Authorization: Bearer ep_…`).

### 1. Submit an email

Zip the email: exactly one `.html` file plus any images it references by
relative path (`<img src="images/hero.png">`). Hosted images (absolute
`https://` URLs) are fetched during rendering. Mint a UUID for the email; it
must be new to the system and is your idempotency key.

```bash
EMAIL_ID=$(uuidgen | tr A-Z a-z)
curl -sS https://email-preview.fusenv.com/api/commands/submit-email \
  -H "X-API-Key: $API_KEY" \
  -F "emailId=$EMAIL_ID" \
  -F "zip=@campaign.zip" \
  -F "devices=iphone,android,gmail,outlook"   # optional; default iphone,android
```

`devices` picks the previews: `iphone`, `android`, `gmail`, and `outlook`.
`outlook` is classic Outlook for Windows, the Word-engine renderer: a worker
on a Windows VM builds the message in Outlook through COM with the zip's
images embedded, sends it to the account's own address, opens the received
copy and captures the Outlook window (1366x900). See
[windows-processor/README.md](windows-processor/README.md). Gmail is
opt-in because it sends a real email: the processor mails the HTML (relative
images become inline attachments) from the configured Gmail account to
itself with a unique token in the subject, opens Gmail in a browser using
the admin's saved session, finds the message by that token, and screenshots
Gmail's rendering of it at 1280 px wide. It takes a minute or so longer than
the emulated devices.

Response `201`:

```json
{
  "emailId": "6f1c…",
  "status": "submitted",
  "fileName": "campaign.zip",
  "htmlEntry": "index.html",
  "submittedAt": 1761750000000,
  "previews": {
    "iphone":  { "device": "iphone",  "label": "iPhone 15 Pro",      "engine": "webkit",   "status": "submitted", "attempts": 0, "downloadUrl": null },
    "android": { "device": "android", "label": "Samsung Galaxy S24", "engine": "chromium", "status": "submitted", "attempts": 0, "downloadUrl": null }
  }
}
```

`409` means that `emailId` was already submitted; `400` explains what is
wrong with the zip (no HTML file, two HTML files without an `index.html`,
larger than 25 MB, unsafe paths).

### 2. Poll the status

```bash
curl -sS "https://email-preview.fusenv.com/api/queries/email-preview-status?emailId=$EMAIL_ID" \
  -H "X-API-Key: $API_KEY"
```

A few seconds later:

```json
{
  "emailId": "6f1c…",
  "status": "processing",
  "previews": {
    "iphone": {
      "device": "iphone", "label": "iPhone 15 Pro", "engine": "webkit",
      "status": "ready", "attempts": 1,
      "downloadUrl": "https://email-preview.fusenv.com/api/previews/6f1c…/iphone",
      "width": 393, "height": 1480, "renderedAt": 1761750004321
    },
    "android": {
      "device": "android", "label": "Samsung Galaxy S24", "engine": "chromium",
      "status": "processing", "attempts": 1, "downloadUrl": null
    }
  }
}
```

The overall `status` is `ready` once both devices are ready. A device that
fails five times reports `failed` with an `errorMessage`.

### 3. Download the assets

```bash
curl -sS -o iphone.png  -H "X-API-Key: $API_KEY" "https://email-preview.fusenv.com/api/previews/$EMAIL_ID/iphone"
curl -sS -o android.png -H "X-API-Key: $API_KEY" "https://email-preview.fusenv.com/api/previews/$EMAIL_ID/android"
```

PNG, `width × 3` pixels wide (1179 px for iPhone, 1080 px for Android), full
page height. A preview that is not ready yet answers `409` with its current
status. Add `?inline=1` to display instead of download.

`GET /api/queries/emails` lists everything your key has submitted.

## Admin

The admin signs in at https://email-preview.fusenv.com with an emailed
6-digit code (allow-list `ADMIN_EMAILS`, default `sean@besavvier.com`), then:

- **API keys**: create one per client with a description of what it is for;
  the key is shown once. Revoking takes effect immediately; the key stays
  listed with its description.
- **Submissions**: every email across all keys, per-device status, and the
  rendered previews.
- **Gmail**: the Gmail account behind `gmail` previews. Enter a dedicated
  Gmail address; a Google app password is optional (with it the test email
  is sent from the account to itself, without it the system sender delivers
  to it). Then sign that account in **on Server14's desktop**: run the
  devops workflow `gmail-login-email-preview.yml`, which opens Chromium on
  the Server14 screen, and sign in there within 15 minutes. The processor
  keeps using that profile, so the session is created on and never leaves
  the residential IP. The page shows the last successful Gmail preview and
  the last error; a sign-in error means it is time to run the workflow
  again. A storage-state upload remains as a fallback.

The admin token also works on the client endpoints (status, download, list)
for any email.

## Endpoints

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/api/auth/request-code` | anyone | Email a sign-in code to an admin address |
| POST | `/api/auth/verify-code` | anyone | Exchange the code for an admin JWT |
| GET/POST | `/api/admin/api-keys` | admin | List / create API keys |
| POST | `/api/admin/api-keys/{id}/revoke` | admin | Revoke a key |
| GET | `/api/admin/emails` | admin | All submissions |
| GET/PUT/DELETE | `/api/admin/gmail-account` | admin | Gmail account for `gmail` previews |
| POST | `/api/admin/gmail-account/session` | admin | Upload the Gmail browser session |
| POST | `/api/commands/submit-email` | client | Submit a zip (command) |
| GET | `/api/queries/email-preview-status?emailId=` | client, admin | Per-device status + links |
| GET | `/api/queries/emails` | client, admin | List submissions |
| GET | `/api/previews/{emailId}/{iphone\|android}` | client, admin | Download the PNG |
| GET | `/api/queries/previews-to-render?devices=` | processor | Todo list, filtered to the caller's devices |
| GET | `/api/queries/email-source?emailId=` | processor | The submitted zip |
| POST | `/api/commands/begin-preview-render` | processor | Claim a render |
| POST | `/api/commands/record-preview-rendered` | processor | Store the PNG |
| POST | `/api/commands/record-preview-render-failed` | processor | Record a failed attempt |
| GET | `/api/queries/gmail-account` | processor | Gmail credentials + session |
| POST | `/api/commands/record-gmail-result` | processor | Last Gmail round-trip outcome |
| GET | `/api/health` | anyone | Liveness + build commit |

Sample requests live in `http/` (IntelliJ / VS Code REST client format), and
`samples/sample-email.zip` is a ready-made submission.

## Processors

Two workers share one todo-list read model and claim only what they can
render (`/api/queries/previews-to-render?devices=`):

- `background-processor/` (Linux, Server14, native systemd service built
  from source by the deploy): `iphone`, `android`, `gmail`. Native rather
  than a container so the Gmail sign-in can happen in a real browser window
  on Server14's desktop; the service reuses that Chromium profile headless.
- `windows-processor/` (Windows VM on Server9): `outlook`. It authenticates
  with its own processor key (`BACKGROUND_PROCESSOR_API_KEYS_EXTRA` on the
  backend) and is built from source on the VM by its deploy workflow.

## Running locally

```bash
cd nextjs-app
npm install
cp .env.example .env     # set JWT_SECRET and BACKGROUND_PROCESSOR_API_KEY; leave SMTP_HOST unset
npm run dev              # http://localhost:3000; sign-in codes are logged to the console

cd ../background-processor
npm install
npx playwright install chromium webkit   # WebKit also needs: sudo npx playwright install-deps webkit
cp .env.example .env     # NEXTJS_API_KEY = the backend's BACKGROUND_PROCESSOR_API_KEY
npm run dev
```

If WebKit will not launch on your machine, run the processor in the
Playwright image instead (production runs it natively with
`npx playwright install-deps`, but the image is the quickest local fix):

```bash
docker run --rm --network host --ipc=host -v "$PWD/background-processor":/work -w /work \
  -e NEXTJS_API_URL=http://localhost:3000 -e NEXTJS_API_KEY=<key> \
  mcr.microsoft.com/playwright:v1.64.1-noble bash -c "npm run build && node dist/index.js"
```

Tests:

```bash
cd nextjs-app && npm run typecheck && npm test                    # domain, zip, auth (in-memory SQLite)
cd background-processor && npm run typecheck && npm test          # zip-site, devices
RENDER_TESTS=1 npx vitest run tests/render-email.test.ts          # real Chromium + WebKit renders
```

## Storage

- `data/system.db`: `api_keys` (hash, prefix, description, created/last
  used/revoked), `login_codes`, and `gmail_account` (address, app password,
  browser session, last result). The data directory is mode 700.
- `data/events.db`: the event store, `events(aggregate_id, event_type,
  event_data, payload_blob, timestamp, version)` with
  `UNIQUE(aggregate_id, version)` as the optimistic-concurrency check. The
  submitted zip rides on `EmailSubmitted`, each PNG on its `PreviewRendered`.

Read models are replays (no projection tables yet); list queries select
events without blobs, so polling stays cheap.

## Deployment

Pushing to `main` runs tests, builds `ghcr.io/8exgh/email-preview-backend`
and `ghcr.io/8exgh/email-preview-processor`, and dispatches the immutable
image digests to `8exgh/devops`, whose `deploy-email-preview.yml` runs on
Server14 (the OpenClaw box on a residential connection, runner label
`openclaw-dc`, so Gmail previews sign in and send from a home IP). Loopback
port 3121, data in `/opt/email-preview/data`, secrets generated on the first
deploy into `/opt/email-preview/data/app.env`. The backend is a container;
the processor is built from source into `/opt/email-preview/processor` and
runs as the `email-preview-processor` systemd service. The same dispatch also runs
`deploy-email-preview-windows.yml`, which builds and restarts the Outlook
worker on the Server9 Windows VM (runner `server9-email-preview`). The public hostname is served
by Server14's own Cloudflare tunnel (`configure-email-preview-cloudflare.yml`,
HTTP/2 transport because the residential path drops QUIC). See
`devops/Server14/email-preview/deploy.txt`.

## Tech

Next.js 16, React 19, TypeScript, better-sqlite3, zod, nodemailer (Gmail SMTP
for sign-in codes), Playwright 1.64 (Chromium + WebKit), Docker, GitHub
Actions → ghcr.io → self-hosted runner.
