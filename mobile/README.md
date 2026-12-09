# JORDAN mobile app: build and release guide

The app lives in `apps/jordan` (screens) and `apps/worksite-link/backend` (the
Cloudflare Worker and database). This folder wraps it for the App Store and
Google Play with [Capacitor](https://capacitorjs.com). The same app also runs as
an installable web app at the service address.

## What is in this patch

- `apps/jordan/` the app: sign-in, companies and join codes, roles, jobsites,
  crews, check-in and roster, hazard reports with corrective actions, alerts
  with acknowledgments, emergencies with roll call, updates inbox, safety
  operations overview, offline outbox, English and Spanish, Road and Sunlight
  appearances, privacy policy, terms and support pages.
- Phase 2 workday screens (`apps/jordan/workday.js`): shifts and schedule,
  checklists and inspections, jobsite readiness, briefings and toolbox talks,
  training and certifications, incident records, stop-work, announcements,
  safety documents, work zone map drawing, weather, insights and exports,
  company settings and activity log. These screens are English only for now.
- `apps/worksite-link/backend/` API (`platform.mjs`, `workday.mjs`), migrations 0004 to 0006,
  automations on a 5-minute schedule, production config, and tests.
- `mobile/` Capacitor 8 project with `ios/` and `android/` ready to open in Xcode
  and Android Studio, icons and splash screens from the approved J mark.
- `docs/jordan-requirements-tracker.md` every requirement and its status.

## Run it on your computer (Codespaces works)

```sh
cd apps/worksite-link/backend
npx wrangler d1 migrations apply jordan-worksite-link-local --local
npx wrangler dev
# open http://localhost:8787  (old phone preview: http://localhost:8787/preview/)
node --test 'test/*.test.mjs'   # 38 API tests
```

## Setup steps before release, in order

1. **Cloudflare.** Add `projectjordanthomas.com` to your Cloudflare account if it
   is not there. Then:
   ```sh
   cd apps/worksite-link/backend
   npx wrangler d1 create jordan-production      # paste the id into wrangler.toml [env.production]
   npx wrangler d1 migrations apply jordan-production --env production --remote
   npx wrangler deploy --env production          # serves https://app.projectjordanthomas.com
   openssl rand -base64 32 | npx wrangler secret put MFA_KEY --env production
   ```
   `MFA_KEY` encrypts the secrets behind two-step sign-in. Set it before anyone
   turns two-step sign-in on, and never change it afterwards (people would have
   to set it up again). Do the same for staging with `jordan-staging` and
   `--env staging`. To deploy from GitHub instead, add the `CLOUDFLARE_API_TOKEN`
   and `CLOUDFLARE_ACCOUNT_ID` repository secrets and run the **JORDAN deploy**
   workflow (see `docs/operations.md`).
   Map tiles: OpenStreetMap's free tiles are not meant for production app
   traffic. Pick a tile provider (for example MapTiler or Stadia Maps) and swap
   the tile URL in `apps/jordan/app.js` and `apps/worksite-link/app.js`.
2. **Legal pages.** Fill every `[SETUP: ...]` blank in `apps/jordan/privacy.html`,
   `terms.html` and `support.html` (organization name, contact email, retention
   period, governing law), and have a lawyer review them.
3. **Apple.** Enroll in the Apple Developer Program as an organization (needs a
   D-U-N-S number, $99 a year). On a Mac: `cd mobile && npm install && npm run sync && npm run open:ios`.
   In Xcode set your Team, then add the *Push Notifications* capability.
   Face ID app lock, the camera (QR check-in) and speech (voice-to-text) already
   have their permission texts in `Info.plist`.
4. **Google.** Create a Google Play developer account as an organization ($25 once).
   Organization accounts skip the 12-tester, 14-day closed test that new
   personal accounts must run. `npm run open:android`, then
   *Build → Generate Signed App Bundle* and keep the upload key safe.
5. **Push alerts.** The server sender is built (`apps/worksite-link/backend/push.mjs`);
   it switches on by itself once these Worker secrets exist
   (`npx wrangler secret put NAME --env production`):
   - iPhone: in Apple Developer, *Keys → +*, tick *Apple Push Notifications service*,
     download the `.p8` file once. Set `APNS_KEY` (the file's contents),
     `APNS_KEY_ID` and `APNS_TEAM_ID`.
   - Android: create a Firebase project, add the Android app
     (`com.projectjordanthomas.jordan`), put `google-services.json` in
     `mobile/android/app/`, then *Project settings → Service accounts →
     Generate new private key* and set the whole JSON as `FCM_SERVICE_ACCOUNT`.
   Then set `PUSH_ENABLED = true` in `apps/worksite-link/config.js` and ship a
   build. In the app, *Me → Signed-in devices → Send a test notification*
   checks each phone. Until then alerts arrive only while the app is open, and
   the app says so. Apple requires HTTP/2 for push; if the test reports that
   Apple refused the connection, send iPhone pushes through Firebase instead
   (upload the same `.p8` key to Firebase).
6. **App links.** After signing exists, set Worker variables `APPLE_TEAM_ID` and
   `ANDROID_CERT_SHA256` so join links open in the app.
7. **Store listings.** Use `mobile/STORE.md` for copy, privacy answers and the
   reviewer account. Take screenshots from the production build.
8. **Testing before release.** TestFlight and a Play internal test on real
   phones, then a small pilot with one crew. Run `npm run check:ship`; it fails
   until steps 1, 2 and 5 are done.

## Updating the app

Change files in `apps/jordan`, then `cd mobile && npm run sync`. Web users get
changes as soon as you deploy the Worker. Store users get them in the next store
build, because the screens are bundled in the app.
