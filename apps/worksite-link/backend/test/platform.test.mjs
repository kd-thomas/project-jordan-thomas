import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.mjs";
import { createD1 } from "./d1-shim.mjs";

function setup() {
  const env = {
    DB: createD1(),
    ASSETS: { fetch: async (request) => new Response("asset " + new URL(request.url).pathname) },
  };
  async function call(method, path, { token, body, headers = {} } = {}) {
    const init = { method, headers: { ...headers } };
    if (token) init.headers.Authorization = "Bearer " + token;
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const response = await worker.fetch(new Request("https://app.test" + path, init), env);
    const data = await response.json().catch(() => null);
    return { status: response.status, data, headers: response.headers };
  }
  async function person(name, extra = {}) {
    const email = name.toLowerCase().replace(/\s+/g, ".") + "@example.test";
    const { status, data } = await call("POST", "/api/v1/auth/register", {
      body: { name, email, password: "correct horse battery", acceptTerms: true, ...extra },
    });
    assert.equal(status, 201, JSON.stringify(data));
    return { token: data.token, id: data.user.id, email };
  }
  return { env, call, person };
}

async function company(t, adminName, companyName) {
  const admin = await t.person(adminName);
  const created = await t.call("POST", "/api/v1/companies", { token: admin.token, body: { name: companyName } });
  assert.equal(created.status, 201);
  const info = await t.call("GET", "/api/v1/company", { token: admin.token });
  return { admin, companyId: created.data.companyId, joinCode: info.data.company.joinCode };
}

async function join(t, code, name) {
  const p = await t.person(name);
  const joined = await t.call("POST", "/api/v1/companies/join", { token: p.token, body: { code } });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  return p;
}

async function site(t, token, name = "Route 9 resurfacing") {
  const r = await t.call("POST", "/api/v1/jobsites", {
    token, body: { name, latitude: 40.1, longitude: -83.2, assemblyPoint: "North gate trailer" },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.jobsite;
}

test("accounts: register, sign in, wrong password, terms required", async () => {
  const t = setup();
  const p = await t.person("Ana Reyes");
  assert.equal((await t.call("POST", "/api/v1/auth/login", { body: { email: p.email, password: "nope" } })).status, 401);
  const ok = await t.call("POST", "/api/v1/auth/login", { body: { email: p.email.toUpperCase(), password: "correct horse battery" } });
  assert.equal(ok.status, 200);
  assert.match(ok.data.token, /^jt_[a-f0-9]{64}$/);
  const noTerms = await t.call("POST", "/api/v1/auth/register", {
    body: { name: "X", email: "x@example.test", password: "correct horse battery" },
  });
  assert.equal(noTerms.status, 400);
  const dup = await t.call("POST", "/api/v1/auth/register", {
    body: { name: "Ana", email: p.email, password: "correct horse battery", acceptTerms: true },
  });
  assert.equal(dup.status, 409);
  assert.equal((await t.call("GET", "/api/v1/me")).status, 401);
});

test("sessions can be listed and revoked, and sign-out ends the session", async () => {
  const t = setup();
  const p = await t.person("Ben Ortiz");
  const second = await t.call("POST", "/api/v1/auth/login", { body: { email: p.email, password: "correct horse battery", device: "Tablet" } });
  const list = await t.call("GET", "/api/v1/me/sessions", { token: p.token });
  assert.equal(list.data.sessions.length, 2);
  const other = list.data.sessions.find((s) => !s.current);
  assert.equal((await t.call("DELETE", "/api/v1/me/sessions/" + other.id, { token: p.token })).status, 200);
  assert.equal((await t.call("GET", "/api/v1/me", { token: second.data.token })).status, 401);
  await t.call("POST", "/api/v1/auth/logout", { token: p.token });
  assert.equal((await t.call("GET", "/api/v1/me", { token: p.token })).status, 401);
});

test("roles: workers cannot manage jobsites, alerts or members", async () => {
  const t = setup();
  const a = await company(t, "Cara Admin", "Northline Paving");
  const worker = await join(t, a.joinCode, "Dev Worker");
  assert.equal((await t.call("POST", "/api/v1/jobsites", { token: worker.token, body: { name: "X" } })).status, 403);
  const s = await site(t, a.admin.token);
  assert.equal((await t.call("POST", "/api/v1/alerts", { token: worker.token, body: { jobsiteId: s.id, title: "t", body: "b" } })).status, 403);
  assert.equal((await t.call("PATCH", "/api/v1/company/members/" + a.admin.id, { token: worker.token, body: { role: "worker", status: "active" } })).status, 403);
  const info = await t.call("GET", "/api/v1/company", { token: worker.token });
  assert.equal(info.data.company.joinCode, undefined, "workers do not see the join code");
  // Promote to foreman, then they can create a jobsite.
  assert.equal((await t.call("PATCH", "/api/v1/company/members/" + worker.id, { token: a.admin.token, body: { role: "foreman", status: "active" } })).status, 200);
  assert.equal((await t.call("POST", "/api/v1/jobsites", { token: worker.token, body: { name: "Y" } })).status, 201);
  // The last admin cannot demote themselves.
  assert.equal((await t.call("PATCH", "/api/v1/company/members/" + a.admin.id, { token: a.admin.token, body: { role: "worker", status: "active" } })).status, 400);
  // Deactivated members lose access.
  await t.call("PATCH", "/api/v1/company/members/" + worker.id, { token: a.admin.token, body: { role: "worker", status: "deactivated" } });
  assert.equal((await t.call("GET", "/api/v1/jobsites", { token: worker.token })).status, 403);
});

test("isolation: one company cannot read or change another company's records", async () => {
  const t = setup();
  const a = await company(t, "Ada A", "Company A");
  const b = await company(t, "Bo B", "Company B");
  const aSite = await site(t, a.admin.token);
  const hazard = await t.call("POST", "/api/v1/hazards", {
    token: a.admin.token, body: { id: crypto.randomUUID(), jobsiteId: aSite.id, category: "Vehicle intrusion", note: "Car entered taper" },
  });
  assert.equal(hazard.status, 201);
  const alert = await t.call("POST", "/api/v1/alerts", { token: a.admin.token, body: { jobsiteId: aSite.id, title: "Heads up", body: "Lane 2" } });
  const emergency = await t.call("POST", "/api/v1/emergencies", { token: a.admin.token, body: { jobsiteId: aSite.id, type: "medical" } });

  const B = b.admin.token;
  assert.equal((await t.call("GET", "/api/v1/jobsites/" + aSite.id, { token: B })).status, 404);
  assert.equal((await t.call("PUT", "/api/v1/jobsites/" + aSite.id, { token: B, body: { name: "hijack" } })).status, 404);
  assert.equal((await t.call("GET", "/api/v1/jobsites/" + aSite.id + "/roster", { token: B })).status, 404);
  assert.equal((await t.call("POST", "/api/v1/jobsites/" + aSite.id + "/check-in", { token: B, body: {} })).status, 404);
  assert.equal((await t.call("GET", "/api/v1/hazards/" + hazard.data.hazard.id, { token: B })).status, 404);
  assert.equal((await t.call("POST", "/api/v1/hazards/" + hazard.data.hazard.id + "/actions", { token: B, body: { action: "comment", note: "x" } })).status, 404);
  assert.equal((await t.call("POST", "/api/v1/hazards", { token: B, body: { id: hazard.data.hazard.id, jobsiteId: aSite.id, category: "Other", note: "x" } })).status, 409);
  assert.equal((await t.call("POST", "/api/v1/hazards", { token: B, body: { id: crypto.randomUUID(), jobsiteId: aSite.id, category: "Other", note: "x" } })).status, 404);
  assert.equal((await t.call("GET", "/api/v1/alerts/" + alert.data.alertId + "/receipts", { token: B })).status, 404);
  assert.equal((await t.call("POST", "/api/v1/alerts/" + alert.data.alertId + "/end", { token: B, body: { reason: "cancelled" } })).status, 404);
  assert.equal((await t.call("GET", "/api/v1/emergencies/" + emergency.data.emergency.id, { token: B })).status, 404);
  assert.equal((await t.call("POST", "/api/v1/emergencies/" + emergency.data.emergency.id + "/close", { token: B, body: { note: "x" } })).status, 404);
  assert.equal((await t.call("POST", "/api/v1/session/company", { token: B, body: { companyId: a.companyId } })).status, 403);
  for (const path of ["/api/v1/jobsites", "/api/v1/hazards", "/api/v1/alerts", "/api/v1/emergencies", "/api/v1/company/members"]) {
    const r = await t.call("GET", path, { token: B });
    assert.equal(JSON.stringify(r.data).includes(aSite.id) || JSON.stringify(r.data).includes("Ada A"), false, path);
  }
  const crew = await t.call("POST", "/api/v1/crews", { token: B, body: { name: "B crew", memberIds: [a.admin.id] } });
  assert.equal(crew.status, 400, "cannot put another company's people on a crew");
});

test("check-in, roster, missing workers and attendance correction", async () => {
  const t = setup();
  const a = await company(t, "Fay Foreman", "Fay Co");
  const w1 = await join(t, a.joinCode, "Gus One");
  const w2 = await join(t, a.joinCode, "Hal Two");
  const s = await site(t, a.admin.token);
  await t.call("POST", "/api/v1/crews", { token: a.admin.token, body: { name: "Day crew", jobsiteId: s.id, foremanUserId: a.admin.id, memberIds: [w1.id, w2.id] } });
  const ci = await t.call("POST", "/api/v1/jobsites/" + s.id + "/check-in", { token: w1.token, body: { latitude: 40.1, longitude: -83.2, accuracy: 12 } });
  assert.equal(ci.status, 201);
  let r = await t.call("GET", "/api/v1/jobsites/" + s.id + "/roster", { token: a.admin.token });
  assert.deepEqual(r.data.counts, { onSite: 1, expected: 2, missing: 1 });
  assert.equal(r.data.people.find((p) => p.name === "Hal Two").status, "not_checked_in");
  r = await t.call("POST", "/api/v1/jobsites/" + s.id + "/roster", { token: a.admin.token, body: { userId: w2.id, action: "check_in" } });
  assert.deepEqual(r.data.counts, { onSite: 2, expected: 2, missing: 0 });
  await t.call("POST", "/api/v1/check-out", { token: w1.token });
  r = await t.call("GET", "/api/v1/jobsites/" + s.id + "/roster", { token: a.admin.token });
  assert.equal(r.data.people.find((p) => p.name === "Gus One").status, "checked_out");
  const home = await t.call("GET", "/api/v1/home", { token: w2.token });
  assert.equal(home.data.jobsite.id, s.id);
  assert.equal(home.data.crew.crewName, "Day crew");
});

test("hazards: idempotent create, confidential reporter, workflow and verification by someone else", async () => {
  const t = setup();
  const a = await company(t, "Ivy Admin", "Ivy Co");
  const foreman = await join(t, a.joinCode, "Jo Foreman");
  await t.call("PATCH", "/api/v1/company/members/" + foreman.id, { token: a.admin.token, body: { role: "foreman", status: "active" } });
  const w = await join(t, a.joinCode, "Kim Worker");
  const peer = await join(t, a.joinCode, "Lu Peer");
  const s = await site(t, a.admin.token);
  const hid = crypto.randomUUID();
  const body = { id: hid, jobsiteId: s.id, category: "Barrier or traffic-control failure", severity: "high", nearMiss: true, confidential: true, note: "Barrel line knocked over" };
  const first = await t.call("POST", "/api/v1/hazards", { token: w.token, body });
  const again = await t.call("POST", "/api/v1/hazards", { token: w.token, body });
  assert.equal(first.status, 201);
  assert.equal(again.status, 200);
  assert.equal((await t.call("GET", "/api/v1/hazards", { token: a.admin.token })).data.hazards.length, 1, "stored once");

  assert.equal((await t.call("GET", "/api/v1/hazards/" + hid, { token: peer.token })).data.hazard.reporterName, "Confidential");
  assert.equal((await t.call("GET", "/api/v1/hazards/" + hid, { token: w.token })).data.hazard.reporterName, "You");
  assert.equal((await t.call("GET", "/api/v1/hazards/" + hid, { token: foreman.token })).data.hazard.reporterName, "Kim Worker");

  const act = (token, action, extra = {}) => t.call("POST", "/api/v1/hazards/" + hid + "/actions", { token, body: { action, ...extra } });
  assert.equal((await act(w.token, "acknowledge")).status, 403);
  assert.equal((await act(foreman.token, "acknowledge")).status, 200);
  assert.equal((await act(foreman.token, "assign", { assigneeId: peer.id, dueAt: new Date(Date.now() + 864e5).toISOString() })).status, 200);
  assert.equal((await act(peer.token, "start")).status, 200);
  assert.equal((await act(peer.token, "resolve")).status, 400, "resolution needs a note");
  assert.equal((await act(peer.token, "resolve", { note: "Reset barrels and added two" })).status, 200);
  assert.equal((await act(peer.token, "verify")).status, 403);
  assert.equal((await act(foreman.token, "verify")).status, 200);
  assert.equal((await act(foreman.token, "reopen", { note: "Knocked over again" })).status, 200);
  const detail = await t.call("GET", "/api/v1/hazards/" + hid, { token: w.token });
  assert.equal(detail.data.hazard.status, "open");
  assert.deepEqual(detail.data.events.map((e) => e.type), ["reported", "acknowledge", "assign", "start", "resolve", "verify", "reopen"]);
  const mine = await t.call("GET", "/api/v1/hazards?mine=1", { token: w.token });
  assert.equal(mine.data.hazards.length, 1);
  const search = await t.call("GET", "/api/v1/hazards?q=" + encodeURIComponent("barrel"), { token: a.admin.token });
  assert.equal(search.data.hazards.length, 1);
});

test("alerts reach the jobsite audience and track seen and acknowledged", async () => {
  const t = setup();
  const a = await company(t, "Max Admin", "Max Co");
  const on = await join(t, a.joinCode, "Nia Onsite");
  const off = await join(t, a.joinCode, "Oz Elsewhere");
  const s = await site(t, a.admin.token);
  const other = await site(t, a.admin.token, "Depot");
  await t.call("POST", "/api/v1/jobsites/" + s.id + "/check-in", { token: on.token, body: {} });
  await t.call("POST", "/api/v1/jobsites/" + other.id + "/check-in", { token: off.token, body: {} });
  const sent = await t.call("POST", "/api/v1/alerts", { token: a.admin.token, body: { jobsiteId: s.id, severity: "warning", title: "Speeding truck", body: "Watch lane 1" } });
  assert.equal(sent.data.audienceSize, 1);
  assert.equal((await t.call("GET", "/api/v1/alerts", { token: off.token })).data.alerts.length, 0);
  let receipts = await t.call("GET", "/api/v1/alerts/" + sent.data.alertId + "/receipts", { token: a.admin.token });
  assert.deepEqual(receipts.data.counts, { total: 1, seen: 0, acknowledged: 0 });
  const inbox = await t.call("GET", "/api/v1/alerts", { token: on.token });
  assert.equal(inbox.data.alerts[0].active, true);
  receipts = await t.call("GET", "/api/v1/alerts/" + sent.data.alertId + "/receipts", { token: a.admin.token });
  assert.equal(receipts.data.counts.seen, 1);
  assert.equal((await t.call("POST", "/api/v1/alerts/" + sent.data.alertId + "/ack", { token: off.token })).status, 404);
  assert.equal((await t.call("POST", "/api/v1/alerts/" + sent.data.alertId + "/ack", { token: on.token })).status, 200);
  receipts = await t.call("GET", "/api/v1/alerts/" + sent.data.alertId + "/receipts", { token: a.admin.token });
  assert.equal(receipts.data.counts.acknowledged, 1);
  await t.call("POST", "/api/v1/alerts/" + sent.data.alertId + "/end", { token: a.admin.token, body: { reason: "all_clear" } });
  const after = await t.call("GET", "/api/v1/alerts", { token: on.token });
  assert.equal(after.data.alerts.length, 2);
  assert.match(after.data.alerts[0].title, /^All clear/);
  assert.equal(after.data.alerts.find((x) => x.id === sent.data.alertId).active, false);
});

test("emergency: any member declares, roll call, closing needs care for people who need help", async () => {
  const t = setup();
  const a = await company(t, "Pat Admin", "Pat Co");
  const w1 = await join(t, a.joinCode, "Quinn One");
  const w2 = await join(t, a.joinCode, "Ray Two");
  const s = await site(t, a.admin.token);
  for (const w of [w1, w2]) await t.call("POST", "/api/v1/jobsites/" + s.id + "/check-in", { token: w.token, body: {} });
  assert.equal((await t.call("POST", "/api/v1/emergencies", { token: w1.token, body: { jobsiteId: s.id, type: "vehicle_intrusion", drill: true } })).status, 403);
  const e = await t.call("POST", "/api/v1/emergencies", { token: w1.token, body: { jobsiteId: s.id, type: "vehicle_intrusion", latitude: 40.1, longitude: -83.2 } });
  assert.equal(e.status, 201);
  const eid = e.data.emergency.id;
  const dup = await t.call("POST", "/api/v1/emergencies", { token: w2.token, body: { jobsiteId: s.id, type: "medical" } });
  assert.equal(dup.data.emergency.id, eid, "one active emergency per jobsite");
  const inbox = await t.call("GET", "/api/v1/alerts", { token: w2.token });
  assert.equal(inbox.data.alerts[0].severity, "emergency");
  assert.match(inbox.data.alerts[0].body, /North gate trailer/);
  await t.call("POST", "/api/v1/emergencies/" + eid + "/roll-call", { token: w1.token, body: { status: "safe" } });
  let r = await t.call("POST", "/api/v1/emergencies/" + eid + "/roll-call", { token: w2.token, body: { status: "needs_help", latitude: 40.1, longitude: -83.2, accuracy: 8 } });
  assert.equal(r.data.counts.needsHelp, 1);
  assert.equal(r.data.people[0].latitude, undefined, "workers do not see locations");
  r = await t.call("GET", "/api/v1/emergencies/" + eid, { token: a.admin.token });
  assert.equal(r.data.people[0].name, "Ray Two");
  assert.equal(r.data.people[0].latitude, 40.1);
  assert.equal((await t.call("POST", "/api/v1/emergencies/" + eid + "/close", { token: w1.token, body: { note: "x" } })).status, 403);
  assert.equal((await t.call("POST", "/api/v1/emergencies/" + eid + "/close", { token: a.admin.token, body: { note: "EMS on scene" } })).status, 400, "must say whether work resumes");
  assert.equal((await t.call("POST", "/api/v1/emergencies/" + eid + "/close", { token: a.admin.token, body: { note: "EMS on scene", workMayResume: false } })).status, 409);
  const closed = await t.call("POST", "/api/v1/emergencies/" + eid + "/close", { token: a.admin.token, body: { note: "EMS took Ray to hospital", confirmNeedsHelp: true, workMayResume: false } });
  assert.ok(closed.data.emergency.closedAt);
  assert.equal(closed.data.emergency.workMayResume, false);
  assert.equal((await t.call("GET", "/api/v1/emergencies", { token: w1.token })).data.emergencies.length, 0);
});

test("account deletion removes the person and keeps the safety record unnamed", async () => {
  const t = setup();
  const a = await company(t, "Sam Admin", "Sam Co");
  const w = await join(t, a.joinCode, "Tia Leaving");
  const s = await site(t, a.admin.token);
  const hid = crypto.randomUUID();
  await t.call("POST", "/api/v1/hazards", { token: w.token, body: { id: hid, jobsiteId: s.id, category: "Other", note: "Loose cone" } });
  assert.equal((await t.call("POST", "/api/v1/me/delete", { token: w.token, body: { password: "wrong" } })).status, 403);
  assert.equal((await t.call("POST", "/api/v1/me/delete", { token: w.token, body: { password: "correct horse battery" } })).status, 200);
  assert.equal((await t.call("GET", "/api/v1/me", { token: w.token })).status, 401);
  const h = await t.call("GET", "/api/v1/hazards/" + hid, { token: a.admin.token });
  assert.equal(h.data.hazard.reporterName, "Former member");
  assert.equal((await t.call("POST", "/api/v1/auth/login", { body: { email: w.email, password: "correct horse battery" } })).status, 401);
});

test("the native app origin gets CORS, other origins do not", async () => {
  const t = setup();
  const pre = await worker.fetch(new Request("https://app.test/api/v1/me", { method: "OPTIONS", headers: { Origin: "capacitor://localhost" } }), t.env);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "capacitor://localhost");
  const evil = await worker.fetch(new Request("https://app.test/api/v1/me", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }), t.env);
  assert.equal(evil.status, 403);
  const r = await t.call("GET", "/api/v1/health", { headers: { Origin: "https://localhost" } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "https://localhost");
  assert.equal(r.headers.get("X-Content-Type-Options"), "nosniff");
});

test("worksite link API still works", async () => {
  const t = setup();
  const created = await t.call("POST", "/api/worksites", {
    body: { details: { name: "Bridge deck", date: "2027-03-01", time: "07:00", location: "South lot", latitude: "40.1", longitude: "-83.2", instructions: "", contact: "" } },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const read = await t.call("GET", "/api/worksites/" + created.data.id);
  assert.equal(read.data.details.name, "Bridge deck");
});

test("automations: serious and recurring hazards, owner and reporter updates, escalation, overdue", async () => {
  const { runAutomations } = await import("../platform.mjs");
  const t = setup();
  const a = await company(t, "Uma Admin", "Uma Co");
  const w = await join(t, a.joinCode, "Vic Worker");
  const s = await site(t, a.admin.token);
  const inbox = async (token) => (await t.call("GET", "/api/v1/notifications", { token })).data;
  const report = (severity) => t.call("POST", "/api/v1/hazards", { token: w.token, body: { id: crypto.randomUUID(), jobsiteId: s.id, category: "PPE", severity, note: "No vests on night crew" } });

  await report("critical");
  let n = await inbox(a.admin.token);
  assert.equal(n.notifications.length, 1);
  assert.match(n.notifications[0].title, /PPE at Route 9/);
  await report("low");
  const third = await report("low");
  n = await inbox(a.admin.token);
  assert.ok(n.notifications.some((x) => x.kind === "hazard.recurring"), "third report of a kind flags recurring risk");

  const hid = third.data.hazard.id;
  const past = new Date(Date.now() - 60000).toISOString();
  await t.call("POST", "/api/v1/hazards/" + hid + "/actions", { token: a.admin.token, body: { action: "assign", assigneeId: w.id, dueAt: past } });
  assert.ok((await inbox(w.token)).notifications.some((x) => x.kind === "action.assigned"));
  let summary = await runAutomations(t.env);
  assert.equal(summary.overdue, 1);
  summary = await runAutomations(t.env);
  assert.equal(summary.overdue, 0, "overdue notice is sent once");
  await t.call("POST", "/api/v1/hazards/" + hid + "/actions", { token: a.admin.token, body: { action: "acknowledge" } });
  assert.ok((await inbox(w.token)).notifications.some((x) => x.kind === "hazard.update"));

  await t.call("POST", "/api/v1/jobsites/" + s.id + "/check-in", { token: w.token, body: {} });
  const alert = await t.call("POST", "/api/v1/alerts", { token: a.admin.token, body: { jobsiteId: s.id, severity: "emergency", title: "Vehicle in zone", body: "Move" } });
  assert.equal((await runAutomations(t.env)).escalated, 0, "not before 3 minutes");
  summary = await runAutomations(t.env, new Date(Date.now() + 4 * 60000));
  assert.equal(summary.escalated, 1);
  n = await inbox(a.admin.token);
  assert.ok(n.notifications.some((x) => x.kind === "alert.escalation" && x.body.includes("Vic Worker")));
  await t.call("POST", "/api/v1/notifications/read", { token: a.admin.token });
  assert.equal((await inbox(a.admin.token)).unread, 0);
  assert.ok(alert.data.alertId);
});

test("crew assignment notifies new members and foremen can remind people who have not checked in", async () => {
  const t = setup();
  const a = await company(t, "Wes Admin", "Wes Co");
  const w = await join(t, a.joinCode, "Xan Worker");
  const s = await site(t, a.admin.token);
  await t.call("POST", "/api/v1/crews", { token: a.admin.token, body: { name: "Night crew", jobsiteId: s.id, memberIds: [w.id] } });
  let n = (await t.call("GET", "/api/v1/notifications", { token: w.token })).data;
  assert.match(n.notifications[0].title, /Night crew/);
  const r = await t.call("POST", "/api/v1/jobsites/" + s.id + "/remind-missing", { token: a.admin.token });
  assert.equal(r.data.reminded, 1);
  assert.equal((await t.call("POST", "/api/v1/jobsites/" + s.id + "/remind-missing", { token: w.token })).status, 403);
});

test("operations overview is for supervisors and only shows their company", async () => {
  const t = setup();
  const a = await company(t, "Yara Admin", "Yara Co");
  const b = await company(t, "Zed Admin", "Zed Co");
  const w = await join(t, a.joinCode, "Abe Worker");
  const s = await site(t, a.admin.token);
  await site(t, b.admin.token, "Other company site");
  await t.call("POST", "/api/v1/jobsites/" + s.id + "/check-in", { token: w.token, body: {} });
  await t.call("POST", "/api/v1/hazards", { token: w.token, body: { id: crypto.randomUUID(), jobsiteId: s.id, category: "Crash", severity: "high", note: "Rear-end at taper" } });
  assert.equal((await t.call("GET", "/api/v1/operations", { token: w.token })).status, 403);
  const ops = await t.call("GET", "/api/v1/operations", { token: a.admin.token });
  assert.equal(ops.data.jobsites.length, 1);
  assert.equal(ops.data.jobsites[0].onSite, 1);
  assert.equal(ops.data.jobsites[0].openHazards.high, 1);
});
