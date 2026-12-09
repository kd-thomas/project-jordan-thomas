import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.mjs";
import { createD1 } from "./d1-shim.mjs";
import { runAutomations } from "../platform.mjs";
import { phoneE164 } from "../messaging.mjs";

function fakeProviders() {
  const sent = [];
  const fetcher = async (url, init) => {
    const u = new URL(url);
    if (u.host === "api.resend.com") { const b = JSON.parse(init.body); sent.push({ kind: "email", to: b.to[0], subject: b.subject, text: b.text, from: b.from }); }
    else if (u.host === "api.twilio.com") { const b = new URLSearchParams(init.body); sent.push({ kind: "text", to: b.get("To"), from: b.get("From"), text: b.get("Body"), auth: init.headers.Authorization }); }
    else throw new Error("unexpected " + url);
    return Response.json({ id: "ok" });
  };
  return { sent, fetcher };
}

function setup(extra = {}) {
  const env = { DB: createD1(), ASSETS: { fetch: async () => new Response("asset") }, WEATHER: "off", ...extra };
  async function call(method, path, { token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = "Bearer " + token;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const r = await worker.fetch(new Request("https://app.test/api/v1" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    return { status: r.status, data: await r.json().catch(() => null) };
  }
  async function person(name, language = "en") {
    const r = await call("POST", "/auth/register", { body: { name, email: name.replace(/\s/g, ".").toLowerCase() + "@example.test", password: "correct horse battery", acceptTerms: true, language } });
    return { token: r.data.token, id: r.data.user.id, email: name.replace(/\s/g, ".").toLowerCase() + "@example.test" };
  }
  return { env, call, person };
}

const EMAIL = { EMAIL_FROM: "JORDAN <alerts@jordan.test>", RESEND_API_KEY: "re_test" };
const SMS = { TWILIO_ACCOUNT_SID: "AC123", TWILIO_AUTH_TOKEN: "secret", TWILIO_FROM: "+16145550100" };

test("phone numbers become textable numbers, or nothing", () => {
  assert.equal(phoneE164("(614) 555-0101"), "+16145550101");
  assert.equal(phoneE164("1 614 555 0101"), "+16145550101");
  assert.equal(phoneE164("+44 20 7946 0958"), "+442079460958");
  assert.equal(phoneE164("555-0101"), null);
});

test("without an email provider, reset says so and nothing is sent", async () => {
  const t = setup();
  assert.equal((await t.call("GET", "/meta")).data.emailConfigured, false);
  assert.equal((await t.call("POST", "/auth/reset/request", { body: { email: "x@example.test" } })).status, 503);
});

test("password reset: same answer for unknown emails, link works once, old sessions end", async () => {
  const mail = fakeProviders();
  const t = setup({ ...EMAIL, MESSAGE_FETCH: mail.fetcher, APP_ORIGIN: "https://app.jordan.test" });
  const ana = await t.person("Ana Admin");
  const unknown = await t.call("POST", "/auth/reset/request", { body: { email: "nobody@example.test" } });
  const known = await t.call("POST", "/auth/reset/request", { body: { email: ana.email } });
  assert.deepEqual(unknown.data, known.data);
  assert.equal(mail.sent.length, 1);
  assert.equal(mail.sent[0].to, ana.email);
  const token = mail.sent[0].text.match(/#\/reset\?token=([a-f0-9]+)/)[1];
  assert.ok(mail.sent[0].text.includes("https://app.jordan.test/#/reset?token="));

  assert.equal((await t.call("POST", "/auth/reset", { body: { token, password: "short" } })).status, 400);
  assert.equal((await t.call("POST", "/auth/reset", { body: { token, password: "a brand new passphrase" } })).status, 200);
  assert.equal((await t.call("GET", "/me", { token: ana.token })).status, 401, "old session is signed out");
  assert.equal((await t.call("POST", "/auth/reset", { body: { token, password: "another new passphrase" } })).status, 400, "link works once");
  assert.equal((await t.call("POST", "/auth/login", { body: { email: ana.email, password: "a brand new passphrase" } })).status, 200);
  assert.equal((await t.call("POST", "/auth/login", { body: { email: ana.email, password: "correct horse battery" } })).status, 401);
});

test("invitations go out by email, or by text when only texts are set up", async () => {
  const out = fakeProviders();
  const t = setup({ ...EMAIL, MESSAGE_FETCH: out.fetcher });
  const ana = await t.person("Ana Admin");
  await t.call("POST", "/companies", { token: ana.token, body: { name: "Ana Paving" } });
  const r = await t.call("POST", "/company/invitations", { token: ana.token, body: { people: [{ name: "Rosa Kim", email: "rosa@example.test", phone: "614 555 0101" }] } });
  assert.equal(r.data.emailed, 1);
  assert.match(out.sent[0].subject, /Ana Admin invited you to Ana Paving/);
  assert.match(out.sent[0].text, /join\?code=/);

  const out2 = fakeProviders();
  const t2 = setup({ ...SMS, MESSAGE_FETCH: out2.fetcher });
  const ben = await t2.person("Ben Boss");
  await t2.call("POST", "/companies", { token: ben.token, body: { name: "Ben Paving" } });
  const r2 = await t2.call("POST", "/company/invitations", { token: ben.token, body: { people: [{ name: "Rosa Kim", email: "rosa@example.test", phone: "(614) 555-0101" }] } });
  assert.equal(r2.data.texted, 1);
  assert.equal(out2.sent[0].to, "+16145550101");
  assert.equal(out2.sent[0].auth, "Basic " + btoa("AC123:secret"));
});

test("people who do not answer an emergency alert get a text, only when the company turned it on", async () => {
  const out = fakeProviders();
  const t = setup({ ...SMS, MESSAGE_FETCH: out.fetcher });
  const ana = await t.person("Ana Admin");
  await t.call("POST", "/companies", { token: ana.token, body: { name: "Ana Paving" } });
  const code = (await t.call("GET", "/company", { token: ana.token })).data.company.joinCode;
  const rosa = await t.person("Rosa Ruiz", "es");
  await t.call("POST", "/companies/join", { token: rosa.token, body: { code } });
  await t.call("PATCH", "/me", { token: rosa.token, body: { name: "Rosa Ruiz", phone: "614 555 0101", language: "es" } });
  const site = (await t.call("POST", "/jobsites", { token: ana.token, body: { name: "Route 9", latitude: 40.1, longitude: -83.2 } })).data.jobsite;
  await t.call("POST", "/crews", { token: ana.token, body: { name: "Deck", jobsiteId: site.id, foremanUserId: ana.id, memberIds: [rosa.id] } });

  const later = () => new Date(Date.now() + 10 * 60e3);
  await t.call("POST", "/alerts", { token: ana.token, body: { jobsiteId: site.id, severity: "emergency", title: "Vehicle in the work zone", body: "Move to the assembly point." } });
  await runAutomations(t.env, later());
  assert.equal(out.sent.length, 0, "off by default");

  const settings = (await t.call("GET", "/company/settings", { token: ana.token })).data.settings;
  await t.call("PUT", "/company/settings", { token: ana.token, body: { ...settings, textUnanswered: true } });
  await t.call("POST", "/alerts", { token: ana.token, body: { jobsiteId: site.id, severity: "emergency", title: "Crash near lane 2", body: "Stay behind the barrier." } });
  await runAutomations(t.env, later());
  assert.equal(out.sent.length, 1);
  assert.equal(out.sent[0].to, "+16145550101");
  assert.match(out.sent[0].text, /^JORDAN alerta de emergencia en Route 9: Crash near lane 2/);
});
