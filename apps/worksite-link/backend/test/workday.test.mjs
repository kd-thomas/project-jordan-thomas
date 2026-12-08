import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.mjs";
import { runAutomations } from "../platform.mjs";
import { heatIndexF, weatherIndicators, pointInPolygon } from "../workday.mjs";
import { createD1 } from "./d1-shim.mjs";

function setup(extraEnv = {}) {
  const env = { DB: createD1(), ASSETS: { fetch: async () => new Response("asset") }, WEATHER: "off", ...extraEnv };
  async function call(method, path, { token, body } = {}) {
    const init = { method, headers: {} };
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
    return { admin, joinCode: info.data.company.joinCode };
  }
  async function join(code, name, role) {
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
  async function crew(token, jobsiteId, memberIds, foremanUserId) {
    const r = await call("POST", "/crews", { token, body: { name: "Paving crew", jobsiteId, memberIds, foremanUserId } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.crewId;
  }
  const inbox = async (token) => (await call("GET", "/notifications", { token })).data.notifications;
  return { env, call, person, company, join, promote, site, crew, inbox };
}

const hours = (n) => new Date(Date.now() + n * 36e5).toISOString();

test("shifts: create, repeat, change needs acknowledgment, call-out and replacement, copy a day", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const f = await t.join(a.joinCode, "Fred Foreman");
  await t.promote(a.admin.token, f.id, "foreman");
  const w1 = await t.join(a.joinCode, "Wes One");
  const w2 = await t.join(a.joinCode, "Wes Two");
  const spare = await t.join(a.joinCode, "Sal Spare");
  const s = await t.site(a.admin.token);
  const crewId = await t.crew(a.admin.token, s.id, [w1.id, w2.id], f.id);

  assert.equal((await t.call("POST", "/shifts", { token: w1.token, body: { jobsiteId: s.id, crewId, startsAt: hours(2), endsAt: hours(10) } })).status, 403);
  const made = await t.call("POST", "/shifts", { token: f.token, body: { jobsiteId: s.id, crewId, startsAt: hours(2), endsAt: hours(10), repeatDays: 2 } });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  assert.equal(made.data.created, 3);
  assert.ok((await t.inbox(w1.token)).some((n) => n.kind === "shift.assigned"));

  let mine = await t.call("GET", "/shifts", { token: w1.token });
  assert.equal(mine.data.shifts.length, 3);
  assert.equal(mine.data.shifts[0].needsAck, false);
  assert.equal(mine.data.shifts[0].people, undefined, "workers do not see the roster");
  assert.equal((await t.call("GET", "/shifts", { token: spare.token })).data.shifts.length, 0);

  const first = made.data.shiftIds[0];
  await t.call("PUT", "/shifts/" + first, { token: f.token, body: { startsAt: hours(3) } });
  mine = await t.call("GET", "/shifts", { token: w1.token });
  assert.equal(mine.data.shifts.find((x) => x.id === first).needsAck, true);
  assert.ok((await t.inbox(w1.token)).some((n) => n.kind === "shift.changed"));
  await t.call("POST", "/shifts/" + first + "/ack", { token: w1.token });
  mine = await t.call("GET", "/shifts", { token: w1.token });
  assert.equal(mine.data.shifts.find((x) => x.id === first).needsAck, false);
  assert.equal((await t.call("POST", "/shifts/" + first + "/ack", { token: spare.token })).status, 403);

  await t.call("POST", "/shifts/" + first + "/callout", { token: w2.token, body: { reason: "Sick" } });
  assert.ok((await t.inbox(f.token)).some((n) => n.kind === "shift.callout"));
  let roster = await t.call("GET", "/shifts", { token: f.token });
  const shift = roster.data.shifts.find((x) => x.id === first);
  assert.equal(shift.headcount, 1);
  await t.call("PUT", "/me/availability", { token: spare.token, body: { day: shift.startsAt.slice(0, 10), available: false, note: "Appointment" } });
  const replaced = await t.call("POST", "/callouts/" + shift.callouts[0].id + "/replace", { token: f.token, body: { userId: spare.id } });
  assert.match(replaced.data.warning, /unavailable/);
  roster = await t.call("GET", "/shifts", { token: f.token });
  assert.equal(roster.data.shifts.find((x) => x.id === first).headcount, 2);
  assert.equal((await t.call("GET", "/shifts", { token: spare.token })).data.shifts.length, 1);

  const dayStart = new Date(Date.parse(shift.startsAt) - 5 * 6e4).toISOString(); // covers the moved shift and the next day's repeat, 23 hours later
  const copied = await t.call("POST", "/shifts/copy", { token: f.token, body: { fromStart: dayStart, toStart: new Date(Date.parse(dayStart) + 7 * 864e5).toISOString() } });
  assert.equal(copied.status, 201);
  assert.equal(copied.data.created, 2);
});

test("automations: missing check-ins, end-of-shift accountability and checklist reminders reach the foreman once", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const f = await t.join(a.joinCode, "Fred Foreman");
  await t.promote(a.admin.token, f.id, "foreman");
  const w1 = await t.join(a.joinCode, "Wes One");
  const w2 = await t.join(a.joinCode, "Wes Two");
  const s = await t.site(a.admin.token);
  const crewId = await t.crew(a.admin.token, s.id, [w1.id, w2.id], f.id);
  await t.call("GET", "/checklists/templates", { token: f.token });
  await t.call("POST", "/shifts", { token: f.token, body: { jobsiteId: s.id, crewId, startsAt: hours(-1), endsAt: hours(6) } });
  await t.call("POST", "/shifts", { token: f.token, body: { jobsiteId: s.id, crewId, startsAt: hours(0.5), endsAt: hours(8) } });
  await t.call("POST", "/jobsites/" + s.id + "/check-in", { token: w1.token, body: {} });

  let result = await runAutomations(t.env);
  assert.equal(result.missingCheckins, 1);
  assert.equal(result.checklistReminders, 1);
  const notes = await t.inbox(f.token);
  const missing = notes.find((n) => n.kind === "checkin.missing");
  assert.match(missing.body, /Wes Two/);
  assert.doesNotMatch(missing.body, /Wes One/);
  assert.ok(notes.some((n) => n.kind === "reminder.checklist"));
  result = await runAutomations(t.env);
  assert.equal(result.missingCheckins, 0, "sent once");
  assert.equal(result.checklistReminders, 0, "sent once");

  const late = await t.call("POST", "/shifts", { token: f.token, body: { jobsiteId: s.id, crewId, startsAt: hours(-9), endsAt: hours(-1) } });
  result = await runAutomations(t.env);
  assert.equal(result.endOfShift, 1);
  assert.ok((await t.inbox(f.token)).some((n) => n.kind === "shift.unaccounted" && /Wes One/.test(n.body)));
  assert.ok((await t.inbox(w1.token)).some((n) => n.kind === "reminder.checkout"));
  assert.ok(late.data.created);
});

test("checklists: starter templates, conditional questions, failed items open corrective actions, approval and readiness", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const f = await t.join(a.joinCode, "Fred Foreman");
  await t.promote(a.admin.token, f.id, "foreman");
  const w = await t.join(a.joinCode, "Wes Worker");
  const s = await t.site(a.admin.token);
  const list = await t.call("GET", "/checklists/templates", { token: w.token });
  assert.equal(list.data.templates.length, 7);
  const pre = list.data.templates.find((x) => x.kind === "pre_shift");
  assert.equal(pre.requiredDaily, true);

  let ready = await t.call("GET", "/jobsites/" + s.id + "/readiness", { token: f.token });
  assert.equal(ready.data.checksComplete, false);
  assert.equal(ready.data.checks[0].status, "missing");
  assert.match(ready.data.reminder, /does not mean the work zone is safe/);
  assert.equal((await t.call("POST", "/jobsites/" + s.id + "/readiness", { token: f.token, body: {} })).status, 409);

  const answers = Object.fromEntries(pre.items.filter((i) => i.type === "pfna").map((i) => [i.id, { answer: "pass" }]));
  answers.flaggers = { answer: "yes" };
  delete answers.flagger_escape;
  const runId = crypto.randomUUID();
  const body = { id: runId, templateId: pre.id, jobsiteId: s.id, answers, signatureName: "Wes Worker" };
  let r = await t.call("POST", "/checklists/runs", { token: w.token, body });
  assert.equal(r.status, 400, "a question shown by the condition is required");
  answers.flagger_escape = { answer: "fail", note: "No escape route on the east side" };
  r = await t.call("POST", "/checklists/runs", { token: w.token, body });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.run.result, "fail");
  assert.equal(r.data.actions.length, 1);
  assert.equal((await t.call("POST", "/checklists/runs", { token: w.token, body })).status, 200, "sending again is stored once");
  assert.ok((await t.inbox(f.token)).some((n) => n.kind === "inspection.failed"));

  answers.flaggers = { answer: "no" };
  answers.flagger_escape = { answer: "fail" };
  r = await t.call("POST", "/checklists/runs", { token: w.token, body: { ...body, id: crypto.randomUUID() } });
  assert.equal(r.data.run.result, "pass", "a hidden question is ignored");
  ready = await t.call("GET", "/jobsites/" + s.id + "/readiness", { token: f.token });
  assert.equal(ready.data.checks[0].status, "done");
  assert.match(ready.data.blockers.join(), /^$/);
  r = await t.call("POST", "/jobsites/" + s.id + "/readiness", { token: f.token, body: {} });
  assert.equal(r.status, 200);
  assert.ok(r.data.approval.approvedAt);

  const opening = list.data.templates.find((x) => x.kind === "opening");
  const openAnswers = Object.fromEntries(opening.items.filter((i) => i.type === "pfna").map((i) => [i.id, { answer: "pass" }]));
  openAnswers.night = { answer: "no" };
  delete openAnswers.lighting;
  r = await t.call("POST", "/checklists/runs", { token: f.token, body: { id: crypto.randomUUID(), templateId: opening.id, jobsiteId: s.id, answers: openAnswers, signatureName: "Fred" } });
  assert.equal(r.data.run.approval, "pending");
  assert.equal((await t.call("POST", "/checklists/runs/" + r.data.run.id + "/approval", { token: f.token, body: { decision: "approved" } })).status, 403);
  const approved = await t.call("POST", "/checklists/runs/" + r.data.run.id + "/approval", { token: a.admin.token, body: { decision: "approved" } });
  assert.equal(approved.data.run.approval, "approved");

  const edited = await t.call("PUT", "/checklists/templates/" + pre.familyId, { token: f.token, body: { name: "Pre-shift v2", kind: "pre_shift", requiredDaily: true, items: [{ id: "a", text: "One question" }] } });
  assert.equal(edited.status, 201);
  assert.equal(edited.data.template.version, 2);
  const versions = await t.call("GET", "/checklists/templates?familyId=" + pre.familyId, { token: f.token });
  assert.equal(versions.data.templates.length, 2);
  const old = await t.call("GET", "/checklists/runs/" + runId, { token: w.token });
  assert.equal(old.data.run.templateVersion, 1, "past runs keep the questions they had");
  assert.equal((await t.call("POST", "/checklists/templates", { token: w.token, body: { name: "x", items: [{ text: "y" }] } })).status, 403);
});

test("briefings, training rules and certification reminders", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const w = await t.join(a.joinCode, "Wes Worker");
  const s = await t.site(a.admin.token);
  const crewId = await t.crew(a.admin.token, s.id, [w.id]);
  await t.call("POST", "/hazards", { token: w.token, body: { id: crypto.randomUUID(), jobsiteId: s.id, category: "Speeding or dangerous driver", severity: "high", note: "Trucks fast in lane 2" } });
  const talks = await t.call("GET", "/talks", { token: w.token });
  assert.equal(talks.data.talks.length, 12);
  assert.equal(talks.data.talks.filter((x) => x.language === "es").length, 6, "starter talks come in Spanish too");
  const b = await t.call("POST", "/briefings", { token: a.admin.token, body: { jobsiteId: s.id, crewId, talkId: talks.data.talks[0].id } });
  assert.equal(b.status, 201, JSON.stringify(b.data));
  assert.equal(b.data.briefing.siteHazards.length, 1);
  assert.equal(b.data.briefing.counts.expected, 1);
  let home = await t.call("GET", "/home", { token: w.token });
  assert.equal(home.data.toAcknowledge.briefings, 1);
  await t.call("POST", "/briefings/" + b.data.briefing.id + "/sign", { token: w.token, body: { signatureName: "Wes Worker" } });
  const view = await t.call("GET", "/briefings/" + b.data.briefing.id, { token: a.admin.token });
  assert.equal(view.data.briefing.counts.signed, 1);
  assert.ok(view.data.briefing.attendance[0].signedAt);
  home = await t.call("GET", "/home", { token: w.token });
  assert.equal(home.data.toAcknowledge.briefings, 0);

  await t.call("POST", "/training/assign", { token: a.admin.token, body: { role: "worker", talkId: talks.data.talks[1].id, rule: true, dueAt: hours(-1) } });
  const late = await t.join(a.joinCode, "Lia Late");
  const mine = await t.call("GET", "/training", { token: late.token });
  assert.equal(mine.data.assignments.length, 1, "role rule applies to people who join later");
  await t.call("POST", "/training/" + mine.data.assignments[0].id + "/complete", { token: late.token, body: { signatureName: "Lia Late" } });
  await t.call("POST", "/certifications", { token: w.token, body: { name: "Flagger certification", issuer: "State DOT", expiresOn: new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10) } });
  const result = await runAutomations(t.env);
  assert.equal(result.certs, 1);
  assert.equal(result.trainingOverdue, 1, "Wes has not done the assigned training");
  assert.ok((await t.inbox(w.token)).some((n) => n.kind === "cert.expiring"));
  const overview = await t.call("GET", "/training/overview", { token: a.admin.token });
  assert.equal(overview.data.counts.completed, 1);
  assert.equal(overview.data.counts.certsExpiringSoon, 1);
});

test("incidents: injury reports are restricted, investigation needs a root cause, admin approves", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const f = await t.join(a.joinCode, "Fred Foreman");
  await t.promote(a.admin.token, f.id, "foreman");
  const f2 = await t.join(a.joinCode, "Fay Foreman");
  await t.promote(a.admin.token, f2.id, "foreman");
  const w = await t.join(a.joinCode, "Wes Worker");
  const s = await t.site(a.admin.token);
  const inc = await t.call("POST", "/incidents", { token: w.token, body: { jobsiteId: s.id, type: "injury", severity: "high", summary: "Cut hand on sign stand" } });
  assert.equal(inc.status, 201, JSON.stringify(inc.data));
  assert.equal(inc.data.incident.restricted, true);
  const iid = inc.data.incident.id;
  assert.equal((await t.call("GET", "/incidents/" + iid, { token: f2.token })).status, 404, "a foreman cannot open an injury record");
  assert.equal((await t.call("GET", "/incidents", { token: f2.token })).data.incidents.length, 0);
  await t.call("POST", "/incidents/" + iid, { token: a.admin.token, body: { action: "assign", userId: f.id } });
  let r = await t.call("POST", "/incidents/" + iid, { token: f.token, body: { action: "person", role: "injured", userId: w.id, injury: "Laceration, 4 stitches", statement: "Stand slipped" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const asReporter = await t.call("GET", "/incidents/" + iid, { token: w.token });
  assert.equal(asReporter.data.people[0].injury, "Restricted");
  assert.equal((await t.call("POST", "/incidents/" + iid, { token: f.token, body: { action: "submit" } })).status, 400);
  await t.call("POST", "/incidents/" + iid, { token: f.token, body: { action: "analysis", rootCause: "Worn stand", whyChain: ["Stand slipped", "Worn feet"], contributingFactors: ["Equipment", "Bogus"] } });
  r = await t.call("POST", "/incidents/" + iid, { token: f.token, body: { action: "action", note: "Replace worn stands", assigneeId: f.id } });
  assert.equal(r.data.actions.length, 1);
  assert.deepEqual(r.data.incident.contributingFactors, ["Equipment"]);
  await t.call("POST", "/incidents/" + iid, { token: f.token, body: { action: "submit" } });
  assert.equal((await t.call("POST", "/incidents/" + iid, { token: f.token, body: { action: "approve" } })).status, 403);
  r = await t.call("POST", "/incidents/" + iid, { token: a.admin.token, body: { action: "approve" } });
  assert.equal(r.data.incident.status, "closed");
  assert.ok(r.data.events.length >= 6);
  const csvExport = await t.call("GET", "/exports/incidents.csv", { token: f2.token });
  assert.doesNotMatch(csvExport.data, /Cut hand/, "exports respect restricted access");
});

test("stop-work: anyone raises it, only a supervisor lifts it", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const w = await t.join(a.joinCode, "Wes Worker");
  const w2 = await t.join(a.joinCode, "Wil Worker");
  const s = await t.site(a.admin.token);
  await t.crew(a.admin.token, s.id, [w.id, w2.id]);
  const raised = await t.call("POST", "/stop-work", { token: w.token, body: { jobsiteId: s.id, reason: "Drum line knocked into the lane" } });
  assert.equal(raised.status, 201);
  const again = await t.call("POST", "/stop-work", { token: w2.token, body: { jobsiteId: s.id, reason: "Same" } });
  assert.equal(again.data.stopWork.id, raised.data.stopWork.id, "one active stop-work per jobsite");
  const alerts = await t.call("GET", "/alerts", { token: w2.token });
  assert.match(alerts.data.alerts[0].title, /STOP WORK/);
  const home = await t.call("GET", "/home", { token: w2.token });
  assert.ok(home.data.stopWork);
  const ready = await t.call("GET", "/jobsites/" + s.id + "/readiness", { token: a.admin.token });
  assert.ok(ready.data.blockers.includes("Stop-work is in effect"));
  assert.equal((await t.call("POST", "/stop-work/" + raised.data.stopWork.id + "/lift", { token: w.token, body: { note: "fixed" } })).status, 403);
  assert.equal((await t.call("POST", "/stop-work/" + raised.data.stopWork.id + "/lift", { token: a.admin.token, body: {} })).status, 400);
  const lifted = await t.call("POST", "/stop-work/" + raised.data.stopWork.id + "/lift", { token: a.admin.token, body: { note: "Drums reset and checked" } });
  assert.equal(lifted.data.stopWork.active, false);
  assert.ok((await t.inbox(w.token)).some((n) => n.kind === "stopwork.lifted"));
});

test("emergency command and timeline; announcements and documents need acknowledgment", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const w = await t.join(a.joinCode, "Wes Worker");
  const s = await t.site(a.admin.token);
  await t.crew(a.admin.token, s.id, [w.id]);
  const e = await t.call("POST", "/emergencies", { token: w.token, body: { jobsiteId: s.id, type: "medical" } });
  const eid = e.data.emergency.id;
  assert.equal((await t.call("POST", "/emergencies/" + eid + "/command", { token: w.token })).status, 403);
  await t.call("POST", "/emergencies/" + eid + "/command", { token: a.admin.token });
  await t.call("POST", "/emergencies/" + eid + "/roll-call", { token: w.token, body: { status: "safe" } });
  const view = await t.call("GET", "/emergencies/" + eid, { token: w.token });
  assert.equal(view.data.emergency.commanderName, "Ana Admin");
  const timeline = await t.call("GET", "/emergencies/" + eid + "/timeline", { token: a.admin.token });
  assert.deepEqual(timeline.data.events.map((x) => x.what).filter((x) => x !== "Emergency alert sent"), ["Emergency declared", "Took command", "Reported OK"]);

  const ann = await t.call("POST", "/announcements", { token: a.admin.token, body: { title: "New PPE rule", body: "Class 3 vests at night", requiresAck: true } });
  let list = await t.call("GET", "/announcements", { token: w.token });
  assert.equal(list.data.announcements[0].needsMyAck, true);
  await t.call("POST", "/announcements/" + ann.data.id + "/ack", { token: w.token });
  list = await t.call("GET", "/announcements", { token: a.admin.token });
  assert.deepEqual(list.data.announcements[0].counts, { audience: 1, acknowledged: 1 });

  const doc = await t.call("POST", "/documents", { token: a.admin.token, body: { kind: "traffic_control_plan", title: "TCP rev A", link: "https://example.test/tcp.pdf", requiresAck: true, jobsiteId: s.id } });
  assert.equal((await t.call("POST", "/documents", { token: a.admin.token, body: { title: "Bad", link: "javascript:alert(1)" } })).status, 400);
  await t.call("PUT", "/documents/" + doc.data.id, { token: a.admin.token, body: { kind: "traffic_control_plan", title: "TCP rev B", link: "https://example.test/tcp-b.pdf", jobsiteId: s.id } });
  const docs = await t.call("GET", "/documents?jobsiteId=" + s.id, { token: w.token });
  assert.equal(docs.data.documents.length, 1);
  assert.equal(docs.data.documents[0].version, 2);
});

test("work zones: drawn zone marks check-ins inside or outside, and zone-only alerts reach people inside", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const inside = await t.join(a.joinCode, "Ida Inside");
  const outside = await t.join(a.joinCode, "Otto Outside");
  const s = await t.site(a.admin.token);
  const zone = [[40.0, -83.3], [40.0, -83.1], [40.2, -83.1], [40.2, -83.3]];
  assert.equal(pointInPolygon(40.1, -83.2, zone), true);
  assert.equal(pointInPolygon(41, -83.2, zone), false);
  assert.equal((await t.call("POST", "/jobsites/" + s.id + "/features", { token: a.admin.token, body: { kind: "zone", points: zone.slice(0, 2) } })).status, 400);
  const saved = await t.call("POST", "/jobsites/" + s.id + "/features", { token: a.admin.token, body: { kind: "zone", label: "Lane 2 closure", points: zone } });
  assert.equal(saved.data.features.length, 1);
  const r1 = await t.call("POST", "/jobsites/" + s.id + "/check-in", { token: inside.token, body: { latitude: 40.1, longitude: -83.2, accuracy: 5 } });
  assert.equal(r1.data.checkin.insideZone, true);
  const r2 = await t.call("POST", "/jobsites/" + s.id + "/check-in", { token: outside.token, body: { latitude: 41, longitude: -83.2, accuracy: 5 } });
  assert.equal(r2.data.checkin.insideZone, false);
  const sent = await t.call("POST", "/alerts", { token: a.admin.token, body: { jobsiteId: s.id, severity: "warning", title: "Truck reversing", body: "Lane 2", zoneOnly: true } });
  assert.equal(sent.data.audienceSize, 1);
  const one = await t.call("POST", "/alerts", { token: a.admin.token, body: { jobsiteId: s.id, severity: "info", title: "Call me", body: "Now", userId: outside.id } });
  assert.equal(one.data.audienceSize, 1);
  const copy = await t.call("POST", "/jobsites/" + s.id + "/duplicate", { token: a.admin.token, body: {} });
  assert.equal(copy.data.jobsite.status, "planned");
  assert.equal((await t.call("GET", "/jobsites/" + copy.data.jobsite.id + "/features", { token: a.admin.token })).data.features.length, 1);
  await t.call("PUT", "/jobsites/" + s.id, { token: a.admin.token, body: { name: "Route 9 resurfacing", status: "closed" } });
  const roster = await t.call("GET", "/jobsites/" + s.id + "/roster", { token: a.admin.token });
  assert.equal(roster.data.counts.onSite, 0, "closing archives the site and checks everyone out");
});

test("company isolation holds for phase 2 records", async () => {
  const t = setup();
  const A = await t.company("Ana Admin", "Ana Paving");
  const B = await t.company("Bo Boss", "Bo Roads");
  const s = await t.site(A.admin.token);
  const inc = await t.call("POST", "/incidents", { token: A.admin.token, body: { jobsiteId: s.id, type: "crash", summary: "Car hit drum" } });
  const shift = await t.call("POST", "/shifts", { token: A.admin.token, body: { jobsiteId: s.id, startsAt: hours(1), endsAt: hours(5) } });
  const stop = await t.call("POST", "/stop-work", { token: A.admin.token, body: { jobsiteId: s.id, reason: "x" } });
  assert.equal((await t.call("GET", "/incidents/" + inc.data.incident.id, { token: B.admin.token })).status, 404);
  assert.equal((await t.call("PUT", "/shifts/" + shift.data.shiftIds[0], { token: B.admin.token, body: { startsAt: hours(2) } })).status, 404);
  assert.equal((await t.call("POST", "/stop-work/" + stop.data.stopWork.id + "/lift", { token: B.admin.token, body: { note: "x" } })).status, 404);
  assert.equal((await t.call("GET", "/jobsites/" + s.id + "/readiness", { token: B.admin.token })).status, 404);
  assert.equal((await t.call("POST", "/briefings", { token: B.admin.token, body: { jobsiteId: s.id, title: "x", body: "y" } })).status, 404);
  assert.equal((await t.call("GET", "/shifts", { token: B.admin.token })).data.shifts.length, 0);
  const exported = await t.call("GET", "/company/export", { token: B.admin.token });
  assert.equal(exported.data.incidents.length, 0);
  assert.doesNotMatch(JSON.stringify(exported.data), /password|token_hash/);
});

test("analytics, CSV exports with formula guard, audit log and settings are for the right roles", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const w = await t.join(a.joinCode, "Wes Worker");
  const s = await t.site(a.admin.token);
  await t.call("POST", "/hazards", { token: w.token, body: { id: crypto.randomUUID(), jobsiteId: s.id, category: "Vehicle intrusion", severity: "critical", note: "=HYPERLINK(\"x\") car entered", latitude: 40.1, longitude: -83.2 } });
  await t.call("POST", "/hazards", { token: w.token, body: { id: crypto.randomUUID(), jobsiteId: s.id, category: "Vehicle intrusion", severity: "high", note: "Second intrusion at taper", nearMiss: true } });
  assert.equal((await t.call("GET", "/analytics", { token: w.token })).status, 403);
  const stats = await t.call("GET", "/analytics", { token: a.admin.token });
  assert.equal(stats.data.hazards.total, 2);
  assert.equal(stats.data.hazards.nearMisses, 1);
  assert.equal(stats.data.dataCompleteness.withLocation, 50);
  assert.match(stats.data.attention[0].reasons.join(), /2 vehicle intrusions/);
  assert.match(stats.data.caveat, /recorded/);
  const file = await t.call("GET", "/exports/hazards.csv", { token: a.admin.token });
  assert.match(file.headers.get("Content-Type"), /text\/csv/);
  assert.match(file.data, /"'=HYPERLINK/);
  assert.equal((await t.call("GET", "/company/audit", { token: w.token })).status, 403);
  const log = await t.call("GET", "/company/audit", { token: a.admin.token });
  assert.ok(log.data.entries.some((e) => e.action === "export.hazards"));
  assert.equal((await t.call("PUT", "/company/settings", { token: a.admin.token, body: { escalationMinutes: 99 } })).status, 400);
  const saved = await t.call("PUT", "/company/settings", { token: a.admin.token, body: { escalationMinutes: 5, escalateTo: "admins", missingCheckinMinutes: 20, heatCautionF: 88, heatDangerF: 100, windMph: 25, coldF: 10, locationRetentionDays: 30, weeklySummary: true } });
  assert.equal(saved.data.settings.escalationMinutes, 5);
});

test("notification settings mute routine topics but never safety ones; invitations set role and crew on join", async () => {
  const t = setup();
  const a = await t.company("Ana Admin", "Ana Paving");
  const s = await t.site(a.admin.token);
  const crewId = await t.crew(a.admin.token, s.id, []);
  const r = await t.call("POST", "/company/invitations", { token: a.admin.token, body: { people: [
    { name: "Fran Foreman", email: "fran.foreman@example.test", role: "foreman", crewId },
    { name: "Bad", email: "not-an-email" },
  ] } });
  assert.equal(r.data.added, 1);
  assert.equal(r.data.errors[0].row, 2);
  const fran = await t.join(a.joinCode, "Fran Foreman");
  const me = await t.call("GET", "/me", { token: fran.token });
  assert.equal(me.data.role, "foreman");
  const invites = await t.call("GET", "/company/invitations", { token: a.admin.token });
  assert.equal(invites.data.counts.joined, 1);

  await t.call("PUT", "/me/notification-settings", { token: fran.token, body: { schedule: true, announcements: true } });
  await t.call("POST", "/shifts", { token: a.admin.token, body: { jobsiteId: s.id, crewId, startsAt: hours(1), endsAt: hours(5) } });
  await t.call("POST", "/announcements", { token: a.admin.token, body: { title: "BBQ Friday", body: "Lunch on us" } });
  await t.call("POST", "/announcements", { token: a.admin.token, body: { title: "Read the new TCP", body: "Must read", requiresAck: true } });
  await t.call("POST", "/stop-work", { token: a.admin.token, body: { jobsiteId: s.id, reason: "Barrier gap" } });
  const kinds = (await t.inbox(fran.token)).map((n) => n.kind);
  assert.ok(!kinds.includes("shift.assigned"), "schedule muted");
  assert.ok(!kinds.includes("announcement.new"), "routine announcement muted");
  assert.ok(kinds.includes("ack.announcement"), "required reading still arrives");
  assert.ok(kinds.includes("stopwork.raised"), "safety topics cannot be muted");
});

test("weather: forecasts become plain indicators, severe warnings notify once, outages are shown", async () => {
  assert.equal(heatIndexF(96, 60), 116);
  const indicators = weatherIndicators([{ startTime: "x", heatIndexF: 105, windChillF: 96, windMph: 35, shortForecast: "Patchy fog then thunderstorms" }],
    { heatCautionF: 90, heatDangerF: 103, windMph: 30, coldF: 20 });
  assert.deepEqual(indicators.map((i) => i.kind + ":" + i.level), ["heat:danger", "wind:caution", "visibility:caution", "lightning:caution"]);
  assert.match(indicators.find((i) => i.kind === "lightning").message, /cannot see lightning/);

  let up = true;
  const calls = [];
  const fake = async (target) => {
    calls.push(target);
    if (!up) return new Response("down", { status: 503 });
    if (target.includes("/points/")) return Response.json({ properties: { forecastHourly: "https://api.weather.gov/gridpoints/ILN/1,2/forecast/hourly" } });
    if (target.includes("/alerts/")) return Response.json({ features: [{ properties: { id: "urn:1", event: "Severe Thunderstorm Warning", severity: "Severe", headline: "Storm until 5 PM" } }] });
    return Response.json({ properties: { periods: [{ startTime: "2026-07-01T15:00:00-04:00", temperature: 96, temperatureUnit: "F", windSpeed: "10 to 15 mph", relativeHumidity: { value: 60 }, probabilityOfPrecipitation: { value: 40 }, shortForecast: "Sunny" }] } });
  };
  const t = setup({ WEATHER_FETCH: fake, WEATHER: "on" });
  const a = await t.company("Ana Admin", "Ana Paving");
  const w = await t.join(a.joinCode, "Wes Worker");
  const s = await t.site(a.admin.token);
  await t.crew(a.admin.token, s.id, [w.id]);
  await t.call("POST", "/jobsites/" + s.id + "/check-in", { token: w.token, body: {} });
  const r = await t.call("GET", "/jobsites/" + s.id + "/weather", { token: w.token });
  assert.equal(r.data.weather.available, true);
  assert.equal(r.data.weather.hours[0].heatIndexF, 116);
  assert.equal(r.data.weather.indicators[0].level, "danger");
  assert.ok(calls.every((c) => c.startsWith("https://api.weather.gov/")));
  let result = await runAutomations(t.env);
  assert.equal(result.weatherWarnings, 1);
  assert.ok((await t.inbox(w.token)).some((n) => n.kind === "weather.warning"));
  result = await runAutomations(t.env);
  assert.equal(result.weatherWarnings, 0, "same warning is sent once");
  up = false;
  t.env.DB.raw.exec("UPDATE weather SET fetched_at = '2020-01-01T00:00:00.000Z'");
  const down = await t.call("GET", "/jobsites/" + s.id + "/weather?refresh=1", { token: a.admin.token });
  assert.equal(down.data.weather.outage, true);
  assert.equal(down.data.weather.available, true, "last good forecast stays visible with its age");
});
