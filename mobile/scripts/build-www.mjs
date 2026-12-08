// Copies the JORDAN web app into www/ for the iOS and Android shells.
// Paths mirror what the Cloudflare worker serves, so pages work unchanged.
import { cpSync, mkdirSync, rmSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const mobile = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = join(mobile, "..");
const www = join(mobile, "www");
rmSync(www, { recursive: true, force: true });

const copy = (from, to = from) => {
  mkdirSync(dirname(join(www, to)), { recursive: true });
  cpSync(join(repo, from), join(www, to), { recursive: true });
};

copy("apps/jordan");
copyFileSync(join(repo, "apps/jordan/index.html"), join(www, "index.html"));
for (const file of ["config.js", "field-theme.css", "manifest.webmanifest", "styles.css", "app.js", "crew.js", "crew.html", "index.html"]) {
  copy("apps/worksite-link/" + file);
}
copy("apps/worksite-link/icons");
copy("apps/worksite-link/vendor");
// Worksite Link pages, opened by file name inside the app (see config.js).
copy("apps/worksite-link/index.html", "worksite/editor.html");
for (const file of ["crew.html", "styles.css", "app.js", "crew.js"]) copy("apps/worksite-link/" + file, "worksite/" + file);
console.log("Built", www);
