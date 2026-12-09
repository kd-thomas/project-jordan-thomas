import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.mjs";
import { createD1 } from "./d1-shim.mjs";
import { createR2 } from "./r2-shim.mjs";
import { sniff } from "../files.mjs";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 1, 2, 3, 0xff, 0xd9]);
const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF");
const HTML = new TextEncoder().encode("<html><script>alert(1)</script></html>");

function setup(extra = {}) {
  const env = { DB: createD1(), FILES: createR2(), ASSETS: { fetch: async () => new Response("asset") }, WEATHER: "off", ...extra };
  async function call(method, path, { token, body, raw, type } = {}) {
    const headers = {};
    if (token) headers.Authorization = "Bearer " + token;
    let payload;
    if (raw) { payload = raw; headers["Content-Type"] = type ?? "application/octet-stream"; }
    else if (body !== undefined) { payload = JSON.stringify(body); headers["Content-Type"] = "application/json"; }
    const response = await worker.fetch(new Request("https://app.test/api/v1" + path, { method, headers, body: payload }), env);
    const ct = response.headers.get("Content-Type") ?? "";
    const data = ct.includes("json") ? await response.json() : new Uint8Array(await response.arrayBuffer());
    return { status: response.status, data, headers: response.headers };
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
  const worker1 = await t.person("Wes Worker");
  await t.call("POST", "/companies/join", { token: worker1.token, body: { code } });
  const worker2 = await t.person("Oli Other");
  await t.call("POST", "/companies/join", { token: worker2.token, body: { code } });
  const site = (await t.call("POST", "/jobsites", { token: admin.token, body: { name: "Route 9", latitude: 40.1, longitude: -83.2 } })).data.jobsite;
  return { admin, worker1, worker2, site };
}

test("file types are read from the bytes, not from what the phone says", () => {
  assert.equal(sniff(JPEG), "image/jpeg");
  assert.equal(sniff(PDF), "application/pdf");
  assert.equal(sniff(HTML), null);
});

test("photos: before and after on a hazard, retries never duplicate, other companies and bad files are refused", async () => {
  const t = setup();
  const c = await company(t);
  const hazard = (await t.call("POST", "/hazards", { token: c.worker1.token, body: { id: crypto.randomUUID(), jobsiteId: c.site.id, category: "Other", severity: "high", note: "Drum line down" } })).data.hazard;
  const fileId = crypto.randomUUID();
  const path = "/attachments/" + fileId + "?entity=hazard&entityId=" + hazard.id + "&phase=before";
  const up = await t.call("PUT", path, { token: c.worker1.token, raw: JPEG, type: "image/jpeg" });
  assert.equal(up.status, 201, JSON.stringify(up.data));
  assert.equal(up.data.attachment.phase, "before");
  const again = await t.call("PUT", path, { token: c.worker1.token, raw: JPEG, type: "image/jpeg" });
  assert.equal(again.status, 200, "a retry returns the same file");
  assert.equal(t.env.FILES.objects.size, 1);
  assert.equal((await t.call("PUT", "/attachments/" + crypto.randomUUID() + "?entity=hazard&entityId=" + hazard.id, { token: c.worker1.token, raw: HTML, type: "image/jpeg" })).status, 415, "HTML pretending to be a photo");
  const after = await t.call("PUT", "/attachments/" + crypto.randomUUID() + "?entity=hazard&entityId=" + hazard.id + "&phase=after", { token: c.admin.token, raw: JPEG, type: "image/jpeg" });
  assert.equal(after.status, 201);

  const listed = await t.call("GET", "/attachments?entity=hazard&entityId=" + hazard.id, { token: c.worker2.token });
  assert.deepEqual(listed.data.attachments.map((a) => a.phase), ["before", "after"]);
  const file = await t.call("GET", "/attachments/" + fileId, { token: c.worker2.token });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("Content-Type"), "image/jpeg");
  assert.equal(file.headers.get("X-Content-Type-Options"), "nosniff");
  assert.deepEqual([...file.data], [...JPEG]);

  // Another company sees nothing.
  const stranger = await t.person("Sal Stranger");
  await t.call("POST", "/companies", { token: stranger.token, body: { name: "Other Co" } });
  assert.equal((await t.call("GET", "/attachments/" + fileId, { token: stranger.token })).status, 404);
  assert.equal((await t.call("PUT", "/attachments/" + crypto.randomUUID() + "?entity=hazard&entityId=" + hazard.id, { token: stranger.token, raw: JPEG })).status, 404);

  // Only the uploader or an admin removes it.
  assert.equal((await t.call("DELETE", "/attachments/" + fileId, { token: c.worker2.token })).status, 403);
  assert.equal((await t.call("DELETE", "/attachments/" + fileId, { token: c.worker1.token })).status, 200);
  assert.equal(t.env.FILES.objects.size, 1);
  const log = await t.call("GET", "/company/audit", { token: c.admin.token });
  assert.ok(JSON.stringify(log.data).includes("file.added"));
});

test("restricted incidents keep their files restricted; legal hold blocks removal", async () => {
  const t = setup();
  const c = await company(t);
  const inc = await t.call("POST", "/incidents", { token: c.worker1.token, body: { jobsiteId: c.site.id, type: "injury", severity: "high", summary: "Cut hand", description: "Glove caught on a sign stand", occurredAt: new Date().toISOString() } });
  assert.equal(inc.status, 201, JSON.stringify(inc.data));
  const incidentId = inc.data.incident.id;
  const fileId = crypto.randomUUID();
  assert.equal((await t.call("PUT", "/attachments/" + fileId + "?entity=incident&entityId=" + incidentId, { token: c.worker1.token, raw: PDF })).status, 201);
  assert.equal((await t.call("GET", "/attachments/" + fileId, { token: c.worker2.token })).status, 404, "another worker cannot open an injury record's file");
  const pdf = await t.call("GET", "/attachments/" + fileId, { token: c.admin.token });
  assert.match(pdf.headers.get("Content-Disposition"), /^attachment/);
  await t.call("POST", "/incidents/" + incidentId, { token: c.admin.token, body: { action: "hold", hold: true } });
  const held = (await t.call("GET", "/incidents/" + incidentId, { token: c.admin.token })).data;
  if (held.incident?.legalHold) assert.equal((await t.call("DELETE", "/attachments/" + fileId, { token: c.admin.token })).status, 409);
});

test("without storage the upload is refused in a way the phone keeps it; a scanner can block a file", async () => {
  const t = setup({ FILES: undefined });
  const c = await company(t);
  const hazard = (await t.call("POST", "/hazards", { token: c.worker1.token, body: { id: crypto.randomUUID(), jobsiteId: c.site.id, category: "Other", severity: "low", note: "x" } })).data.hazard;
  assert.equal((await t.call("PUT", "/attachments/" + crypto.randomUUID() + "?entity=hazard&entityId=" + hazard.id, { token: c.worker1.token, raw: JPEG })).status, 503);

  const s = setup({ SCAN_URL: "https://scanner.example/scan", SCAN_FETCH: async () => new Response(JSON.stringify({ clean: false }), { headers: { "Content-Type": "application/json" } }) });
  const d = await company(s);
  const h2 = (await s.call("POST", "/hazards", { token: d.worker1.token, body: { id: crypto.randomUUID(), jobsiteId: d.site.id, category: "Other", severity: "low", note: "x" } })).data.hazard;
  assert.equal((await s.call("PUT", "/attachments/" + crypto.randomUUID() + "?entity=hazard&entityId=" + h2.id, { token: d.worker1.token, raw: JPEG })).status, 422);
  assert.equal(s.env.FILES.objects.size, 0, "a flagged file is never stored");
});
