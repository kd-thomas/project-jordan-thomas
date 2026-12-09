# Running the JORDAN service

How the JORDAN service is deployed, watched, backed up and recovered, and
what to do when something goes wrong. Written for whoever is on call.

The most important rule: **JORDAN is never the only way crews hear about
danger.** If JORDAN is down, crews use radios, phone calls, air horns and
their site emergency procedures. Every procedure below assumes that.

## What runs where

| Part | Where | Notes |
|---|---|---|
| API and web app | Cloudflare Worker `jordan` (production), `jordan-staging` (staging) | `apps/worksite-link/backend/worker.mjs` |
| Database | Cloudflare D1 `jordan-production`, `jordan-staging` | Migrations in `apps/worksite-link/backend/migrations` |
| Scheduled jobs | Worker cron, every 5 minutes | Escalations, reminders, weather, webhooks, retries, clean-up |
| iOS and Android apps | App Store and Google Play | Capacitor shell in `mobile/`, app files in `apps/jordan` |
| Photos and files | Cloudflare R2 (`backend/files.mjs`), optional virus scanner (`SCAN_URL`, `SCAN_TOKEN`) | Off until the `jordan-files` bucket exists and its binding is uncommented in `wrangler.toml`; photos wait on the phone until then |
| Email and texts | Resend or Postmark (email), Twilio (texts) via `backend/messaging.mjs` | Off until `EMAIL_FROM` plus `RESEND_API_KEY` or `POSTMARK_TOKEN`, and `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` are set. Used for password reset, invitations, texts to people who have not answered an emergency alert (company setting), and the weekly summary |
| Push | Apple Push Notification service and Firebase Cloud Messaging (`backend/push.mjs`) | Off until `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID` and/or `FCM_SERVICE_ACCOUNT` are set (see `mobile/README.md`) |

Secrets (set with `npx wrangler secret put NAME --env production`):
`MFA_KEY` (32 random bytes, base64; encrypts authenticator secrets),
push credentials, and optionally `PLATFORM_STAFF_EMAILS`.

## Releasing

1. Tests run on every push (`.github/workflows/jordan-tests.yml`), along
   with a weekly check for known vulnerable packages. Dependabot opens
   update requests weekly.
2. Deploy to **staging** first: GitHub, Actions, **JORDAN deploy**, Run
   workflow, `staging`. It runs the tests, applies database migrations and
   deploys.
3. Try the main flows on staging with a phone: sign in, check in, report a
   hazard, send a drill alert, answer roll call, close the drill.
4. Run the same workflow with `production`. It checks
   `/api/v1/health` afterwards.
5. For the phone apps: bump the version, `npm run sync` in `mobile/`, build
   in Xcode and Android Studio, and submit. Bump `CACHE` in
   `apps/worksite-link/sw.js` so web users get the new files.

Migrations only add tables and columns. Never ship a migration that drops
or renames something the previous release still reads; do it in two
releases.

## Watching the service

- **Service status page** (`/#/status` in the app, `/api/v1/status`):
  running normally, slow, or outage, and whether the scheduled jobs ran in
  the last 15 minutes. It never describes jobsite conditions.
- **System health** (admins, Work, System health): scheduled jobs, push
  setup, weather updates, alert delivery and confirmation rates for the
  last 7 days, webhook health, service errors and slow requests.
- **JORDAN staff portal** (`/#/platform`, staff only): every company,
  open support tickets, service notices, recent service events and jobs
  that gave up.
- **Cloudflare**: Workers Logs and metrics are on (`observability` in
  `wrangler.toml`). D1 shows query counts, rows read and slow queries.

Every API error and every request slower than 1.5 seconds is recorded as a
service event (kept 30 days). Every scheduled run records how long it took
and what it did.

### What to alert on

Set Cloudflare notifications (or an outside uptime monitor on
`/api/v1/health` and `/api/v1/status`) for:

- `/api/v1/health` failing for 2 minutes.
- `/api/v1/status` showing `automationsLate: true` (escalations and
  missing-check-in reminders depend on the 5-minute runner).
- Worker error rate above 1% for 5 minutes.

## Backups and disaster recovery

D1 keeps a continuous history of the database (Time Travel): 30 days on
the Workers Paid plan, 7 days on Workers Free. Production should be on a
paid plan.

- **Restore to a point in time** (for example after a bad migration):
  `npx wrangler d1 time-travel info jordan-production --timestamp="2026-12-08T14:00:00Z"`
  shows the bookmark for that moment, then
  `npx wrangler d1 time-travel restore jordan-production --timestamp=<Unix time>`
  restores it. Restoring overwrites the database and prints a bookmark you
  can use to undo it. First post a service notice and export the current
  state (`npx wrangler d1 export jordan-production --remote --output=before-restore.sql`).
- **Weekly off-site copy**: `npx wrangler d1 export jordan-production --remote --output=jordan-YYYY-MM-DD.sql`
  and keep it in encrypted storage owned by the project, for at least 90
  days.
- **Recovery targets**: data loss at most 5 minutes (point-in-time
  restore); service back within 4 hours.
- **Rebuilding from nothing**: create a new D1 database, apply the
  migrations, import the latest export, put its id in `wrangler.toml`,
  deploy, and set the secrets again.
- Test a restore into staging every quarter and write down how long it
  took.

Phones keep a copy of what they last loaded and an outbox of reports,
check-ins and roll-call answers, so crews can keep recording during an
outage. Those items send when the service is back.

## When something goes wrong

### Severity

| Level | Example | Response |
|---|---|---|
| 1 | Alerts or roll call not reaching phones; app down for everyone | Start now, any hour |
| 2 | One feature broken (weather, exports, webhooks); slow for everyone | Same day |
| 3 | Cosmetic, one company, a workaround exists | Next working day |

### Steps

1. **Post a service notice** in the staff portal (Outage or Slow) so every
   company sees a banner. Say plainly what is affected and remind crews to
   use radios and site procedures.
2. **Find the cause**: System health, the staff portal's service events,
   Cloudflare Workers Logs, and the last deploy.
3. **Fix or roll back**: Cloudflare, Workers, `jordan`, Deployments,
   roll back to the previous version. If data was damaged, see Backups.
4. **Check delivery**: after recovery, confirm the runner ran (status
   page), outboxes drained and webhooks retried.
5. **End the notice** and write a short review within 5 working days: what
   happened, who was affected, how long, why, and what changes.
6. **If personal data may have been exposed**, tell affected companies
   without delay and follow the privacy policy and the law that applies.

### Support access

JORDAN staff can see a company's summary only while that company's admin
has allowed it (Work, Support access), for up to 3 days. Every look is in
that company's activity log. Never ask a customer for their password.

## Load

The test suite includes 300 workers answering one emergency roll call at
the same time; every answer must land exactly once. Before a large
customer goes live, run the same scenario against staging and watch D1
metrics. Real-world performance on job sites still needs field validation.
