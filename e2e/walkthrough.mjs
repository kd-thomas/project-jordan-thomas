// Browser walk-through of the JORDAN app, run in CI on every push.
// A worker and a foreman use the real screens on a phone-sized browser:
// sign in, check in, report a hazard with a photo, answer an alert and a
// roll call, and use JORDAN with no signal. Every screen is checked for
// accessibility problems, script errors, and that JORDAN never tells anyone
// they are safe.
//
// Usage: node e2e/serve.mjs 8788 & node e2e/walkthrough.mjs
// CHROMIUM_PATH points at a Chromium binary if Playwright's own is not installed.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const BASE = process.env.BASE_URL || "http://127.0.0.1:8788";
const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const problems = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (text) => console.log("· " + text);

async function api(method, path, token, body) {
  const r = await fetch(BASE + "/api/v1" + path, { method, headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(method + " " + path + " → " + r.status + " " + JSON.stringify(data));
  return data;
}
const stamp = Date.now();
const register = async (name) => {
  const email = name.split(" ")[0].toLowerCase() + stamp + "@example.test";
  const r = await api("POST", "/auth/register", null, { name, email, password: "correct horse battery", acceptTerms: true });
  return { token: r.token, id: r.user.id, email, name };
};

// Company, jobsite, crew and an emergency action plan, set up through the API.
const foreman = await register("Andre Wallace");
await api("POST", "/companies", foreman.token, { name: "Buckeye Highway Services" });
const { company } = await api("GET", "/company", foreman.token);
const worker = await register("Rosa Kim");
await api("POST", "/companies/join", worker.token, { code: company.joinCode });
const { jobsite: site } = await api("POST", "/jobsites", foreman.token, { name: "SR-315 bridge deck repair", address: "SR-315 northbound, mile 3.1", latitude: 40.0021, longitude: -83.0305, assemblyPoint: "Gravel lot behind the north abutment" });
await api("POST", "/crews", foreman.token, { name: "Deck crew", jobsiteId: site.id, foremanUserId: foreman.id, memberIds: [worker.id] });
await api("POST", "/documents", foreman.token, { kind: "emergency_action_plan", jobsiteId: site.id, title: "Emergency action plan", body: "Move to the gravel lot behind the north abutment. Foreman runs roll call.", requiresAck: false });

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await context.addInitScript(() => { try { sessionStorage.setItem("jordan.launch", "1"); } catch {} });
const page = await context.newPage();
page.on("pageerror", (e) => problems.push("Script error: " + e.message));

async function check(name) {
  await wait(400);
  const text = await page.evaluate(() => document.body.innerText);
  if (/you are safe|you're safe|all clear/i.test(text)) problems.push(name + ": shows a 'safe' message");
  if (/Something went wrong/.test(text)) problems.push(name + ": shows 'Something went wrong'");
  await page.evaluate(axeSource);
  const violations = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa"] })).violations
    .filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => v.id + " (" + v.nodes.length + ")"));
  if (violations.length) problems.push(name + ": accessibility " + violations.join(", "));
}
const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForLoadState("networkidle").catch(() => {}); await wait(700); };
const heading = () => page.locator("h1").first().textContent();
const expect = async (condition, message) => { if (!(await condition)) problems.push(message); };

step("worker signs in");
await page.goto(BASE + "/#/signin");
await page.fill('input[name="email"]', worker.email);
await page.fill('input[name="password"]', "correct horse battery");
await page.click('button[type="submit"]');
await page.waitForFunction(() => location.hash === "#/home", null, { timeout: 10000 });
await wait(800);
await expect((await page.locator("main.view.home").count()) === 1, "Home did not open after sign-in");
await check("Home");

step("worker checks in");
await page.getByRole("button", { name: /Check in at/ }).click();
await wait(1200);
// Check-out lives in the shift card's fold-away section.
const fold = page.locator(".fold-toggle").first();
if (await fold.getAttribute("aria-expanded") !== "true") { await fold.click(); await wait(500); }
await expect(page.getByRole("button", { name: "Check out" }).isVisible(), "Check-in did not register");

step("worker reports a hazard with a photo");
await go("/report");
await check("Report a hazard");
await page.locator('label.choice', { hasText: "Barrier or traffic-control failure" }).click();
await page.fill('textarea[name="note"]', "Barrel line knocked down at the taper, lane 2");
await page.locator('input[type="file"][multiple]').setInputFiles("apps/worksite-link/icons/jordan-app-512.png");
await wait(1500);
await page.getByRole("button", { name: "Send report" }).click();
await page.waitForFunction(() => /^#\/hazards\/[a-f0-9-]{36}$/.test(location.hash), null, { timeout: 10000 });
await wait(2500);
const hazardId = (await page.evaluate(() => location.hash)).split("/").pop();
const files = await api("GET", "/attachments?entity=hazard&entityId=" + hazardId, foreman.token);
await expect(files.attachments.length === 1 && files.attachments[0].contentType === "image/jpeg", "The hazard photo did not arrive");
await check("Hazard detail");

step("foreman sends an alert; worker acknowledges it");
const alert = await api("POST", "/alerts", foreman.token, { jobsiteId: site.id, severity: "warning", title: "Wind gusts over 40 mph", body: "Secure signs and stay clear of the arrow board." });
await go("/alerts/" + alert.alertId);
// The alert takes over the screen until it is acknowledged.
const overlay = page.locator('[role="alertdialog"]');
await overlay.waitFor({ timeout: 8000 }).catch(() => {});
if (await overlay.isVisible()) await overlay.getByRole("button", { name: "I got this alert" }).click();
else await page.getByRole("button", { name: "I got this alert" }).first().click();
await wait(1200);
await check("Alert");
const acked = await api("GET", "/alerts/" + alert.alertId + "/receipts", foreman.token);
await expect(JSON.stringify(acked).includes('"acknowledgedAt":"'), "The alert acknowledgment did not reach the foreman");

step("foreman declares a drill; worker answers the roll call");
const emergency = await api("POST", "/emergencies", foreman.token, { jobsiteId: site.id, type: "vehicle_intrusion", drill: true });
await go("/emergency/" + emergency.emergency.id);
await check("Emergency");
await page.getByRole("button", { name: "I'm OK" }).click();
await wait(1200);
const roll = await api("GET", "/emergencies/" + emergency.emergency.id, foreman.token);
await expect(JSON.stringify(roll).includes('"status":"safe"'), "The roll-call answer did not reach the foreman");

step("emergency information and a hazard report with no signal");
await go("/emergency-info");
await page.evaluate(() => new Promise((r) => navigator.serviceWorker?.ready.then(() => r(), r) ?? r()));
await go("/home");
await wait(1500);
await context.setOffline(true);
await page.reload({ waitUntil: "domcontentloaded" });
await wait(2500);
await go("/emergency-info");
await expect(page.getByText("Move to the gravel lot").isVisible(), "The emergency plan did not open with no signal");
await check("Emergency info offline");
await go("/report");
await page.locator('label.choice', { hasText: "PPE" }).click();
await page.fill('textarea[name="note"]', "New hire without a class 3 vest");
await page.getByRole("button", { name: "Send report" }).click();
await wait(1500);
await context.setOffline(false);
await page.evaluate(() => window.dispatchEvent(new Event("online")));
await wait(4000);
const mine = await api("GET", "/hazards?mine=1", worker.token);
await expect(mine.hazards.some((h) => h.note.startsWith("New hire")), "The report saved with no signal was not sent once back online");

step("foreman screens");
await page.evaluate(() => { localStorage.clear(); });
await context.clearCookies();
const desk = await context.newPage();
desk.on("pageerror", (e) => problems.push("Script error (foreman): " + e.message));
await desk.addInitScript((token) => { localStorage.setItem("jordan.session", token); }, foreman.token);
await desk.goto(BASE + "/#/home");
await wait(1500);
for (const hash of ["/hazards/" + hazardId, "/emergency/" + emergency.emergency.id, "/sites/" + site.id + "/roster", "/checklists", "/insights"]) {
  await desk.evaluate((h) => { location.hash = h; }, hash);
  await wait(1200);
  const text = await desk.evaluate(() => document.body.innerText);
  if (/Something went wrong/.test(text)) problems.push("Foreman " + hash + ": shows 'Something went wrong'");
  if (/you are safe|you're safe|all clear/i.test(text)) problems.push("Foreman " + hash + ": shows a 'safe' message");
}

await browser.close();
if (problems.length) {
  console.error("\nWalk-through found problems:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log("\nWalk-through passed.");
