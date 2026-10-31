# Event model

Event modelling in the Adam Dymitruk / Martin Dilger style: one timeline of
events per aggregate, read left to right, with the command that caused each
event above it and the read models that consume them below. Vertical slices
are the units of work; each slice is either command → event, event → read
model, or read model → automation → command.

The aggregate is **one submitted email**, identified by the UUID the API
client minted. Every event in the system belongs to one email.

```
 actor        API client          background processor (automation)                              API client / admin
 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 command   SubmitEmail      BeginPreviewRender      RecordPreviewRendered   RecordPreviewRenderFailed
              │               (emailId, device)       (device, png)           (device, error)
              ▼                    │                       │                        │
 events   EmailSubmitted ──► PreviewRenderStarted ──► PreviewRendered     PreviewRenderFailed
          {apiKeyId, zip}    {device, attempt n}      {device, w, h, png}  {device, attempt n, error}
              │                    │                       │                        │
 read     ┌───┴────────────────────┴───────────────────────┴────────────────────────┴───┐
 models   │ PreviewsToRender (todo list for the processor: (email, device) pairs that   │
          │   are "submitted", or "processing" for > 10 min, with attempts < 5)         │
          │ EmailPreviewStatus (per device: submitted | processing | ready | failed,    │
          │   plus the download URL once ready)                                         │
          │ Emails (list per API key / all for the admin)                               │
          └────────────────────────────────────────────────────────────────────────────┘
```

## Slices

| # | Slice | Trigger | Writes | Read by |
|---|-------|---------|--------|---------|
| 1 | Submit email | `POST /api/commands/submit-email` (client API key, multipart zip) | `EmailSubmitted` (zip on the event) | 2, 4, 5 |
| 2 | Pick up work | processor polls `GET /api/queries/previews-to-render` | – | – |
| 3 | Claim a render | `POST /api/commands/begin-preview-render` | `PreviewRenderStarted {device, attemptNumber}` | 4, 5 |
| 3a | Render succeeded | `POST /api/commands/record-preview-rendered` (multipart PNG) | `PreviewRendered {device, width, height, engine}` (PNG on the event) | 4, 5, 6 |
| 3b | Render failed | `POST /api/commands/record-preview-render-failed` | `PreviewRenderFailed {device, attemptNumber, error}` | 2, 4, 5 |
| 4 | Check status | `GET /api/queries/email-preview-status?emailId=` (client key or admin) | – | – |
| 5 | List | `GET /api/queries/emails`, `GET /api/admin/emails` | – | – |
| 6 | Download | `GET /api/previews/{emailId}/{device}` (client key or admin) | – | – |

## Per-device state machine

Each requested device (`iphone`, `android`, and `gmail` / `outlook` when
asked for in the `devices` field of the submission; `EmailSubmitted.devices` records the
list, older events without it mean iphone + android) moves independently:

```
            BeginPreviewRender                 RecordPreviewRendered
 submitted ───────────────────► processing ─────────────────────────► ready
     ▲                              │
     │   RecordPreviewRenderFailed  │  (attempt < 5)
     └──────────────────────────────┤
                                    │  (attempt = 5)
                                    ▼
                                  failed
```

A `processing` preview whose `PreviewRenderStarted` is older than
`STALE_RENDER_MS` (10 minutes) is presumed lost (the processor died
mid-render) and reappears in the todo list; the next claim records attempt
n+1. The whole email reports `ready` when both devices are ready, `failed`
when either has exhausted its attempts, `processing` once any work has
started, and `submitted` before that.

## Invariants enforced by the command handlers

- `SubmitEmail` refuses an `emailId` that already has events (409). The id is
  the client's idempotency key: retrying a submission is safe and tells the
  client the email is already in.
- `BeginPreviewRender` only succeeds on a renderable preview (submitted, or
  stale processing, with attempts left); a second processor racing for the
  same preview gets a 409 and moves on. The event store's
  `UNIQUE(aggregate_id, version)` constraint backs this up at the storage
  level.
- `RecordPreviewRendered` / `RecordPreviewRenderFailed` only succeed on a
  preview that is `processing`.
- The zip is validated at submission (one HTML file, no path traversal, size
  caps) so the processor never sees an archive it cannot render.

## Two processors, one queue

`previews-to-render` takes `?devices=`; the Linux processor asks for
iphone, android and gmail, the Windows worker for outlook. Claims still go
through `BeginPreviewRender`, so nothing changes in the event model when a
device moves between workers. Each worker has its own processor key.

## The gmail device

`gmail` follows the same events as the emulated devices; only the
processor's work differs. It sends the email from the configured Gmail
account to itself with a token (`epv…`) in the subject, opens Gmail in a
browser carrying the admin's uploaded session, searches for the token, opens
the message and screenshots it. A missing account or an expired session is a
normal `PreviewRenderFailed` (retried up to 5 times) and is also mirrored to
the admin Gmail page through `record-gmail-result`, which is settings
feedback, not a domain event.

## What is not event-sourced

API keys, admin sign-in codes, and the Gmail account settings are
infrastructure, not domain, and live in `system.db` like users do in the
reference apps. Revoking a key does not touch the emails it submitted; the
admin keeps seeing them.
