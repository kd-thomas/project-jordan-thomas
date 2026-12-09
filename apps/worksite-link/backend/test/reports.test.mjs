import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.mjs";
import { createD1 } from "./d1-shim.mjs";

function setup() {
  const env = { DB: createD1(), ASSETS: { fetch: async () => new Response("asset") }, WEATHER: "off" };
  async function call(method, path, { token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = "Bearer " + token;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await worker.fetch(new Request("https://app.test/api/v1" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    return { status: response.status, data: await response.json().catch(() => null) };
  }
  async function person(name) {
    const r = await call("POST", "/auth/register", { body: { name, email: name.replace(/\s/g, ".").toLowerCase() + "@example.test", password: "correct horse battery", acceptTerms: true } });
    return { token: r.data.token, id: r.data.user.id };
  }
  return { env, call, person };
}

async function company(t) {
  const admin = await t.person("Ana Admin");
  await t.call("POST", "/companies", { token: admin.token, body: { name: "Ana Paving" } });
  const code = (await t.call("GET", "/company", { token: admin.token })).data.company.joinCode;
  const w1 = await t.person("Wes Worker");
  await t.call("POST", "/companies/join", { token: w1.token, body: { code } });
  const w2 = await t.person("Oli Other");
  await t.call("POST", "/companies/join", { token: w2.token, body: { code } });
  const site = (await t.call("POST", "/jobsites", { token: admin.token, body: { name: "Route 9", latitude: 40.1, longitude: -83.2 } })).data.jobsite;
  const report = (who, extra = {}) => t.call("POST", "/hazards", { token: who.token, body: { id: crypto.randomUUID(), jobsiteId: site.id, category: "Barrier or traffic-control failure", severity: "medium", note: "Barrel line down", ...extra } });
  return { admin, w1, w2, site, report };
}

test("anonymous reports only when the company allows them, and no one can see who sent them", async () => {
  const t = setup();
  const c = await company(t);
  assert.equal((await t.call("GET", "/me", { token: c.w1.token })).data.companyOptions.allowAnonymousReports, false);
  assert.equal((await c.report(c.w1, { anonymous: true })).status, 403);

  const settings = (await t.call("GET", "/company/settings", { token: c.admin.token })).data.settings;
  assert.equal((await t.call("PUT", "/company/settings", { token: c.admin.token, body: { ...settings, allowAnonymousReports: true } })).status, 200);
  assert.equal((await t.call("GET", "/me", { token: c.w1.token })).data.companyOptions.allowAnonymousReports, true);

  const sent = await c.report(c.w1, { anonymous: true, severity: "high" });
  assert.equal(sent.status, 201);
  const row = t.env.DB.raw.prepare("SELECT reporter_user_id, anonymous FROM hazards WHERE id = ?").get(sent.data.hazard.id);
  assert.deepEqual({ ...row }, { reporter_user_id: null, anonymous: 1 });
  const events = t.env.DB.raw.prepare("SELECT user_id FROM hazard_events WHERE hazard_id = ?").all(sent.data.hazard.id);
  assert.ok(events.every((e) => e.user_id === null));
  const asAdmin = (await t.call("GET", "/hazards/" + sent.data.hazard.id, { token: c.admin.token })).data.hazard;
  assert.equal(asAdmin.reporterName, "Anonymous");
  assert.equal(asAdmin.anonymous, true);
  assert.ok(!JSON.stringify((await t.call("GET", "/hazards/" + sent.data.hazard.id, { token: c.admin.token })).data).includes("Wes"));
});

test("a second report of the same hazard is linked to the first, and supervisors can merge it", async () => {
  const t = setup();
  const c = await company(t);
  const first = (await c.report(c.w1, { latitude: 40.1000, longitude: -83.2000 })).data.hazard;
  // Far away on the same jobsite: a different hazard.
  const far = (await c.report(c.w2, { latitude: 40.1100, longitude: -83.2000 })).data.hazard;
  assert.equal(far.possibleDuplicateOf, null);
  // 30 m away, same kind: probably the same one.
  const similar = await t.call("GET", "/hazards/similar?jobsiteId=" + c.site.id + "&category=" + encodeURIComponent("Barrier or traffic-control failure") + "&latitude=40.1002&longitude=-83.2001", { token: c.w2.token });
  assert.deepEqual(similar.data.hazards.map((h) => h.id), [first.id]);
  const second = (await c.report(c.w2, { latitude: 40.1002, longitude: -83.2001 })).data.hazard;
  assert.equal(second.possibleDuplicateOf, first.id);
  const firstEvents = (await t.call("GET", "/hazards/" + first.id, { token: c.admin.token })).data.events;
  assert.ok(firstEvents.some((e) => e.type === "seen_again"));

  // "I see it too" instead of a second report.
  assert.equal((await t.call("POST", "/hazards/" + first.id + "/actions", { token: c.w2.token, body: { action: "seen_too" } })).status, 200);
  // Workers cannot merge; supervisors can.
  assert.equal((await t.call("POST", "/hazards/" + second.id + "/actions", { token: c.w1.token, body: { action: "duplicate", duplicateOf: first.id } })).status, 403);
  const merged = await t.call("POST", "/hazards/" + second.id + "/actions", { token: c.admin.token, body: { action: "duplicate", duplicateOf: first.id } });
  assert.equal(merged.data.hazard.duplicateOf, first.id);
  assert.equal(merged.data.hazard.status, "verified");
  const note = t.env.DB.raw.prepare("SELECT title FROM notifications WHERE user_id = ? AND kind = 'hazard.update'").get(c.w2.id);
  assert.match(note.title, /linked to an earlier one/);
  // A duplicate cannot be the original.
  assert.equal((await t.call("POST", "/hazards/" + far.id + "/actions", { token: c.admin.token, body: { action: "duplicate", duplicateOf: second.id } })).status, 400);
});

test("mentions in comments notify the people picked, only inside the company", async () => {
  const t = setup();
  const c = await company(t);
  const outsider = await t.person("Out Sider");
  const hz = (await c.report(c.w1)).data.hazard;
  const r = await t.call("POST", "/hazards/" + hz.id + "/actions", { token: c.w1.token, body: { action: "comment", note: "Can you check this?", mentions: [c.w2.id, outsider.id] } });
  assert.equal(r.status, 200);
  const notes = t.env.DB.raw.prepare("SELECT user_id, title FROM notifications WHERE kind = 'hazard.mention'").all();
  assert.deepEqual(notes.map((n) => n.user_id), [c.w2.id]);
  assert.match(notes[0].title, /Wes Worker mentioned you/);
});
