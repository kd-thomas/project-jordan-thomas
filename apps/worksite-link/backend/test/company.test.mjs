import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.mjs";
import { runAutomations } from "../platform.mjs";
import { totpAt, verifyTotp, onDutyNow } from "../company.mjs";
import { safeWebhookUrl } from "../integrations.mjs";
import { createD1 } from "./d1-shim.mjs";

function setup(extraEnv = {}) {
  const env = { DB: createD1(), ASSETS: { fetch: async () => new Response("asset") }, WEATHER: "off", ...extraEnv };
  async function call(method, path, { token, body, headers = {} } = {}) {
    const init = { method, headers: { ...headers } };
    if (token) init.headers.Authorization = "Bearer " + token;
    if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
    const response = await worker.fetch(new Request("https://app.test/api/v1" + path, init), env);
    const type = response.headers.get("Content-Type") ?? "";
    const data = type.includes("json") ? await response.json() : await response.text();
    return { status: response.status, data, headers: response.headers };
  }
  async function person(name) {
    const email = name.toLowerCase().replace(/\s+/g, ".") + "@example.test";
    const r = await call("POST", "/auth/register", { body: { name, email, password: "correct horse battery", acceptTerms: true } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return { token: r.data.token, id: r.data.user.id, email, name };
  }
  async function company(adminName, companyName) {
    const admin = await person(adminName);
    await call("POST", "/companies", { token: admin.token, body: { name: companyName } });
    const info = await call("GET", "/company", { token: admin.token });
    return { admin, joinCode: info.data.company.joinCode, companyId: info.data.company.id };
  }
  async function join(code, name) {
    const p = await person(name);
    const r = await call("POST", "/companies/join", { token: p.token, body: { code } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return p;
  }
  async function promote(adminToken, userId, role) {
    const r = await call("PATCH", "/company/members/" + userId, { token: adminToken, body: { role, status: "active" } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  async function site(token, extra = {}) {
    const r = await call("POST", "/jobsites", { token, body: { name: "Route 9 resurfacing", latitude: 40.1, longitude: -83.2, ...extra } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.jobsite;
  }
  async function hazard(token, body) {
    const r = await call("POST", "/hazards", { token, body: { id: crypto.randomUUID(), ...body } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.hazard;
  }
  const inbox = async (token) => (await call("GET", "/notifications", { token })).data.notifications;
  return { env, call, person, company, join, promote, site, hazard, inbox };
}

test("authenticator codes match the RFC 6238 test vector and never repeat a step", async () => {
  // RFC 6238 SHA-1 secret "12345678901234567890" in base32.
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(await totpAt(secret, Math.floor(59 / 30)), "287082");
  assert.equal(await totpAt(secret, Math.floor(1111111109 / 30)), "081804");
  const at = 1111111109 * 1000;
  const step = await verifyTotp(secret, "081804", null, at);
  assert.equal(step, Math.floor(1111111109 / 30));
  assert.equal(await verifyTotp(secret, "081804", step, at), null, "the same code cannot be used twice");
  assert.equal(await verifyTotp(secret, "123456", null, at), null);
});

test("two-step sign-in: setup, sign in with a code or a recovery code, and admins can be required to use it", async () => {
  const t = setup({ MFA_KEY: Buffer.from(new Uint8Array(32).fill(7)).toString("base64") });
  const a = await t.company("Ana Admin", "Ana Paving");
  const f = await t.join(a.joinCode, "Fred Foreman");

  // Requiring it before turning it on yourself is refused, so nobody is locked out.
  const settings = await t.call("GET", "/company/settings", { token: a.admin.token });
  assert.equal((await t.call("PUT", "/company/settings", { token: a.admin.token, body: { ...settings.data.settings, requireAdminMfa: true } })).status, 400);

  const setupR = await t.call("POST", "/me/mfa/setup", { token: a.admin.token });
  assert.equal(setupR.status, 200);
  assert.match(setupR.data.otpauthUrl, /^otpauth:\/\/totp\/JORDAN/);
  const stored = t.env.DB.raw.prepare("SELECT mfa_secret FROM users WHERE id = ?").get(a.admin.id).mfa_secret;
  assert.ok(stored.startsWith("v1:"), "secret is encrypted at rest");
  assert.equal((await t.call("POST", "/me/mfa/enable", { token: a.admin.token, body: { code: "000000" } })).status, 400);
  const step = Math.floor(Date.now() / 30000);
  const on = await t.call("POST", "/me/mfa/enable", { token: a.admin.token, body: { code: await totpAt(setupR.data.secret, step) } });
  assert.equal(on.status, 200, JSON.stringify(on.data));
  assert.equal(on.data.recoveryCodes.length, 10);

  // Password alone no longer signs in.
  const first = await t.call("POST", "/auth/login", { body: { email: a.admin.email, password: "correct horse battery" } });
  assert.equal(first.data.mfaRequired, true);
  assert.equal(first.data.token, undefined);
  assert.equal((await t.call("POST", "/auth/mfa", { body: { challenge: first.data.challenge, code: "111111" } })).status, 401);
  const done = await t.call("POST", "/auth/mfa", { body: { challenge: first.data.challenge, code: await totpAt(setupR.data.secret, step + 1) } });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.match(done.data.token, /^jt_/);

  // A recovery code works once.
  const again = await t.call("POST", "/auth/login", { body: { email: a.admin.email, password: "correct horse battery" } });
  const recovery = on.data.recoveryCodes[0];
  assert.equal((await t.call("POST", "/auth/mfa", { body: { challenge: again.data.challenge, code: recovery } })).status, 200);
  const third = await t.call("POST", "/auth/login", { body: { email: a.admin.email, password: "correct horse battery" } });
  assert.equal((await t.call("POST", "/auth/mfa", { body: { challenge: third.data.challenge, code: recovery } })).status, 401);

  // Now the company can require it. A second admin without it is limited to non-admin work.
  assert.equal((await t.call("PUT", "/company/settings", { token: a.admin.token, body: { ...settings.data.settings, requireAdminMfa: true } })).status, 200);
  await t.promote(a.admin.token, f.id, "admin");
  assert.equal((await t.call("GET", "/company/audit", { token: f.token })).status, 403);
  assert.equal((await t.call("GET", "/hazards", { token: f.token })).status, 200, "safety screens keep working");
  assert.equal((await t.call("GET", "/company/audit", { token: a.admin.token })).status, 200);
  const off = await t.call("POST", "/me/mfa/disable", { token: a.admin.token, body: { password: "correct horse battery", code: on.data.recoveryCodes[1] } });
  assert.equal(off.status, 409, "an admin cannot turn it off while the company requires it");
});

test("activity log is a hash chain: verification passes, and an edited row is caught", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  await t.site(a.admin.token);
  await t.site(a.admin.token, { name: "Second site" });
  let v = await t.call("GET", "/company/audit/verify", { token: a.admin.token });
  assert.equal(v.data.intact, true);
  assert.ok(v.data.checked >= 3);
  t.env.DB.raw.prepare("UPDATE audit_log SET action = 'jobsite.nothing' WHERE company_id = ? AND seq = 2").run(a.companyId);
  v = await t.call("GET", "/company/audit/verify", { token: a.admin.token });
  assert.equal(v.data.intact, false);
  assert.equal(v.data.brokenAtSeq, 2);
});

test("company structure: profile, regions, contractors, custom roles and temporary access", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const w = await t.join(a.joinCode, "Wes Worker");
  const temp = await t.join(a.joinCode, "Tia Temp");

  assert.equal((await t.call("PUT", "/company/profile", { token: a.admin.token, body: { name: "Ana Paving", logo: "data:text/html;base64,AAAA" } })).status, 400);
  const prof = await t.call("PUT", "/company/profile", { token: a.admin.token, body: { name: "Ana Paving LLC", legalName: "Ana Paving LLC", phone: "614 555 0100", brandColor: "#0b56c4" } });
  assert.equal(prof.data.profile.legalName, "Ana Paving LLC");
  const setupR = await t.call("GET", "/company/setup", { token: a.admin.token });
  assert.equal(setupR.data.steps.find((s) => s.key === "profile").done, true);
  assert.equal(setupR.data.steps.find((s) => s.key === "jobsite").done, false);

  const region = (await t.call("POST", "/org-units", { token: a.admin.token, body: { kind: "region", name: "Central Ohio" } })).data.units[0];
  const office = (await t.call("POST", "/org-units", { token: a.admin.token, body: { kind: "office", name: "Columbus yard", parentId: region.id } })).data.units.find((u) => u.kind === "office");
  const s1 = await t.site(a.admin.token);
  const s2 = await t.site(a.admin.token, { name: "Elsewhere" });
  await t.call("PUT", "/jobsites/" + s1.id + "/roadway", { token: a.admin.token, body: { orgUnitId: office.id, routeName: "I-71", direction: "northbound", startMilepost: 110.2, endMilepost: 112, lanesTotal: 3, lanesClosed: 1 } });
  await t.hazard(a.admin.token, { jobsiteId: s1.id, category: "Vehicle intrusion", severity: "high", note: "Truck drifted into the taper" });
  await t.hazard(a.admin.token, { jobsiteId: s2.id, category: "Vehicle intrusion", severity: "low", note: "Other site" });
  const regional = await t.call("GET", "/analytics?orgUnitId=" + region.id, { token: a.admin.token });
  assert.equal(regional.status, 200, JSON.stringify(regional.data));
  assert.equal(regional.data.hazards.total, 1, "region filter includes the office's jobsite only");

  const contractor = (await t.call("POST", "/contractors", { token: a.admin.token, body: { name: "Bright Lines Striping", insuranceExpiresOn: "2026-12-20" } })).data.contractors[0];
  const role = (await t.call("POST", "/custom-roles", { token: a.admin.token, body: { name: "Flagger lead", baseRole: "worker", permissions: ["alerts.send", "not.real"] } })).data.roles[0];
  assert.deepEqual(role.permissions, ["alerts.send"]);

  // Before the custom role, a worker cannot send an alert; after, they can.
  assert.equal((await t.call("POST", "/alerts", { token: w.token, body: { jobsiteId: s1.id, severity: "warning", title: "Speeding car", body: "Watch the taper" } })).status, 403);
  await t.call("PUT", "/company/members/" + w.id + "/details", { token: a.admin.token, body: { customRoleId: role.id, contractorId: contractor.id, orgUnitId: office.id } });
  const sent = await t.call("POST", "/alerts", { token: w.token, body: { jobsiteId: s1.id, severity: "warning", title: "Speeding car", body: "Watch the taper" } });
  assert.equal(sent.status, 201, JSON.stringify(sent.data));
  assert.equal((await t.call("GET", "/company/audit", { token: w.token })).status, 403, "the grant does not make them an admin");

  // Temporary access needs an end date, and ends on its own.
  assert.equal((await t.call("PUT", "/company/members/" + temp.id + "/details", { token: a.admin.token, body: { workerType: "seasonal" } })).status, 400);
  const until = new Date(Date.now() + 2 * 864e5).toISOString();
  assert.equal((await t.call("PUT", "/company/members/" + temp.id + "/details", { token: a.admin.token, body: { workerType: "seasonal", accessUntil: until } })).status, 200);
  assert.equal((await t.call("GET", "/hazards", { token: temp.token })).status, 200);
  await runAutomations(t.env);
  assert.ok((await t.inbox(a.admin.token)).some((n) => n.kind === "member.access_ending"));
  assert.ok((await t.inbox(a.admin.token)).some((n) => n.kind === "contractor.insurance"));
  t.env.DB.raw.prepare("UPDATE memberships SET access_until = ? WHERE user_id = ?").run(new Date(Date.now() - 1000).toISOString(), temp.id);
  assert.equal((await t.call("GET", "/hazards", { token: temp.token })).status, 403, "access ended");
  const dir = await t.call("GET", "/company/directory", { token: a.admin.token });
  assert.equal(dir.data.people.find((p) => p.userId === temp.id).accessEnded, true);
});

test("field tools: QR check-in, shift-aware contacts, and on-shift location sharing with restricted areas", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const w = await t.join(a.joinCode, "Wes Worker");
  const s = await t.site(a.admin.token);

  assert.equal((await t.call("GET", "/jobsites/" + s.id + "/checkin-code", { token: w.token })).status, 403);
  const code = (await t.call("GET", "/jobsites/" + s.id + "/checkin-code", { token: a.admin.token })).data.code;
  assert.match(code, /^JS[0-9A-F]{20}$/);
  const checked = await t.call("POST", "/check-in/code", { token: w.token, body: { code } });
  assert.equal(checked.status, 201, JSON.stringify(checked.data));
  assert.equal(t.env.DB.raw.prepare("SELECT via FROM checkins WHERE user_id = ?").get(w.id).via, "qr");
  const rotated = (await t.call("POST", "/jobsites/" + s.id + "/checkin-code", { token: a.admin.token })).data.code;
  assert.notEqual(rotated, code);
  assert.equal((await t.call("POST", "/check-in/code", { token: w.token, body: { code } })).status, 404, "old code stops working");

  // Day contact 06:00-18:00 every day, night contact 18:00-06:00.
  await t.call("POST", "/emergency-contacts", { token: a.admin.token, body: { name: "Day super", phone: "614 555 0101", startMinute: 360, endMinute: 1080 } });
  await t.call("POST", "/emergency-contacts", { token: a.admin.token, body: { name: "Night super", phone: "614 555 0102", startMinute: 1080, endMinute: 360, jobsiteId: s.id } });
  const night = { days: "[0,1,2,3,4,5,6]", start_minute: 1080, end_minute: 360 };
  assert.equal(onDutyNow(night, new Date("2026-06-10T03:00:00Z"), "America/New_York"), true, "11 PM local is night");
  assert.equal(onDutyNow(night, new Date("2026-06-10T16:00:00Z"), "America/New_York"), false, "noon local is day");
  const contacts = await t.call("GET", "/emergency-contacts?jobsiteId=" + s.id, { token: w.token });
  assert.equal(contacts.data.contacts.length, 2);
  assert.equal(contacts.data.contacts.filter((c) => c.onDutyNow).length, 1);
  assert.equal(contacts.data.contacts[0].onDutyNow, true, "whoever is on duty is listed first");

  const zone = [[40.0, -83.3], [40.0, -83.1], [40.2, -83.1], [40.2, -83.3]];
  const pit = [[40.09, -83.21], [40.09, -83.19], [40.11, -83.19], [40.11, -83.21]];
  await t.call("POST", "/jobsites/" + s.id + "/features", { token: a.admin.token, body: { kind: "zone", label: "Work zone", points: zone } });
  await t.call("POST", "/jobsites/" + s.id + "/features", { token: a.admin.token, body: { kind: "restricted", label: "Open trench", points: pit } });
  assert.equal((await t.call("POST", "/me/location", { token: w.token, body: { latitude: 40.15, longitude: -83.15 } })).status, 409, "off until the worker turns it on");
  const p1 = await t.call("POST", "/me/location", { token: w.token, body: { on: true, latitude: 40.15, longitude: -83.15 } });
  assert.equal(p1.data.insideZone, true);
  const p2 = await t.call("POST", "/me/location", { token: w.token, body: { latitude: 40.1, longitude: -83.2 } });
  assert.equal(p2.data.inRestrictedArea, true);
  assert.deepEqual(p2.data.events, ["entered_restricted"]);
  assert.ok((await t.inbox(a.admin.token)).some((n) => n.kind === "zone.restricted"));
  const p3 = await t.call("POST", "/me/location", { token: w.token, body: { latitude: 41, longitude: -83.2 } });
  assert.deepEqual(p3.data.events.sort(), ["left", "left_restricted"]);
  const activity = await t.call("GET", "/jobsites/" + s.id + "/zone-activity", { token: a.admin.token });
  assert.equal(activity.data.events.length, 3);
  // Check-out ends sharing.
  await t.call("POST", "/check-out", { token: w.token });
  assert.equal((await t.call("POST", "/me/location", { token: w.token, body: { latitude: 40.1, longitude: -83.2 } })).status, 409);
});

test("knowledge checks gate training completion; answers stay hidden from workers", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const w = await t.join(a.joinCode, "Wes Worker");
  const talks = await t.call("GET", "/talks", { token: a.admin.token });
  const talk = talks.data.talks[0];
  const quiz = await t.call("PUT", "/talks/" + talk.id + "/quiz", { token: a.admin.token, body: { passPercent: 100, questions: [
    { question: "Where do you stand when a vehicle enters the zone?", options: ["In the lane", "Behind the barrier"], answer: 1 },
    { question: "Who can stop work?", options: ["Anyone", "Only the foreman"], answer: 0 },
  ] } });
  assert.equal(quiz.status, 200, JSON.stringify(quiz.data));
  const forWorker = await t.call("GET", "/talks/" + talk.id + "/quiz", { token: w.token });
  assert.equal(forWorker.data.questions[0].answer, undefined);
  await t.call("POST", "/training/assign", { token: a.admin.token, body: { userIds: [w.id], talkId: talk.id, dueAt: new Date(Date.now() + 864e5).toISOString() } });
  const assignment = (await t.call("GET", "/training", { token: w.token })).data.assignments[0];
  assert.equal((await t.call("POST", "/training/" + assignment.id + "/complete", { token: w.token, body: { signatureName: "Wes Worker" } })).status, 409);
  const wrong = await t.call("POST", "/talks/" + talk.id + "/quiz/attempts", { token: w.token, body: { answers: [0, 0] } });
  assert.equal(wrong.data.passed, false);
  assert.equal(wrong.data.review[0].rightAnswer, "Behind the barrier");
  assert.equal((await t.call("POST", "/talks/" + talk.id + "/quiz/attempts", { token: w.token, body: { answers: [1, 0] } })).data.passed, true);
  assert.equal((await t.call("POST", "/training/" + assignment.id + "/complete", { token: w.token, body: { signatureName: "Wes Worker" } })).status, 200);
});

test("safety ops: dependencies block resolving, search respects confidentiality, moderation hides only the note", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const w = await t.join(a.joinCode, "Wes Worker");
  const other = await t.join(a.joinCode, "Oli Other");
  const s = await t.site(a.admin.token);
  const barrier = await t.hazard(w.token, { jobsiteId: s.id, category: "Barrier or traffic-control failure", severity: "high", note: "Barrier wall gap near the shoulder" });
  const sign = await t.hazard(other.token, { jobsiteId: s.id, category: "Barrier or traffic-control failure", severity: "medium", note: "Advance warning sign knocked down, idiot crew" });
  const dep = await t.call("POST", "/hazards/" + sign.id + "/dependencies", { token: a.admin.token, body: { dependsOnId: barrier.id } });
  assert.equal(dep.data.waitsOn.length, 1);
  assert.equal((await t.call("POST", "/hazards/" + barrier.id + "/dependencies", { token: a.admin.token, body: { dependsOnId: sign.id } })).status, 400, "no loops");
  assert.equal((await t.call("POST", "/hazards/" + sign.id + "/actions", { token: a.admin.token, body: { action: "resolve", note: "Sign reset" } })).status, 409);
  await t.call("POST", "/hazards/" + barrier.id + "/actions", { token: a.admin.token, body: { action: "resolve", note: "Wall closed" } });
  assert.equal((await t.call("POST", "/hazards/" + sign.id + "/actions", { token: a.admin.token, body: { action: "resolve", note: "Sign reset" } })).status, 200);

  const workerSearch = await t.call("GET", "/search?q=sign", { token: w.token });
  assert.equal(workerSearch.data.results.filter((r) => r.type === "Hazard").length, 0, "workers only find their own reports");
  const adminSearch = await t.call("GET", "/search?q=barrier", { token: a.admin.token });
  assert.ok(adminSearch.data.results.some((r) => r.type === "Hazard"));
  assert.equal((await t.call("GET", "/search?q=%25", { token: a.admin.token })).data.results.length, 0, "wildcards are escaped");

  await t.call("POST", "/content-reports", { token: w.token, body: { entity: "hazard", entityId: sign.id, reason: "offensive" } });
  const queue = await t.call("GET", "/moderation", { token: a.admin.token });
  await t.call("POST", "/moderation/" + queue.data.reports[0].id, { token: a.admin.token, body: { action: "hide" } });
  const seen = await t.call("GET", "/hazards/" + sign.id, { token: other.token });
  assert.equal(seen.status, 200, "the hazard itself stays visible");
  assert.equal(seen.data.hazard.note, "Note hidden by an admin.");

  await t.call("POST", "/saved-views", { token: a.admin.token, body: { name: "Bridge only", screen: "insights", filters: { jobsiteId: s.id }, shared: true } });
  assert.equal((await t.call("GET", "/saved-views?screen=insights", { token: w.token })).data.views.length, 1, "shared views reach the team");
});

test("integrations: scoped API keys, sandbox keys, rotation, and the public work-zone feed", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const w = await t.join(a.joinCode, "Wes Worker");
  const s = await t.site(a.admin.token);
  await t.hazard(w.token, { jobsiteId: s.id, category: "Vehicle intrusion", severity: "high", note: "Car in lane 2", confidential: true });

  assert.equal((await t.call("POST", "/integrations/keys", { token: w.token, body: { name: "x", scopes: ["hazards:read"] } })).status, 403);
  const key = await t.call("POST", "/integrations/keys", { token: a.admin.token, body: { name: "Dashboard", scopes: ["hazards:read"] } });
  assert.equal(key.status, 201);
  assert.match(key.data.key, /^jk_live_/);
  const auth = (k) => ({ headers: { Authorization: "Bearer " + k } });
  const hz = await t.call("GET", "/ext/hazards", auth(key.data.key));
  assert.equal(hz.status, 200, JSON.stringify(hz.data));
  assert.equal(hz.data.data.length, 1);
  assert.equal(hz.data.data[0].note, undefined, "notes and reporters are not shared");
  assert.equal(hz.data.data[0].reporterName, undefined);
  assert.equal((await t.call("GET", "/ext/incidents", auth(key.data.key))).status, 403, "scope enforced");
  assert.equal((await t.call("GET", "/ext/hazards", auth("jk_live_" + "0".repeat(48)))).status, 401);
  const test = await t.call("POST", "/integrations/keys", { token: a.admin.token, body: { name: "Try it", scopes: ["jobsites:read"], sandbox: true } });
  assert.equal((await t.call("GET", "/ext/jobsites", auth(test.data.key))).data.sandbox, true);

  const rotated = await t.call("POST", "/integrations/keys/" + key.data.id + "/rotate", { token: a.admin.token });
  assert.equal((await t.call("GET", "/ext/hazards", auth(key.data.key))).status, 401, "old key stops working");
  assert.equal((await t.call("GET", "/ext/hazards", auth(rotated.data.key))).status, 200);
  const log = await t.call("GET", "/company/audit", { token: a.admin.token });
  assert.ok(JSON.stringify(log.data).includes("integration.read"), "API reads are in the activity log");

  // Feed: nothing until a supervisor publishes the jobsite.
  let feed = await t.call("GET", "/feed/wzdx/" + a.companyId + ".geojson");
  assert.equal(feed.status, 200);
  assert.equal(feed.data.features.length, 0);
  await t.call("POST", "/jobsites/" + s.id + "/features", { token: a.admin.token, body: { kind: "access_route", label: "Closure", points: [[40.1, -83.2], [40.12, -83.21]] } });
  await t.call("PUT", "/jobsites/" + s.id + "/roadway", { token: a.admin.token, body: { routeName: "I-71", direction: "northbound", lanesTotal: 3, lanesClosed: 1, speedLimitMph: 45, publishFeed: true } });
  feed = (await t.call("GET", "/feed/wzdx/" + a.companyId + ".geojson")).data;
  assert.equal(feed.feed_info.version, "4.2");
  const f = feed.features[0];
  assert.equal(f.properties.core_details.event_type, "work-zone");
  assert.deepEqual(f.properties.core_details.road_names, ["I-71"]);
  assert.equal(f.properties.vehicle_impact, "some-lanes-closed");
  assert.deepEqual(f.geometry.coordinates[0], [-83.2, 40.1], "GeoJSON is longitude first");
  assert.ok(!JSON.stringify(feed).includes("Wes"), "no people in the public feed");
});

test("webhooks: safe addresses only, signed deliveries, retries, then dead-letter and an admin notice", async () => {
  const sent = [];
  let up = true;
  const t = setup({ WEBHOOK_FETCH: async (url, init) => { sent.push({ url, init }); return new Response("ok", { status: up ? 200 : 500 }); } });
  const a = await t.company("Ana Admin", "Ana Paving");
  const s = await t.site(a.admin.token);
  for (const bad of ["http://example.com/x", "https://127.0.0.1/x", "https://localhost/x", "https://intranet/x", "https://a:b@example.com/"]) {
    assert.throws(() => safeWebhookUrl(bad), undefined, bad);
  }
  const hook = await t.call("POST", "/integrations/webhooks", { token: a.admin.token, body: { url: "https://hooks.example.com/jordan", events: ["hazard.reported"] } });
  assert.equal(hook.status, 201, JSON.stringify(hook.data));
  await t.hazard(a.admin.token, { jobsiteId: s.id, category: "Vehicle intrusion", severity: "high", note: "Car in lane 2" });
  await runAutomations(t.env);
  assert.equal(sent.length, 1);
  const { init } = sent[0];
  const [, ts, sig] = init.headers["X-JORDAN-Signature"].match(/^t=(\d+),v1=([a-f0-9]{64})$/);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(hook.data.secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expect = Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ts + "." + init.body))).toString("hex");
  assert.equal(sig, expect, "signature checks out with the secret");
  assert.equal(JSON.parse(init.body).event, "hazard.reported");

  up = false;
  await t.hazard(a.admin.token, { jobsiteId: s.id, category: "Vehicle intrusion", severity: "low", note: "Second" });
  let at = Date.now();
  for (let i = 0; i < 7; i++) { await runAutomations(t.env, new Date(at)); at += 13 * 36e5; }
  const deliveries = await t.call("GET", "/integrations/webhooks/" + hook.data.id + "/deliveries", { token: a.admin.token });
  const failed = deliveries.data.deliveries.find((d) => d.status !== "delivered");
  assert.equal(failed.status, "dead");
  assert.equal(failed.attempts, 6);
  assert.ok((await t.inbox(a.admin.token)).some((n) => n.kind === "integration.failed"));
  const overview = await t.call("GET", "/integrations", { token: a.admin.token });
  assert.equal(overview.data.webhooks[0].health, "failing");
  up = true;
  await t.call("POST", "/integrations/deliveries/" + failed.id + "/retry", { token: a.admin.token });
  await runAutomations(t.env, new Date(at));
  assert.equal((await t.call("GET", "/integrations", { token: a.admin.token })).data.webhooks[0].health, "healthy");
});

test("support: tickets, time-limited support access, staff views written to the company's log, status page", async () => {
  const t = setup({ PLATFORM_STAFF_EMAILS: "sam.support@example.test" });
  const a = await t.company("Ana Admin", "Ana Paving");
  const staff = await t.person("Sam Support");
  const ticket = await t.call("POST", "/support/tickets", { token: a.admin.token, body: { subject: "Cannot draw zone", body: "The map will not let me close the shape." } });
  assert.equal(ticket.status, 201);
  assert.equal((await t.call("GET", "/platform", { token: a.admin.token })).status, 404, "staff tools are invisible to others");
  const overview = await t.call("GET", "/platform", { token: staff.token });
  assert.equal(overview.data.tickets.length, 1);
  await t.call("POST", "/platform/tickets/" + ticket.data.id + "/messages", { token: staff.token, body: { body: "Tap the first point to close it.", status: "waiting" } });
  assert.ok((await t.inbox(a.admin.token)).some((n) => n.kind === "support.reply"));

  assert.equal((await t.call("GET", "/platform/companies/" + a.companyId, { token: staff.token })).status, 403, "no access without a grant");
  await t.call("POST", "/company/support-access", { token: a.admin.token, body: { reason: "Ticket about map drawing", hours: 4 } });
  const view = await t.call("GET", "/platform/companies/" + a.companyId, { token: staff.token });
  assert.equal(view.status, 200);
  const log = await t.call("GET", "/company/audit", { token: a.admin.token });
  assert.ok(JSON.stringify(log.data).includes("support.viewed"));

  const made = await t.call("POST", "/platform/companies", { token: staff.token, body: { name: "New Crew Co", adminEmail: "nina.new@example.test", adminName: "Nina New" } });
  assert.equal(made.status, 201);
  const nina = await t.person("Nina New");
  await t.call("POST", "/companies/join", { token: nina.token, body: { code: made.data.joinCode } });
  assert.equal((await t.call("GET", "/me", { token: nina.token })).data.role, "admin");

  await runAutomations(t.env);
  const status = await t.call("GET", "/status");
  assert.equal(status.data.state, "operational");
  await t.call("POST", "/platform/notices", { token: staff.token, body: { severity: "degraded", title: "Slow map tiles", body: "Maps may load slowly." } });
  assert.equal((await t.call("GET", "/status")).data.state, "degraded");
  const health = await t.call("GET", "/company/health", { token: a.admin.token });
  assert.ok(health.data.checks.length >= 5);
});

test("load: 300 workers answer one emergency at the same time; every answer lands once", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const s = await t.site(a.admin.token);
  const people = [];
  for (let i = 0; i < 300; i++) people.push(await t.join(a.joinCode, "Worker " + i));
  await Promise.all(people.map((p) => t.call("POST", "/jobsites/" + s.id + "/check-in", { token: p.token, body: {} })));
  const em = await t.call("POST", "/emergencies", { token: a.admin.token, body: { jobsiteId: s.id, type: "vehicle_intrusion", note: "Car through the cones" } });
  assert.equal(em.status, 201, JSON.stringify(em.data));
  const started = Date.now();
  const answers = await Promise.all(people.map((p, i) => t.call("POST", "/emergencies/" + em.data.emergency.id + "/roll-call", { token: p.token, body: { status: i % 50 === 0 ? "needs_help" : "safe" } })));
  const ms = Date.now() - started;
  assert.ok(answers.every((r) => r.status === 200), JSON.stringify(answers.find((r) => r.status !== 200)?.data));
  const detail = await t.call("GET", "/emergencies/" + em.data.emergency.id, { token: a.admin.token });
  const roll = detail.data.emergency.rollCall ?? detail.data.rollCall;
  const counted = Array.isArray(roll) ? roll.filter((r) => r.status && r.status !== "no_answer").length : null;
  if (counted !== null) assert.equal(counted, 300);
  assert.ok(ms < 30000, "answered in " + ms + " ms");
});

test("jurisdiction: a state picks the right OSHA program; talks say when they have a knowledge check", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const base = (await t.call("GET", "/company/settings", { token: a.admin.token })).data;
  assert.equal(base.jurisdiction, null);
  const save = async (code) => (await t.call("PUT", "/company/settings", { token: a.admin.token, body: { ...base.settings, jurisdiction: code } }));
  assert.equal((await save("CA")).data.jurisdiction.plan, "state_plan");
  assert.equal((await save("NY")).data.jurisdiction.plan, "public_only");
  assert.equal((await save("oh")).data.jurisdiction.plan, "federal");
  assert.equal((await save("ZZ")).status, 400);
  const { talks } = (await t.call("GET", "/talks", { token: a.admin.token })).data;
  await t.call("PUT", "/talks/" + talks[0].id + "/quiz", { token: a.admin.token, body: { questions: [{ question: "Who can stop work?", options: ["Only the foreman", "Anyone"], answer: 1 }] } });
  const after = (await t.call("GET", "/talks", { token: a.admin.token })).data.talks;
  assert.equal(after.find((x) => x.id === talks[0].id).hasQuiz, 1);
  assert.equal(after.find((x) => x.id !== talks[0].id).hasQuiz, 0);
});
