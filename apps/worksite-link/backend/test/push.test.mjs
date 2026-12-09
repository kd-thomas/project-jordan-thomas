import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";
import worker from "../worker.mjs";
import { createD1 } from "./d1-shim.mjs";
import { runAutomations } from "../platform.mjs";

const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const APNS_KEY = ec.privateKey.export({ type: "pkcs8", format: "pem" });
const ACCOUNT = { client_email: "push@jordan-test.iam.gserviceaccount.com", private_key: rsa.privateKey.export({ type: "pkcs8", format: "pem" }), project_id: "jordan-test" };

// Plays Apple and Google. `answers` decides each phone's reply by token.
function fakePushServices(answers = {}) {
  const calls = [];
  const fetcher = async (url, init) => {
    const u = new URL(url);
    calls.push({ host: u.host, path: u.pathname, headers: init.headers, body: init.body });
    if (u.host === "oauth2.googleapis.com") {
      const assertion = new URLSearchParams(init.body).get("assertion");
      const [h, c, s] = assertion.split(".");
      const ok = createVerify("RSA-SHA256").update(h + "." + c).verify(rsa.publicKey, Buffer.from(s, "base64url"));
      return Response.json(ok ? { access_token: "ya29.test", expires_in: 3600 } : { error: "invalid_grant" }, { status: ok ? 200 : 400 });
    }
    const token = u.host.includes("apple") ? u.pathname.split("/").pop() : JSON.parse(init.body).message.token;
    const answer = answers[token] ?? 200;
    if (answer === "network") throw new TypeError("fetch failed");
    if (answer === 200) return new Response(u.host.includes("apple") ? null : JSON.stringify({ name: "projects/jordan-test/messages/1" }), { status: 200 });
    if (answer === 410) return Response.json({ reason: "Unregistered" }, { status: 410 });
    if (answer === 404) return Response.json({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 });
    return Response.json({ reason: "InternalServerError" }, { status: answer });
  };
  return { calls, fetcher };
}

function setup(extra = {}) {
  const env = { DB: createD1(), ASSETS: { fetch: async () => new Response("asset") }, WEATHER: "off", ...extra };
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

async function crew(t) {
  const admin = await t.person("Ana Admin");
  await t.call("POST", "/companies", { token: admin.token, body: { name: "Ana Paving" } });
  const code = (await t.call("GET", "/company", { token: admin.token })).data.company.joinCode;
  const workers = [];
  for (const name of ["Ios Ivy", "Droid Dee", "Gone Gus"]) {
    const w = await t.person(name);
    await t.call("POST", "/companies/join", { token: w.token, body: { code } });
    workers.push(w);
  }
  const site = (await t.call("POST", "/jobsites", { token: admin.token, body: { name: "Route 9", latitude: 40.1, longitude: -83.2 } })).data.jobsite;
  await t.call("POST", "/crews", { token: admin.token, body: { name: "Deck", jobsiteId: site.id, foremanUserId: admin.id, memberIds: workers.map((w) => w.id) } });
  return { admin, workers, site };
}

test("push stays off without secrets and says so", async () => {
  const t = setup();
  const { workers } = await crew(t);
  const reg = await t.call("POST", "/me/devices", { token: workers[0].token, body: { platform: "ios", token: "a".repeat(64) } });
  assert.equal(reg.data.pushConfigured, false);
  const test1 = await t.call("POST", "/me/devices/test", { token: workers[0].token });
  assert.equal(test1.data.configured, false);
});

test("alerts reach iPhones through Apple and Android phones through Firebase; dead phones are forgotten", async () => {
  const fake = fakePushServices({ ["c".repeat(64)]: 410 });
  const t = setup({ APNS_KEY, APNS_KEY_ID: "ABC123DEFG", APNS_TEAM_ID: "TEAM123456", FCM_SERVICE_ACCOUNT: JSON.stringify(ACCOUNT), PUSH_FETCH: fake.fetcher });
  const { admin, workers, site } = await crew(t);
  assert.equal((await t.call("POST", "/me/devices", { token: workers[0].token, body: { platform: "ios", token: "a".repeat(64) } })).data.pushConfigured, true);
  await t.call("POST", "/me/devices", { token: workers[1].token, body: { platform: "android", token: "fcm-token-1" } });
  await t.call("POST", "/me/devices", { token: workers[2].token, body: { platform: "ios", token: "c".repeat(64) } });
  const sent = await t.call("POST", "/alerts", { token: admin.token, body: { jobsiteId: site.id, severity: "emergency", title: "Vehicle in the work zone", body: "Move to the assembly point now." } });
  assert.equal(sent.status, 201, JSON.stringify(sent.data));

  const apple = fake.calls.filter((c) => c.host === "api.push.apple.com");
  assert.equal(apple.length, 2);
  const a = apple.find((c) => c.path.endsWith("a".repeat(64)));
  assert.equal(a.headers["apns-topic"], "com.projectjordanthomas.jordan");
  assert.equal(a.headers["apns-push-type"], "alert");
  assert.equal(a.headers["apns-priority"], "10");
  const [h, c, s] = a.headers.authorization.replace("bearer ", "").split(".");
  assert.equal(JSON.parse(Buffer.from(h, "base64url")).kid, "ABC123DEFG");
  assert.equal(JSON.parse(Buffer.from(c, "base64url")).iss, "TEAM123456");
  assert.ok(createVerify("SHA256").update(h + "." + c).verify({ key: ec.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")), "Apple token is signed with the .p8 key");
  const payload = JSON.parse(a.body);
  assert.equal(payload.aps.alert.title, "Vehicle in the work zone");
  assert.ok(payload.alertId);

  const google = fake.calls.find((c) => c.host === "fcm.googleapis.com");
  assert.equal(google.path, "/v1/projects/jordan-test/messages:send");
  assert.equal(google.headers.Authorization, "Bearer ya29.test");
  const message = JSON.parse(google.body).message;
  assert.equal(message.android.priority, "HIGH");
  assert.equal(message.android.notification.channel_id, "jordan-emergency");
  assert.equal(typeof message.data.alertId, "string");

  // Apple said the third phone is gone: it is no longer registered.
  const left = t.env.DB.raw.prepare("SELECT push_token FROM devices ORDER BY push_token").all().map((r) => r.push_token);
  assert.deepEqual(left, ["a".repeat(64), "fcm-token-1"]);

  // Test push to your own phone.
  const mine = await t.call("POST", "/me/devices/test", { token: workers[1].token });
  assert.equal(mine.data.sent, 1);
});

test("phones that could not be reached are tried again later, without re-sending to the rest", async () => {
  const answers = { ["a".repeat(64)]: "network" };
  const fake = fakePushServices(answers);
  const t = setup({ APNS_KEY, APNS_KEY_ID: "ABC123DEFG", APNS_TEAM_ID: "TEAM123456", APNS_SANDBOX: "true", FCM_SERVICE_ACCOUNT: ACCOUNT, PUSH_FETCH: fake.fetcher });
  const { admin, workers, site } = await crew(t);
  await t.call("POST", "/me/devices", { token: workers[0].token, body: { platform: "ios", token: "a".repeat(64) } });
  await t.call("POST", "/me/devices", { token: workers[1].token, body: { platform: "android", token: "fcm-token-1" } });
  await t.call("POST", "/alerts", { token: admin.token, body: { jobsiteId: site.id, severity: "warning", title: "Wind", body: "Gusts over 40 mph this afternoon." } });
  assert.ok(fake.calls.some((c) => c.host === "api.sandbox.push.apple.com"), "development builds go to Apple's sandbox");
  assert.equal(JSON.parse(fake.calls.find((c) => c.host === "fcm.googleapis.com").body).message.android.notification.channel_id, "jordan-alerts");
  const job = t.env.DB.raw.prepare("SELECT * FROM jobs WHERE kind = 'push'").get();
  assert.deepEqual(JSON.parse(job.payload).userIds, [workers[0].id]);

  delete answers["a".repeat(64)];
  const before = fake.calls.length;
  await runAutomations(t.env, new Date(Date.now() + 60 * 60e3));
  const retried = fake.calls.slice(before).filter((c) => c.host.includes("push.apple.com") || c.host === "fcm.googleapis.com");
  assert.equal(retried.length, 1);
  assert.ok(retried[0].path.endsWith("a".repeat(64)));
  assert.equal(t.env.DB.raw.prepare("SELECT status FROM jobs WHERE id = ?").get(job.id).status, "done");
});
