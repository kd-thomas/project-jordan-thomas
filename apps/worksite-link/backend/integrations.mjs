// JORDAN platform, phase 3: integrations (API keys, webhooks, the public
// work-zone data feed), background retries, service health, support tickets
// and the JORDAN staff tools.
import {
  fail, now, uuid, json, text, oneOf, id, readJson, requireCompany, requireRole, audit, notify, companyRow, sha256, randomHex, SUPERVISORS,
} from "./platform.mjs";

const rows = async (env, sql, ...values) => (await env.DB.prepare(sql).bind(...values).all()).results;
const one = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).first();
const run = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).run();
const parse = (value, fallback) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };

export const API_SCOPES = {
  "jobsites:read": "Jobsites and their roadway details",
  "hazards:read": "Hazard and near-miss reports (no confidential reporter names)",
  "alerts:read": "Safety alerts (not drills)",
  "emergencies:read": "Emergencies and their status",
  "incidents:read": "Incident summaries (never injury details or restricted records)",
};
export const WEBHOOK_EVENTS = {
  "hazard.reported": "A hazard or near miss is reported",
  "alert.sent": "A safety alert is sent",
  "emergency.declared": "An emergency is declared",
  "emergency.closed": "An emergency is closed",
  "stopwork.raised": "Someone stops work",
  "incident.reported": "An incident record is opened",
};
// Minutes to wait before each retry. After the last one a delivery is dead.
const RETRY_MINUTES = [1, 5, 30, 120, 720];

// ---- Service health -------------------------------------------------------------

export async function recordServiceEvent(env, kind, ok, durationMs, detail) {
  await run(env, "INSERT INTO service_events (id, kind, ok, duration_ms, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    uuid(), kind, ok ? 1 : 0, durationMs ?? null, detail ? String(detail).slice(0, 300) : null, now());
}

// ---- Background jobs with retries and a dead-letter state --------------------------

export async function queueJob(env, kind, payload, error) {
  await run(env, "INSERT INTO jobs (id, kind, payload, attempts, next_attempt_at, last_error, created_at) VALUES (?, ?, ?, 1, ?, ?, ?)",
    uuid(), kind, JSON.stringify(payload), new Date(Date.now() + RETRY_MINUTES[0] * 6e4).toISOString(), error ? String(error.message ?? error).slice(0, 300) : null, now());
}

async function runJobs(env, at) {
  const due = await rows(env, "SELECT * FROM jobs WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT 50", at.toISOString());
  let done = 0, dead = 0;
  for (const job of due) {
    try {
      const payload = parse(job.payload, {});
      if (job.kind === "push") {
        if (!env.PUSH) throw new Error("Push is not set up.");
        await env.PUSH.send(env, payload.userIds ?? [], payload.message ?? {});
      } else throw new Error("Unknown job.");
      await run(env, "UPDATE jobs SET status = 'done', done_at = ? WHERE id = ?", now(), job.id);
      done++;
    } catch (error) {
      const attempts = job.attempts + 1;
      // Only the people whose phones were not reached are tried again.
      if (error.userIds) await run(env, "UPDATE jobs SET payload = ? WHERE id = ?", JSON.stringify({ ...parse(job.payload, {}), userIds: error.userIds }), job.id);
      const isDead = attempts > RETRY_MINUTES.length;
      await run(env, "UPDATE jobs SET attempts = ?, status = ?, next_attempt_at = ?, last_error = ? WHERE id = ?",
        attempts, isDead ? "dead" : "pending", new Date(at.getTime() + (RETRY_MINUTES[attempts - 1] ?? 720) * 6e4).toISOString(), String(error.message).slice(0, 300), job.id);
      if (isDead) { dead++; await recordServiceEvent(env, "job.dead", false, null, job.kind + ": " + error.message); }
    }
  }
  return { jobsDone: done, jobsDead: dead };
}

// ---- Webhooks ------------------------------------------------------------------------

// Only public https addresses. No raw IPs, localhost or internal names, so a
// webhook cannot be pointed at JORDAN's own network.
export function safeWebhookUrl(value) {
  let u;
  try { u = new URL(String(value)); } catch { fail(400, "Enter a full https:// address."); }
  if (u.protocol !== "https:") fail(400, "Webhooks must use https://");
  if (u.username || u.password) fail(400, "Do not put a password in the address.");
  const host = u.hostname.toLowerCase();
  if (/^\[|^\d+\.\d+\.\d+\.\d+$/.test(host) || !host.includes(".") || /(^|\.)(localhost|local|internal|lan|home|corp)$/.test(host)) fail(400, "Use a public internet address.");
  if (u.port && u.port !== "443") fail(400, "Use the standard https port.");
  return u.toString();
}

export async function enqueueEvent(env, companyId, event, data) {
  const hooks = await rows(env, "SELECT id, events FROM webhooks WHERE company_id = ? AND active = 1 AND sandbox = 0", companyId);
  const targets = hooks.filter((h) => parse(h.events, []).includes(event));
  if (!targets.length) return 0;
  const stamp = now();
  const payload = JSON.stringify({ id: uuid(), event, createdAt: stamp, data });
  await env.DB.batch(targets.map((h) => env.DB.prepare(
    "INSERT INTO webhook_deliveries (id, webhook_id, company_id, event, payload, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(uuid(), h.id, companyId, event, payload, stamp, stamp)));
  return targets.length;
}

async function sign(secret, timestamp, body) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + body)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function deliver(env, delivery, hook, at = new Date()) {
  const send = env.WEBHOOK_FETCH ?? fetch;
  const timestamp = String(Math.floor(at.getTime() / 1000));
  let status = null, error = null;
  try {
    const response = await send(hook.url, {
      method: "POST", redirect: "manual",
      headers: {
        "Content-Type": "application/json", "User-Agent": "JORDAN-Webhooks/1",
        "X-JORDAN-Event": delivery.event, "X-JORDAN-Delivery": delivery.id,
        "X-JORDAN-Signature": "t=" + timestamp + ",v1=" + await sign(hook.secret, timestamp, delivery.payload),
      },
      body: delivery.payload, signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
    });
    status = response.status;
    if (status < 200 || status >= 300) error = "Answered " + status;
  } catch (e) { error = String(e.message ?? e).slice(0, 200); }
  const attempts = delivery.attempts + 1;
  if (!error) {
    await run(env, "UPDATE webhook_deliveries SET status = 'delivered', attempts = ?, last_status = ?, last_error = NULL, delivered_at = ? WHERE id = ?", attempts, status, now(), delivery.id);
    await run(env, "UPDATE webhooks SET failing_since = NULL WHERE id = ?", hook.id);
    return true;
  }
  const isDead = attempts > RETRY_MINUTES.length;
  await run(env, "UPDATE webhook_deliveries SET status = ?, attempts = ?, last_status = ?, last_error = ?, next_attempt_at = ? WHERE id = ?",
    isDead ? "dead" : "failed", attempts, status, error, new Date(at.getTime() + (RETRY_MINUTES[attempts - 1] ?? 720) * 6e4).toISOString(), delivery.id);
  await run(env, "UPDATE webhooks SET failing_since = COALESCE(failing_since, ?) WHERE id = ?", now(), hook.id);
  if (isDead) {
    const admins = (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role = 'admin'", hook.company_id)).map((r) => r.user_id);
    await notify(env, hook.company_id, admins, { kind: "integration.failed", title: "A webhook stopped delivering", body: hook.url.slice(0, 120) + " did not accept " + delivery.event + " after " + attempts + " tries.", link: "/integrations" });
  }
  return false;
}

async function runDeliveries(env, at) {
  const due = await rows(env,
    "SELECT d.*, w.url, w.secret, w.active, w.company_id AS hook_company FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id " +
    "WHERE d.status IN ('pending', 'failed') AND d.next_attempt_at <= ? ORDER BY d.created_at LIMIT 100", at.toISOString());
  let delivered = 0;
  for (const d of due) {
    if (!d.active) continue;
    if (await deliver(env, d, { id: d.webhook_id, url: d.url, secret: d.secret, company_id: d.hook_company }, at)) delivered++;
  }
  return { webhooksDelivered: delivered, webhooksTried: due.length };
}

export async function runIntegrationAutomations(env, at = new Date()) {
  const started = Date.now();
  const summary = { ...(await runDeliveries(env, at)), ...(await runJobs(env, at)) };
  // Keep a month of delivery history and service events.
  const cutoff = new Date(at.getTime() - 30 * 864e5).toISOString();
  await run(env, "DELETE FROM webhook_deliveries WHERE created_at < ? AND status IN ('delivered', 'dead')", cutoff);
  await run(env, "DELETE FROM service_events WHERE created_at < ?", cutoff);
  await run(env, "DELETE FROM jobs WHERE created_at < ? AND status IN ('done', 'dead')", cutoff);
  await recordServiceEvent(env, "automations", true, Date.now() - started, JSON.stringify(summary));
  return summary;
}

// ---- Integration settings (company admins) ------------------------------------------------

async function overview(env, ctx) {
  requireRole(ctx, ["admin"]);
  const keys = await rows(env, "SELECT id, name, prefix, scopes, sandbox, created_at, last_used_at, expires_at, revoked_at FROM api_keys WHERE company_id = ? ORDER BY revoked_at IS NOT NULL, created_at DESC", ctx.companyId);
  const hooks = await rows(env,
    "SELECT w.id, w.url, w.events, w.active, w.sandbox, w.created_at, w.failing_since, " +
    "(SELECT COUNT(*) FROM webhook_deliveries d WHERE d.webhook_id = w.id AND d.status = 'delivered') AS delivered, " +
    "(SELECT COUNT(*) FROM webhook_deliveries d WHERE d.webhook_id = w.id AND d.status IN ('pending', 'failed')) AS waiting, " +
    "(SELECT COUNT(*) FROM webhook_deliveries d WHERE d.webhook_id = w.id AND d.status = 'dead') AS dead FROM webhooks w WHERE w.company_id = ? ORDER BY w.created_at DESC", ctx.companyId);
  const stamp = now();
  return json({
    scopes: API_SCOPES, events: WEBHOOK_EVENTS,
    keys: keys.map((k) => ({
      id: k.id, name: k.name, prefix: k.prefix, scopes: parse(k.scopes, []), sandbox: Boolean(k.sandbox), createdAt: k.created_at, lastUsedAt: k.last_used_at,
      expiresAt: k.expires_at, revoked: Boolean(k.revoked_at), expired: Boolean(k.expires_at && k.expires_at < stamp),
    })),
    webhooks: hooks.map((w) => ({
      id: w.id, url: w.url, events: parse(w.events, []), active: Boolean(w.active), sandbox: Boolean(w.sandbox), createdAt: w.created_at,
      health: w.failing_since ? "failing" : w.delivered ? "healthy" : "no deliveries yet", failingSince: w.failing_since,
      counts: { delivered: w.delivered, waiting: w.waiting, dead: w.dead },
    })),
    docs: "https://github.com/kd-thomas/project-jordan-thomas/blob/main/docs/api.md",
  });
}

async function createKey(request, env, ctx) {
  requireRole(ctx, ["admin"]);
  const input = await readJson(request);
  const scopes = Array.isArray(input.scopes) ? [...new Set(input.scopes.filter((s) => s in API_SCOPES))] : [];
  if (!scopes.length) fail(400, "Pick at least one thing this key can read.");
  const days = input.expiresInDays ? Math.max(1, Math.min(730, Number(input.expiresInDays) || 365)) : null;
  return json(await issueKey(env, ctx, text(input.name, 60, { required: true, field: "Name" }), scopes, input.sandbox === true, days), 201);
}

async function issueKey(env, ctx, name, scopes, sandbox, days) {
  const key = (sandbox ? "jk_test_" : "jk_live_") + randomHex(24);
  const keyId = uuid();
  await run(env, "INSERT INTO api_keys (id, company_id, name, prefix, key_hash, scopes, sandbox, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    keyId, ctx.companyId, name, key.slice(0, 12), await sha256(key), JSON.stringify(scopes), sandbox ? 1 : 0, ctx.userId, now(),
    days ? new Date(Date.now() + days * 864e5).toISOString() : null);
  await audit(env.DB, ctx, "integration.key_created", "api_key", keyId, name);
  return { id: keyId, key, note: "Copy this key now. JORDAN shows it only once." };
}

async function rotateKey(env, ctx, keyId) {
  requireRole(ctx, ["admin"]);
  const k = await companyRow(env.DB, ctx, "api_keys", keyId, "Key");
  if (k.revoked_at) fail(409, "This key is already revoked.");
  await run(env, "UPDATE api_keys SET revoked_at = ? WHERE id = ?", now(), k.id);
  const days = k.expires_at ? Math.max(1, Math.round((Date.parse(k.expires_at) - Date.parse(k.created_at)) / 864e5)) : null;
  const fresh = await issueKey(env, ctx, k.name, parse(k.scopes, []), Boolean(k.sandbox), days);
  await audit(env.DB, ctx, "integration.key_rotated", "api_key", k.id);
  return json(fresh, 201);
}

async function revokeKey(env, ctx, keyId) {
  requireRole(ctx, ["admin"]);
  const k = await companyRow(env.DB, ctx, "api_keys", keyId, "Key");
  await run(env, "UPDATE api_keys SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?", now(), k.id);
  await audit(env.DB, ctx, "integration.key_revoked", "api_key", k.id);
  return json({ revoked: true });
}

async function saveWebhook(request, env, ctx, hookId) {
  requireRole(ctx, ["admin"]);
  const input = await readJson(request);
  const events = Array.isArray(input.events) ? [...new Set(input.events.filter((e) => e in WEBHOOK_EVENTS))] : [];
  if (!events.length) fail(400, "Pick at least one event.");
  const url = safeWebhookUrl(input.url);
  if (hookId) {
    const w = await companyRow(env.DB, ctx, "webhooks", hookId, "Webhook");
    await run(env, "UPDATE webhooks SET url = ?, events = ?, active = ? WHERE id = ?", url, JSON.stringify(events), input.active === false ? 0 : 1, w.id);
    await audit(env.DB, ctx, "integration.webhook_saved", "webhook", w.id);
    return json({ id: w.id });
  }
  const secret = "whsec_" + randomHex(24);
  hookId = uuid();
  await run(env, "INSERT INTO webhooks (id, company_id, url, events, secret, sandbox, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    hookId, ctx.companyId, url, JSON.stringify(events), secret, input.sandbox === true ? 1 : 0, ctx.userId, now());
  await audit(env.DB, ctx, "integration.webhook_created", "webhook", hookId);
  return json({ id: hookId, secret, note: "Use this secret to check the X-JORDAN-Signature header. JORDAN shows it only once." }, 201);
}

async function rotateWebhookSecret(env, ctx, hookId) {
  requireRole(ctx, ["admin"]);
  const w = await companyRow(env.DB, ctx, "webhooks", hookId, "Webhook");
  const secret = "whsec_" + randomHex(24);
  await run(env, "UPDATE webhooks SET secret = ? WHERE id = ?", secret, w.id);
  await audit(env.DB, ctx, "integration.webhook_secret_rotated", "webhook", w.id);
  return json({ secret });
}

async function deleteWebhook(env, ctx, hookId) {
  requireRole(ctx, ["admin"]);
  const w = await companyRow(env.DB, ctx, "webhooks", hookId, "Webhook");
  await run(env, "DELETE FROM webhooks WHERE id = ?", w.id);
  await audit(env.DB, ctx, "integration.webhook_deleted", "webhook", w.id);
  return json({ deleted: true });
}

async function testWebhook(env, ctx, hookId) {
  requireRole(ctx, ["admin"]);
  const w = await companyRow(env.DB, ctx, "webhooks", hookId, "Webhook");
  const stamp = now();
  const delivery = { id: uuid(), event: "test", attempts: 0, payload: JSON.stringify({ id: uuid(), event: "test", createdAt: stamp, data: { message: "Test delivery from JORDAN" } }) };
  await run(env, "INSERT INTO webhook_deliveries (id, webhook_id, company_id, event, payload, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    delivery.id, w.id, ctx.companyId, "test", delivery.payload, stamp, stamp);
  const ok = await deliver(env, delivery, w);
  const row = await one(env, "SELECT last_status, last_error FROM webhook_deliveries WHERE id = ?", delivery.id);
  // A test never retries.
  if (!ok) await run(env, "UPDATE webhook_deliveries SET status = 'dead' WHERE id = ?", delivery.id);
  return json({ delivered: ok, status: row.last_status, error: row.last_error });
}

async function listDeliveries(env, ctx, hookId) {
  requireRole(ctx, ["admin"]);
  const w = await companyRow(env.DB, ctx, "webhooks", hookId, "Webhook");
  const list = await rows(env, "SELECT id, event, status, attempts, last_status AS lastStatus, last_error AS lastError, created_at AS createdAt, delivered_at AS deliveredAt, next_attempt_at AS nextAttemptAt FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at DESC LIMIT 100", w.id);
  return json({ deliveries: list });
}

async function retryDelivery(env, ctx, deliveryId) {
  requireRole(ctx, ["admin"]);
  const d = await companyRow(env.DB, ctx, "webhook_deliveries", deliveryId, "Delivery");
  if (d.status === "delivered") fail(409, "That one was delivered.");
  await run(env, "UPDATE webhook_deliveries SET status = 'pending', attempts = 0, next_attempt_at = ? WHERE id = ?", now(), d.id);
  return json({ queued: true });
}

// ---- Integration API (API key) -------------------------------------------------------------

export async function apiKeyContext(request, env) {
  const key = request.headers.get("Authorization")?.match(/^Bearer (jk_(?:live|test)_[a-f0-9]{48})$/)?.[1];
  if (!key) fail(401, "Send an API key as: Authorization: Bearer jk_...");
  const k = await one(env, "SELECT * FROM api_keys WHERE key_hash = ?", await sha256(key));
  if (!k || k.revoked_at || (k.expires_at && k.expires_at < now())) fail(401, "This API key is not valid.");
  // Record last use at most once a minute.
  if (!k.last_used_at || Date.now() - Date.parse(k.last_used_at) > 6e4) await run(env, "UPDATE api_keys SET last_used_at = ? WHERE id = ?", now(), k.id);
  return { companyId: k.company_id, keyId: k.id, scopes: new Set(parse(k.scopes, [])), sandbox: Boolean(k.sandbox), prefix: k.prefix };
}

function since(url) {
  const value = url.searchParams.get("since");
  if (!value) return new Date(Date.now() - 7 * 864e5).toISOString();
  const t = Date.parse(value);
  if (!Number.isFinite(t)) fail(400, "since must be an ISO 8601 time.");
  return new Date(t).toISOString();
}

const SAMPLE = {
  jobsites: [{ id: "00000000-0000-4000-8000-000000000001", name: "Sample bridge deck repair", status: "active", latitude: 39.96, longitude: -83.0, routeName: "SR-315", direction: "northbound", startMilepost: 2.1, endMilepost: 3.4 }],
  hazards: [{ id: "00000000-0000-4000-8000-000000000002", jobsiteId: "00000000-0000-4000-8000-000000000001", category: "Vehicle intrusion", severity: "high", nearMiss: true, status: "open", reportedAt: "2026-01-01T14:00:00.000Z" }],
  alerts: [{ id: "00000000-0000-4000-8000-000000000003", jobsiteId: "00000000-0000-4000-8000-000000000001", severity: "warning", title: "Speeding traffic at the taper", createdAt: "2026-01-01T14:01:00.000Z" }],
  emergencies: [], incidents: [],
};

async function integrationApi(request, env, url, path) {
  const key = await apiKeyContext(request, env);
  const resource = path.replace(/^\/ext\//, "");
  const scope = { jobsites: "jobsites:read", hazards: "hazards:read", alerts: "alerts:read", emergencies: "emergencies:read", incidents: "incidents:read" }[resource];
  if (!scope) fail(404, "Not found.");
  if (!key.scopes.has(scope)) fail(403, "This key cannot read " + resource + ".");
  await audit(env.DB, { companyId: key.companyId, userId: null }, "integration.read", "api_key", key.keyId, resource);
  if (key.sandbox) return json({ sandbox: true, data: SAMPLE[resource] });
  const from = since(url);
  const c = key.companyId;
  let data;
  if (resource === "jobsites") {
    data = (await rows(env, "SELECT id, name, status, latitude, longitude, route_name, direction, start_milepost, end_milepost, lanes_closed, lanes_total, updated_at FROM jobsites WHERE company_id = ? ORDER BY name", c))
      .map((j) => ({ id: j.id, name: j.name, status: j.status, latitude: j.latitude, longitude: j.longitude, routeName: j.route_name, direction: j.direction, startMilepost: j.start_milepost, endMilepost: j.end_milepost, lanesClosed: j.lanes_closed, lanesTotal: j.lanes_total, updatedAt: j.updated_at }));
  } else if (resource === "hazards") {
    data = (await rows(env, "SELECT id, jobsite_id, category, severity, near_miss, status, latitude, longitude, reported_at, updated_at FROM hazards WHERE company_id = ? AND updated_at >= ? ORDER BY updated_at LIMIT 500", c, from))
      .map((h) => ({ id: h.id, jobsiteId: h.jobsite_id, category: h.category, severity: h.severity, nearMiss: Boolean(h.near_miss), status: h.status, latitude: h.latitude, longitude: h.longitude, reportedAt: h.reported_at, updatedAt: h.updated_at }));
  } else if (resource === "alerts") {
    data = (await rows(env, "SELECT id, jobsite_id, severity, title, created_at, ended_at FROM alerts WHERE company_id = ? AND drill = 0 AND created_at >= ? ORDER BY created_at LIMIT 500", c, from))
      .map((a) => ({ id: a.id, jobsiteId: a.jobsite_id, severity: a.severity, title: a.title, createdAt: a.created_at, endedAt: a.ended_at }));
  } else if (resource === "emergencies") {
    data = (await rows(env, "SELECT id, jobsite_id, type, declared_at, closed_at, work_may_resume FROM emergencies WHERE company_id = ? AND drill = 0 AND declared_at >= ? ORDER BY declared_at LIMIT 200", c, from))
      .map((e) => ({ id: e.id, jobsiteId: e.jobsite_id, type: e.type, declaredAt: e.declared_at, closedAt: e.closed_at, workMayResume: e.work_may_resume === null ? null : Boolean(e.work_may_resume) }));
  } else {
    data = (await rows(env, "SELECT id, jobsite_id, type, severity, status, occurred_at FROM incidents WHERE company_id = ? AND restricted = 0 AND occurred_at >= ? ORDER BY occurred_at LIMIT 200", c, from))
      .map((i) => ({ id: i.id, jobsiteId: i.jobsite_id, type: i.type, severity: i.severity, status: i.status, occurredAt: i.occurred_at }));
  }
  return json({ data, since: resource === "jobsites" ? null : from });
}

// ---- Public work-zone data feed (WZDx v4.2 shape) ------------------------------------------------
// Published only for jobsites a supervisor marked "publish", with a drawn
// zone or route line. No people, no reports, no names of workers.

const WZDX_DIRECTION = { northbound: "northbound", southbound: "southbound", eastbound: "eastbound", westbound: "westbound", inner_loop: "inner-loop", outer_loop: "outer-loop", both: "undefined" };

async function wzdxFeed(env, url, companyId) {
  const company = await one(env, "SELECT id, name FROM companies WHERE id = ?", id(companyId, "Feed"));
  if (!company) fail(404, "No such feed.");
  const sites = await rows(env, "SELECT * FROM jobsites WHERE company_id = ? AND publish_feed = 1 AND status IN ('active', 'planned', 'paused') AND archived_at IS NULL", company.id);
  const features = [];
  for (const s of sites) {
    const shapes = await rows(env, "SELECT kind, points FROM map_features WHERE company_id = ? AND jobsite_id = ? AND kind IN ('access_route', 'zone')", company.id, s.id);
    const line = shapes.find((f) => f.kind === "access_route") ?? shapes.find((f) => f.kind === "zone");
    const points = parse(line?.points, []);
    if (points.length < 2 && s.latitude === null) continue;
    const coordinates = (points.length >= 2 ? points : [[s.latitude, s.longitude], [s.latitude, s.longitude]]).map(([lat, lng]) => [lng, lat]);
    const vehicleImpact = !s.lanes_total || !s.lanes_closed ? "unknown" : s.lanes_closed >= s.lanes_total ? "all-lanes-closed" : "some-lanes-closed";
    features.push({
      type: "Feature", id: s.id,
      properties: {
        core_details: {
          event_type: "work-zone", data_source_id: company.id, road_names: [s.route_name || s.roadway || s.name].filter(Boolean),
          direction: WZDX_DIRECTION[s.direction] ?? "unknown", name: s.name, update_date: s.updated_at,
        },
        start_date: s.created_at, end_date: null, is_start_date_verified: false, is_end_date_verified: false,
        is_start_position_verified: false, is_end_position_verified: false,
        location_method: "channel-device-method", vehicle_impact: vehicleImpact,
        ...(s.start_milepost !== null ? { beginning_milepost: s.start_milepost } : {}),
        ...(s.end_milepost !== null ? { ending_milepost: s.end_milepost } : {}),
        ...(s.speed_limit_mph ? { reduced_speed_limit_kph: Math.round(s.speed_limit_mph * 1.609) } : {}),
        worker_presence: { are_workers_present: s.status === "active", method: "check-in-app", worker_presence_last_confirmed_date: s.updated_at },
        status: s.status === "paused" ? "pending" : s.status === "planned" ? "planned" : "active",
      },
      geometry: { type: "LineString", coordinates },
    });
  }
  const stamp = now();
  return new Response(JSON.stringify({
    feed_info: {
      publisher: company.name, version: "4.2", update_date: stamp, update_frequency: 300,
      contact_name: company.name, license: "https://creativecommons.org/publicdomain/zero/1.0/",
      data_sources: [{ data_source_id: company.id, organization_name: company.name, update_date: stamp, location_method: "channel-device-method" }],
    },
    type: "FeatureCollection", features,
  }), { headers: { "Content-Type": "application/geo+json", "Cache-Control": "public, max-age=60", "Access-Control-Allow-Origin": "*" } });
}

// ---- Service status (public) and system health (admins) -----------------------------------------

async function publicStatus(env) {
  const lastRun = await one(env, "SELECT created_at, ok FROM service_events WHERE kind = 'automations' ORDER BY created_at DESC LIMIT 1");
  const errors = await one(env, "SELECT COUNT(*) AS n FROM service_events WHERE kind = 'api.error' AND created_at > ?", new Date(Date.now() - 36e5).toISOString());
  const notices = await rows(env, "SELECT id, severity, title, body, starts_at AS startsAt, ends_at AS endsAt FROM platform_notices WHERE starts_at <= ? AND (ends_at IS NULL OR ends_at > ?) ORDER BY starts_at DESC", now(), now());
  const automationsLate = !lastRun || Date.now() - Date.parse(lastRun.created_at) > 15 * 6e4;
  const state = notices.some((n) => n.severity === "outage") ? "outage" : (notices.some((n) => n.severity === "degraded") || automationsLate || errors.n > 20) ? "degraded" : "operational";
  return json({
    state, checkedAt: now(), api: "up", automationsLastRun: lastRun?.created_at ?? null, automationsLate, notices,
    note: "This page shows whether the JORDAN service is running. It says nothing about conditions at any jobsite.",
  });
}

async function systemHealth(env, ctx) {
  requireRole(ctx, ["admin"]);
  const day = new Date(Date.now() - 864e5).toISOString();
  const lastRun = await one(env, "SELECT created_at, duration_ms FROM service_events WHERE kind = 'automations' ORDER BY created_at DESC LIMIT 1");
  const weather = await one(env, "SELECT COUNT(*) AS sites, SUM(error IS NOT NULL) AS failing, MAX(fetched_at) AS last FROM weather w JOIN jobsites j ON j.id = w.jobsite_id WHERE j.company_id = ?", ctx.companyId);
  const alerts = await one(env,
    "SELECT COUNT(*) AS receipts, SUM(r.seen_at IS NOT NULL) AS seen, SUM(r.acknowledged_at IS NOT NULL) AS acked FROM alert_receipts r JOIN alerts a ON a.id = r.alert_id WHERE a.company_id = ? AND a.created_at > ? AND a.drill = 0",
    ctx.companyId, new Date(Date.now() - 7 * 864e5).toISOString());
  const hooks = await one(env, "SELECT COUNT(*) AS total, SUM(failing_since IS NOT NULL) AS failing FROM webhooks WHERE company_id = ? AND active = 1", ctx.companyId);
  const dead = await one(env, "SELECT COUNT(*) AS n FROM webhook_deliveries WHERE company_id = ? AND status = 'dead' AND created_at > ?", ctx.companyId, day);
  const errors = await one(env, "SELECT COUNT(*) AS n FROM service_events WHERE kind = 'api.error' AND created_at > ?", day);
  const slow = await one(env, "SELECT COUNT(*) AS n, MAX(duration_ms) AS worst FROM service_events WHERE kind = 'api.slow' AND created_at > ?", day);
  const devices = await one(env, "SELECT COUNT(*) AS n FROM devices d JOIN memberships m ON m.user_id = d.user_id WHERE m.company_id = ? AND m.status = 'active'", ctx.companyId);
  const lateMinutes = lastRun ? Math.round((Date.now() - Date.parse(lastRun.created_at)) / 6e4) : null;
  const checks = [
    { name: "Automations (reminders, escalations, weather)", ok: lateMinutes !== null && lateMinutes <= 15, detail: lastRun ? "Last ran " + lateMinutes + " min ago, took " + lastRun.duration_ms + " ms" : "Has not run yet" },
    { name: "Push notifications", ok: Boolean(env.PUSH), detail: env.PUSH ? devices.n + " phones registered" : "Not set up. Alerts arrive only while the app is open." },
    { name: "Weather", ok: !weather.failing, detail: weather.sites ? weather.sites + " jobsites, " + (weather.failing ?? 0) + " not updating" : "No jobsites with weather yet" },
    { name: "Alert delivery (7 days)", ok: true, detail: alerts.receipts ? Math.round(((alerts.seen ?? 0) / alerts.receipts) * 100) + "% seen, " + Math.round(((alerts.acked ?? 0) / alerts.receipts) * 100) + "% confirmed" : "No alerts sent" },
    { name: "Webhooks", ok: !hooks.failing && !dead.n, detail: hooks.total ? hooks.total + " active, " + (hooks.failing ?? 0) + " failing, " + dead.n + " gave up today" : "None set up" },
    { name: "Service errors (24 hours, all companies)", ok: errors.n < 20, detail: errors.n + " errors" },
    { name: "Slow requests (24 hours, all companies)", ok: slow.n < 50, detail: slow.n ? slow.n + " took over 1.5 s, slowest " + (slow.worst / 1000).toFixed(1) + " s" : "None" },
  ];
  return json({ checks, checkedAt: now() });
}

// ---- Support tickets ------------------------------------------------------------------------

async function myTickets(env, ctx) {
  const list = await rows(env, "SELECT id, subject, status, created_at AS createdAt, updated_at AS updatedAt FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50", ctx.userId);
  return json({ tickets: list });
}

async function openTicket(request, env, ctx) {
  const input = await readJson(request);
  const ticketId = uuid();
  const stamp = now();
  const diagnostics = input.includeDiagnostics === true && input.diagnostics && typeof input.diagnostics === "object" ? JSON.stringify(input.diagnostics).slice(0, 4000) : null;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO support_tickets (id, company_id, user_id, subject, diagnostics, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(ticketId, ctx.companyId, ctx.userId, text(input.subject, 120, { required: true, field: "Subject" }), diagnostics, stamp, stamp),
    env.DB.prepare("INSERT INTO support_messages (id, ticket_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(uuid(), ticketId, ctx.userId, text(input.body, 4000, { required: true, field: "Message" }), stamp),
  ]);
  return json({ id: ticketId }, 201);
}

async function ticket(env, ctx, ticketId, staff) {
  const t = await one(env, "SELECT t.*, u.name AS user_name, c.name AS company_name FROM support_tickets t LEFT JOIN users u ON u.id = t.user_id LEFT JOIN companies c ON c.id = t.company_id WHERE t.id = ?", id(ticketId));
  if (!t || (!staff && t.user_id !== ctx.userId)) fail(404, "Ticket not found.");
  const messages = await rows(env, "SELECT m.body, m.from_staff AS fromStaff, m.created_at AS createdAt, u.name FROM support_messages m LEFT JOIN users u ON u.id = m.author_id WHERE m.ticket_id = ? ORDER BY m.created_at", t.id);
  return json({
    ticket: { id: t.id, subject: t.subject, status: t.status, createdAt: t.created_at, ...(staff ? { userName: t.user_name, companyName: t.company_name, diagnostics: parse(t.diagnostics, null) } : {}) },
    messages: messages.map((m) => ({ ...m, fromStaff: Boolean(m.fromStaff), name: m.fromStaff ? "JORDAN support" : m.name })),
  });
}

async function replyTicket(request, env, ctx, ticketId, staff) {
  const t = await one(env, "SELECT * FROM support_tickets WHERE id = ?", id(ticketId));
  if (!t || (!staff && t.user_id !== ctx.userId)) fail(404, "Ticket not found.");
  const input = await readJson(request);
  const status = staff ? oneOf(input.status, ["open", "waiting", "closed"], "Status", "waiting") : "open";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO support_messages (id, ticket_id, author_id, from_staff, body, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(uuid(), t.id, ctx.userId, staff ? 1 : 0, text(input.body, 4000, { required: true, field: "Message" }), now()),
    env.DB.prepare("UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?").bind(status, now(), t.id),
  ]);
  if (staff && t.user_id && t.company_id) {
    await notify(env, t.company_id, [t.user_id], { kind: "support.reply", title: "JORDAN support replied", body: t.subject, link: "/support/" + t.id });
  }
  return ticket(env, ctx, t.id, staff);
}

// ---- Support access a company grants, and the staff tools --------------------------------------

async function listSupportAccess(env, ctx) {
  requireRole(ctx, ["admin"]);
  const list = await rows(env, "SELECT a.*, u.name AS granted_by_name FROM support_access a LEFT JOIN users u ON u.id = a.granted_by WHERE a.company_id = ? ORDER BY a.created_at DESC LIMIT 20", ctx.companyId);
  const stamp = now();
  return json({ grants: list.map((g) => ({ id: g.id, reason: g.reason, grantedBy: g.granted_by_name, expiresAt: g.expires_at, active: !g.revoked_at && g.expires_at > stamp, createdAt: g.created_at })) });
}

async function grantSupportAccess(request, env, ctx) {
  requireRole(ctx, ["admin"]);
  const input = await readJson(request);
  const hours = Math.max(1, Math.min(72, Number(input.hours) || 24));
  const grantId = uuid();
  await run(env, "INSERT INTO support_access (id, company_id, granted_by, reason, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    grantId, ctx.companyId, ctx.userId, text(input.reason, 300, { required: true, field: "Reason" }), new Date(Date.now() + hours * 36e5).toISOString(), now());
  await audit(env.DB, ctx, "support.access_granted", "support_access", grantId, hours + " hours");
  return listSupportAccess(env, ctx);
}

async function revokeSupportAccess(env, ctx, grantId) {
  requireRole(ctx, ["admin"]);
  const g = await companyRow(env.DB, ctx, "support_access", grantId, "Access");
  await run(env, "UPDATE support_access SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?", now(), g.id);
  await audit(env.DB, ctx, "support.access_revoked", "support_access", g.id);
  return listSupportAccess(env, ctx);
}

async function isStaff(env, ctx) {
  const listed = String(env.PLATFORM_STAFF_EMAILS ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (listed.length) {
    const u = await one(env, "SELECT email FROM users WHERE id = ?", ctx.userId);
    if (listed.includes(u?.email?.toLowerCase())) return true;
  }
  return Boolean(await one(env, "SELECT 1 FROM platform_staff WHERE user_id = ?", ctx.userId));
}

async function requireStaff(env, ctx) {
  if (!(await isStaff(env, ctx))) fail(404, "Not found.");
}

async function staffOverview(env, ctx) {
  await requireStaff(env, ctx);
  const companies = await rows(env,
    "SELECT c.id, c.name, c.created_at AS createdAt, (SELECT COUNT(*) FROM memberships m WHERE m.company_id = c.id AND m.status = 'active') AS people, " +
    "(SELECT COUNT(*) FROM jobsites j WHERE j.company_id = c.id AND j.status = 'active') AS activeJobsites, " +
    "(SELECT MAX(expires_at) FROM support_access a WHERE a.company_id = c.id AND a.revoked_at IS NULL AND a.expires_at > ?) AS supportAccessUntil FROM companies c ORDER BY c.created_at DESC LIMIT 200", now());
  const tickets = await rows(env, "SELECT t.id, t.subject, t.status, t.updated_at AS updatedAt, c.name AS companyName FROM support_tickets t LEFT JOIN companies c ON c.id = t.company_id WHERE t.status != 'closed' ORDER BY t.updated_at DESC LIMIT 100");
  const health = await rows(env, "SELECT kind, ok, duration_ms AS durationMs, detail, created_at AS createdAt FROM service_events ORDER BY created_at DESC LIMIT 50");
  const notices = await rows(env, "SELECT * FROM platform_notices ORDER BY created_at DESC LIMIT 20");
  const deadJobs = await one(env, "SELECT COUNT(*) AS n FROM jobs WHERE status = 'dead'");
  return json({ companies, tickets, health, notices, deadJobs: deadJobs.n });
}

// Staff see a company's summary only while that company has granted access.
// Every look is written to the company's own activity log.
async function staffCompany(env, ctx, companyId) {
  await requireStaff(env, ctx);
  const c = await one(env, "SELECT id, name, created_at, settings FROM companies WHERE id = ?", id(companyId));
  if (!c) fail(404, "Company not found.");
  const grant = await one(env, "SELECT id, expires_at FROM support_access WHERE company_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY expires_at DESC LIMIT 1", c.id, now());
  if (!grant) fail(403, "This company has not granted support access.");
  await audit(env.DB, { companyId: c.id, userId: ctx.userId }, "support.viewed", "company", c.id, "JORDAN support looked at the company summary");
  const count = async (sql) => (await one(env, sql, c.id)).n;
  return json({
    company: { id: c.id, name: c.name, createdAt: c.created_at }, accessUntil: grant.expires_at,
    counts: {
      people: await count("SELECT COUNT(*) AS n FROM memberships WHERE company_id = ? AND status = 'active'"),
      jobsites: await count("SELECT COUNT(*) AS n FROM jobsites WHERE company_id = ?"),
      openHazards: await count("SELECT COUNT(*) AS n FROM hazards WHERE company_id = ? AND status NOT IN ('resolved', 'verified')"),
      webhooks: await count("SELECT COUNT(*) AS n FROM webhooks WHERE company_id = ?"),
    },
    recentErrors: await rows(env, "SELECT d.event, d.last_error AS error, d.created_at AS createdAt FROM webhook_deliveries d WHERE d.company_id = ? AND d.status IN ('failed', 'dead') ORDER BY d.created_at DESC LIMIT 20", c.id),
  });
}

// Provisioning: staff create a company and a one-time admin invitation.
async function provisionCompany(request, env, ctx) {
  await requireStaff(env, ctx);
  const input = await readJson(request);
  const name = text(input.name, 120, { required: true, field: "Company name" });
  const email = text(input.adminEmail, 254, { required: true, field: "Admin email" }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "Enter a valid email.");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => alphabet[b % alphabet.length]).join("");
  const companyId = uuid();
  const inviteId = uuid();
  const stamp = now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO companies (id, name, join_code, created_at) VALUES (?, ?, ?, ?)").bind(companyId, name, code, stamp),
    env.DB.prepare("INSERT INTO invitations (id, company_id, email, name, role, invited_by, created_at) VALUES (?, ?, ?, ?, 'admin', ?, ?)")
      .bind(inviteId, companyId, email, text(input.adminName, 80) ?? email, ctx.userId, stamp),
  ]);
  await audit(env.DB, { companyId, userId: ctx.userId }, "company.provisioned", "company", companyId, "Created by JORDAN support");
  return json({ companyId, joinCode: code, inviteLink: "/#/join?code=" + code, note: "Send the admin this link. When they join with " + email + " they become the company admin." }, 201);
}

async function saveNotice(request, env, ctx) {
  await requireStaff(env, ctx);
  const input = await readJson(request);
  const noticeId = uuid();
  const starts = input.startsAt ? new Date(Date.parse(input.startsAt)).toISOString() : now();
  const ends = input.endsAt ? new Date(Date.parse(input.endsAt)).toISOString() : null;
  await run(env, "INSERT INTO platform_notices (id, severity, title, body, starts_at, ends_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    noticeId, oneOf(input.severity, ["info", "degraded", "outage"], "Severity"), text(input.title, 120, { required: true, field: "Title" }), text(input.body, 1000, { required: true, field: "Message" }), starts, ends, ctx.userId, now());
  return json({ id: noticeId }, 201);
}

async function endNotice(env, ctx, noticeId) {
  await requireStaff(env, ctx);
  await run(env, "UPDATE platform_notices SET ends_at = ? WHERE id = ?", now(), id(noticeId));
  return json({ ended: true });
}

// ---- Router ------------------------------------------------------------------------------------

export async function handleIntegrations(request, env, url, ctx, path, method) {
  let m;
  const route = (pattern) => path.match(pattern);
  if (!ctx) {
    if (path.startsWith("/ext/") && method === "GET") return integrationApi(request, env, url, path);
    if ((m = route(/^\/feed\/wzdx\/([a-f0-9-]{36})\.geojson$/)) && method === "GET") return wzdxFeed(env, url, m[1]);
    if (path === "/status" && method === "GET") return publicStatus(env);
    return null;
  }
  if (path === "/notices" && method === "GET") return json({ notices: (await (await publicStatus(env)).json()).notices });
  if (path === "/integrations" && method === "GET") return overview(env, ctx);
  if (path === "/integrations/keys" && method === "POST") return createKey(request, env, ctx);
  if ((m = route(/^\/integrations\/keys\/([^/]+)\/rotate$/)) && method === "POST") return rotateKey(env, ctx, m[1]);
  if ((m = route(/^\/integrations\/keys\/([^/]+)$/)) && method === "DELETE") return revokeKey(env, ctx, m[1]);
  if (path === "/integrations/webhooks" && method === "POST") return saveWebhook(request, env, ctx);
  if ((m = route(/^\/integrations\/webhooks\/([^/]+)$/))) {
    if (method === "PUT") return saveWebhook(request, env, ctx, m[1]);
    if (method === "DELETE") return deleteWebhook(env, ctx, m[1]);
  }
  if ((m = route(/^\/integrations\/webhooks\/([^/]+)\/test$/)) && method === "POST") return testWebhook(env, ctx, m[1]);
  if ((m = route(/^\/integrations\/webhooks\/([^/]+)\/secret$/)) && method === "POST") return rotateWebhookSecret(env, ctx, m[1]);
  if ((m = route(/^\/integrations\/webhooks\/([^/]+)\/deliveries$/)) && method === "GET") return listDeliveries(env, ctx, m[1]);
  if ((m = route(/^\/integrations\/deliveries\/([^/]+)\/retry$/)) && method === "POST") return retryDelivery(env, ctx, m[1]);
  if (path === "/company/health" && method === "GET") return systemHealth(env, ctx);
  if (path === "/company/support-access" && method === "GET") return listSupportAccess(env, ctx);
  if (path === "/company/support-access" && method === "POST") return grantSupportAccess(request, env, ctx);
  if ((m = route(/^\/company\/support-access\/([^/]+)$/)) && method === "DELETE") return revokeSupportAccess(env, ctx, m[1]);

  if (path === "/support/tickets" && method === "GET") return myTickets(env, ctx);
  if (path === "/support/tickets" && method === "POST") return openTicket(request, env, ctx);
  if ((m = route(/^\/support\/tickets\/([^/]+)$/)) && method === "GET") return ticket(env, ctx, m[1], false);
  if ((m = route(/^\/support\/tickets\/([^/]+)\/messages$/)) && method === "POST") return replyTicket(request, env, ctx, m[1], false);

  if (path === "/platform/me" && method === "GET") return json({ staff: await isStaff(env, ctx) });
  if (path === "/platform" && method === "GET") return staffOverview(env, ctx);
  if ((m = route(/^\/platform\/companies\/([^/]+)$/)) && method === "GET") return staffCompany(env, ctx, m[1]);
  if (path === "/platform/companies" && method === "POST") return provisionCompany(request, env, ctx);
  if ((m = route(/^\/platform\/tickets\/([^/]+)$/)) && method === "GET") { await requireStaff(env, ctx); return ticket(env, ctx, m[1], true); }
  if ((m = route(/^\/platform\/tickets\/([^/]+)\/messages$/)) && method === "POST") { await requireStaff(env, ctx); return replyTicket(request, env, ctx, m[1], true); }
  if (path === "/platform/notices" && method === "POST") return saveNotice(request, env, ctx);
  if ((m = route(/^\/platform\/notices\/([^/]+)\/end$/)) && method === "POST") return endNotice(env, ctx, m[1]);
  return null;
}
