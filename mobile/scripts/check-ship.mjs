// Release gate: fails while a setup step that only the project owner can do is still missing.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => (existsSync(join(repo, p)) ? readFileSync(join(repo, p), "utf8") : "");
const problems = [];

if (read("apps/worksite-link/backend/wrangler.toml").includes("00000000-0000-4000-8000-000000000001") && read("apps/worksite-link/backend/wrangler.toml").includes("REPLACE_WITH_PRODUCTION_D1_ID")) {
  problems.push("wrangler.toml [env.production] still has REPLACE_WITH_PRODUCTION_D1_ID. Create the production database and paste its id.");
}
for (const page of ["apps/jordan/privacy.html", "apps/jordan/terms.html", "apps/jordan/support.html"]) {
  if (/\[SETUP:/.test(read(page))) problems.push(page + " still has [SETUP: ...] placeholders (contact email, legal entity, governing law).");
}
if (!existsSync(join(repo, "mobile/android/app/google-services.json"))) {
  problems.push("mobile/android/app/google-services.json is missing. Push alerts on Android need a Firebase project.");
}
if (/PUSH_ENABLED = false/.test(read("apps/worksite-link/config.js"))) {
  problems.push("PUSH_ENABLED is false in apps/worksite-link/config.js. Turn it on after push credentials exist.");
}
if (!/^\[\[env\.production\.r2_buckets\]\]/m.test(read("apps/worksite-link/backend/wrangler.toml"))) {
  problems.push("Photo storage is off: run npx wrangler r2 bucket create jordan-files, then remove the # from the [[env.production.r2_buckets]] lines in wrangler.toml.");
}

// Secrets live in Cloudflare, not in the repo, so they can only be listed here.
const reminders = [
  "Set the MFA_KEY secret (32 random bytes, base64): npx wrangler secret put MFA_KEY --env production. Without it authenticator secrets are stored unencrypted.",
  "Push secrets: APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID (iPhone) and FCM_SERVICE_ACCOUNT (Android). See mobile/README.md step 5.",
  "Optional: PLATFORM_STAFF_EMAILS for the JORDAN staff portal.",
  "Email (password reset, invitations, weekly summary): EMAIL_FROM plus RESEND_API_KEY or POSTMARK_TOKEN. Without it, password resets go through your company admin.",
  "Optional texts (invitations, emergency alerts nobody answered): TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM. Register the number for business texting (A2P 10DLC) first.",
  "Optional: SCAN_URL and SCAN_TOKEN for a virus scanner that checks uploaded files.",
];

if (problems.length) {
  console.error("Not ready to ship:\n- " + problems.join("\n- "));
  console.error("Also check:\n- " + reminders.join("\n- "));
  process.exit(1);
}
console.log("Also check:\n- " + reminders.join("\n- "));
console.log("Ship checks passed. Store review, device testing and the field pilot still apply.");
