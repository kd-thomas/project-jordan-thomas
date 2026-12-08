// Release gate: fails while anything only Kay can supply is still missing.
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
  if (/\[KAY:/.test(read(page))) problems.push(page + " still has [KAY: ...] placeholders (contact email, legal entity, governing law).");
}
if (!existsSync(join(repo, "mobile/android/app/google-services.json"))) {
  problems.push("mobile/android/app/google-services.json is missing. Push alerts on Android need a Firebase project.");
}
if (/PUSH_ENABLED = false/.test(read("apps/worksite-link/config.js"))) {
  problems.push("PUSH_ENABLED is false in apps/worksite-link/config.js. Turn it on after push credentials exist.");
}

if (problems.length) {
  console.error("Not ready to ship:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log("Ship checks passed. Store review, device testing and the field pilot still apply.");
