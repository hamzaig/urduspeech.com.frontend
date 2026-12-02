# UrduSpeech creator app

UrduSpeech's AI creator application, served in production at https://urduspeech.com by the Vercel project `urduspeech-com-frontend` from `main`. The legacy human-service website was retired on 2 December 2026; its code survives only in Git history.

## Run

Node 22 or newer (CI uses Node 24). `npm ci`, then `npm run dev`. Copy `.env.example` to `.env.local` only when connecting a deployed backend. Provider, Stripe, AWS and email credentials do not belong in this project.

`npm run typecheck`, `npm test`, `npm run build` verify the app. Tests cover the fixed-origin session bridge, CSRF origin checks, cookie handling, metadata limits, byte-verified multipart recovery, private deletion receipts and direct-download grants.

## Analytics and frontend diagnostics

Set `NEXT_PUBLIC_POSTHOG_KEY` to the UrduSpeech public project token and `NEXT_PUBLIC_POSTHOG_HOST` to its regional ingest origin (`https://us.i.posthog.com` or `https://eu.i.posthog.com`; production uses US). Rebuild the frontend after changing these values. Only those two origins are accepted, and the Content-Security-Policy allows exactly the configured one.

`lib/product-analytics.ts` loads PostHog product analytics: pageviews, page leaves and the named `trackEvent` events (signup, upload, checkout, manual payment, caption generation). Autocapture, session recording, surveys and remote script loading are off, so form values and transcript text are never sent. Admin, deletion, password-reset, email-verification, internal-auth and API pages send nothing. Captured URLs keep only `utm_*` parameters. Browsers with Do Not Track or Global Privacy Control are not tracked.

In PostHog **Logs**, filter by `service.name = urduspeech-frontend`, then by `project_id` or `upload_id`. An `upload.failed` record contains the stage, confirmed part count and available HTTP status. At the storage stage, `storage_no_response` means the browser received no HTTP response. `upload.page_left` records a page exit during a transfer. A browser that closes abruptly may leave only its start record. Check S3 part receipts for the last confirmed transfer.

## Application

- `/studio`: real project list and usage; honest loading/error/empty states.
- `/studio/new`: output choices, saved defaults, direct S3 multipart upload, rights confirmation.
- `/studio/projects/:id`: processing, versioned cue text/timing changes, correction review, text/subtitle exports, video renders, local media timing preview, deletion.
- `/studio/settings`: saved output/correction/render defaults and account deletion.
- `/studio/billing`: live PKR plan catalog and provider-gated card/manual payment flows.
- `/admin`: operator dashboard for account activity, users, contact messages, render feedback, payments, compute accounts and private settings. Existing `/studio/admin` bookmarks open their corresponding dashboard sections.
- `/deletion-status`: private deletion receipt checks and account-bound retries after sign-out.
- `/auth/:mode`: register, sign in, email verification, password recovery/reset. Root `/verify-email` and `/reset-password` routes match backend email URLs.

The same-origin API bridge fixes the upstream origin and exposes reviewed methods/paths generated from the backend OpenAPI contract, including an explicit allowlist of owner admin endpoints. Webhooks, internal auth, health, unreviewed admin endpoints and the direct file stream are excluded. Browser sessions use the backend's Secure HttpOnly opaque cookie. Unsafe requests require the canonical APP_ORIGIN. Previews on another origin intentionally cannot mutate production sessions/accounts; use a separate environment when testing a different origin.

Large downloads mint a short-lived one-time grant through the bridge, then submit a native form POST directly to the fixed backend. Its bearer stays in the POST body and file bytes bypass Vercel. The backend retains authority over session validity, ownership and deletion during streaming. Upload recovery reuses a completed part only when local byte hashes, stored receipts and remote part identity agree; another device safely reuploads parts it cannot verify.

## Production status

Production is live. Merging to `main` deploys the frontend through the Vercel Git integration. The backend (`BACKEND_ORIGIN`) is released separately through its protected Hetzner workflow; its public `GET /v1/health` endpoint is meant for external uptime monitoring.

Owner checks still open: a full upload, edit, export and MP4 render on a real desktop and a real phone, review of the admin sections, reconciliation of the first genuine Stripe purchase, approval of a real manual payment after the funds arrive, and checking representative Urdu, Roman Urdu and bilingual output against human-checked transcripts. The server retains authority over timing QA, retention, availability, minutes and payment activation. No demo projects, fake balances or simulated transcription are used in the application.

Caption style examples are approximate. Video rendering remains the authority for exact font/layout. Urdu font is copied with its SIL OFL license in `public/fonts`.
