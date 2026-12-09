// JORDAN platform API, phase 1 core. Phase 2 workday features live in
// workday.mjs and plug in through handleWorkday and runWorkdayAutomations.
import { handleWorkday, runWorkdayAutomations, workdayHome, insideZone, companySettings, applyInvitation, mutedTopic } from "./workday.mjs";
import { handleCompanyPlatform, permissionsFor, enqueueEvent, recordServiceEvent, runCompanyAutomations } from "./company.mjs";
import { queueJob } from "./integrations.mjs";
import { handleFiles } from "./files.mjs";
import { localize } from "./localize.mjs";
import { messagingStatus, sendEmail, sendText, appOrigin } from "./messaging.mjs";
//
// Accounts, companies and roles, jobsites, crews and check-in, hazard
// reports, alerts and emergencies. Every company-owned query is scoped by
// the company on the caller's session, never by an id the client sends.

const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100000; // Cloudflare Workers' upper limit for PBKDF2.
export const ROLES = ["admin", "foreman", "worker"];
export const SUPERVISORS = ["admin", "foreman"];
export const HAZARD_CATEGORIES = [
  "Vehicle intrusion", "Speeding or dangerous driver", "Barrier or traffic-control failure",
  "Equipment or machinery", "Environmental", "PPE", "Unsafe work practice",
  "Crash", "Worker injury", "Other",
];
export const SEVERITIES = ["low", "medium", "high", "critical"];
const HAZARD_FLOW = {
  acknowledge: { from: ["open"], to: "acknowledged" },
  start: { from: ["open", "acknowledged"], to: "in_progress" },
  resolve: { from: ["open", "acknowledged", "in_progress"], to: "resolved" },
  verify: { from: ["resolved"], to: "verified" },
  reopen: { from: ["resolved", "verified"], to: "open" },
};
export const EMERGENCY_TYPES = {
  vehicle_intrusion: "Vehicle intrusion",
  medical: "Medical emergency",
  fire_evacuation: "Fire or evacuation",
  severe_weather: "Severe weather",
  other: "Emergency",
};
const ALERT_SEVERITIES = ["info", "warning", "emergency"];

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const fail = (status, message) => { throw new HttpError(status, message); };
export const now = () => new Date().toISOString();
export const uuid = () => crypto.randomUUID();
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
export const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));

export function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function sha256(text) {
  const data = text instanceof Uint8Array ? text : new TextEncoder().encode(text);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
}

export async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return hex(new Uint8Array(bits));
}

export function sameText(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---- Input checks -------------------------------------------------------

export function text(value, max, { required = false, field = "Field" } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) fail(400, field + " is required.");
    return null;
  }
  if (typeof value !== "string") fail(400, field + " must be text.");
  const trimmed = value.trim();
  if (required && !trimmed) fail(400, field + " is required.");
  if (trimmed.length > max) fail(400, field + " is too long.");
  return trimmed || null;
}

export function oneOf(value, options, field, fallback) {
  if (value === undefined || value === null || value === "") {
    if (fallback !== undefined) return fallback;
    fail(400, field + " is required.");
  }
  if (!options.includes(value)) fail(400, field + " is not valid.");
  return value;
}

function coordinate(value, limit) {
  if (value === undefined || value === null || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > limit) fail(400, "Location is not valid.");
  return number;
}

export function point(input, prefix = "") {
  const lat = coordinate(input[prefix ? prefix + "Latitude" : "latitude"], 90);
  const lng = coordinate(input[prefix ? prefix + "Longitude" : "longitude"], 180);
  if ((lat === null) !== (lng === null)) fail(400, "Location needs both latitude and longitude.");
  return [lat, lng];
}

export function id(value, field = "Id") {
  if (typeof value !== "string" || !/^[a-f0-9-]{36}$/.test(value)) fail(400, field + " is not valid.");
  return value;
}

export function isoTime(value, field) {
  if (value === undefined || value === null || value === "") return null;
  const date = new Date(value);
  if (typeof value !== "string" || Number.isNaN(date.getTime())) fail(400, field + " is not a valid time.");
  return date.toISOString();
}

export async function readJson(request) {
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    fail(415, "Send JSON.");
  }
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 64 * 1024) fail(413, "Request is too large.");
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Send a JSON object.");
  return body;
}

// ---- Sessions and access -----------------------------------------------

export async function limit(env, request, scope) {
  if (!env.AUTH_LIMITER) return;
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const { success } = await env.AUTH_LIMITER.limit({ key: scope + ":" + ip });
  if (!success) fail(429, "Too many attempts. Wait a minute and try again.");
}

export async function createSession(db, userId, companyId, deviceLabel) {
  const token = "jt_" + randomHex(32);
  const sessionId = uuid();
  const created = now();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  await db.prepare(
    "INSERT INTO sessions (id, token_hash, user_id, company_id, device_label, created_at, last_seen_at, expires_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(sessionId, await sha256(token), userId, companyId, deviceLabel, created, created, expires).run();
  return { token, sessionId, expiresAt: expires };
}

async function context(request, db) {
  const token = request.headers.get("Authorization")?.match(/^Bearer (jt_[a-f0-9]{64})$/)?.[1];
  if (!token) fail(401, "Sign in to continue.");
  const session = await db.prepare(
    "SELECT s.id, s.user_id AS userId, s.company_id AS companyId, s.expires_at AS expiresAt, s.last_seen_at AS lastSeenAt, " +
    "u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id " +
    "WHERE s.token_hash = ? AND s.revoked_at IS NULL"
  ).bind(await sha256(token)).first();
  if (!session || session.expiresAt < now()) fail(401, "Your session ended. Sign in again.");

  // Slide the session forward at most once an hour.
  if (Date.now() - Date.parse(session.lastSeenAt) > 36e5) {
    await db.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?")
      .bind(now(), new Date(Date.now() + SESSION_DAYS * 864e5).toISOString(), session.id).run();
  }

  let role = null;
  let grants = new Set();
  let adminLocked = false;
  if (session.companyId) {
    const membership = await db.prepare(
      "SELECT m.role, m.access_until AS accessUntil, m.org_unit_id AS orgUnitId, r.permissions, c.settings, u.mfa_enabled_at AS mfaOn " +
      "FROM memberships m JOIN companies c ON c.id = m.company_id JOIN users u ON u.id = m.user_id " +
      "LEFT JOIN custom_roles r ON r.id = m.custom_role_id AND r.company_id = m.company_id " +
      "WHERE m.user_id = ? AND m.company_id = ? AND m.status = 'active'"
    ).bind(session.userId, session.companyId).first();
    // Temporary and seasonal access ends on its own.
    if (membership && (!membership.accessUntil || membership.accessUntil > now())) {
      role = membership.role;
      grants = permissionsFor(membership.permissions);
      adminLocked = role === "admin" && !membership.mfaOn && companySettings(membership.settings).requireAdminMfa;
    }
  }
  return {
    sessionId: session.id,
    userId: session.userId,
    name: session.name,
    companyId: role ? session.companyId : null,
    role,
    grants,
    adminLocked,
  };
}

export function requireCompany(ctx) {
  if (!ctx.companyId) fail(403, "Join or create a company first.");
}

// A custom role can grant one named permission on top of the base role.
export function requireRole(ctx, roles, grant) {
  requireCompany(ctx);
  const allowed = roles.includes(ctx.role) || Boolean(grant && ctx.grants?.has(grant));
  if (!allowed) fail(403, "Your role cannot do that.");
  if (ctx.adminLocked && ctx.role === "admin" && !roles.includes("foreman") && !(grant && ctx.grants?.has(grant))) {
    fail(403, "Your company requires two-step sign-in for admins. Turn it on in Me, Security.");
  }
}

// Each company's activity log is a hash chain: every row stores the hash of
// the row before it, so editing or deleting a row is detectable.
export function auditHash(prev, row) {
  return sha256([prev ?? "", row.seq, row.id, row.company_id ?? "", row.user_id ?? "", row.action, row.entity, row.entity_id ?? "", row.created_at, row.detail ?? ""].join("|"));
}

export async function audit(db, ctx, action, entity, entityId, detail) {
  const companyId = ctx?.companyId ?? null;
  const last = await db.prepare(
    "SELECT seq, hash FROM audit_log WHERE " + (companyId ? "company_id = ?" : "company_id IS NULL") + " AND seq IS NOT NULL ORDER BY seq DESC LIMIT 1"
  ).bind(...(companyId ? [companyId] : [])).first();
  const row = {
    id: uuid(), company_id: companyId, user_id: ctx?.userId ?? null, action, entity, entity_id: entityId ?? null,
    created_at: now(), seq: (last?.seq ?? 0) + 1, detail: detail ? String(detail).slice(0, 500) : null,
  };
  const prev = last?.hash ?? null;
  const hash = await auditHash(prev, row);
  await db.prepare("INSERT INTO audit_log (id, company_id, user_id, action, entity, entity_id, created_at, seq, prev_hash, hash, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(row.id, row.company_id, row.user_id, action, entity, row.entity_id, row.created_at, row.seq, prev, hash, row.detail).run();
}

export async function supervisorsOf(db, companyId) {
  const { results } = await db.prepare(
    "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role IN ('admin', 'foreman')"
  ).bind(companyId).all();
  return results.map((r) => r.user_id);
}

export async function languagesOf(db, ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await db.prepare(`SELECT id, language FROM users WHERE id IN (${chunk.map(() => "?").join(",")})`).bind(...chunk).all();
    for (const r of results) out.set(r.id, r.language === "es" ? "es" : "en");
  }
  return out;
}

// Writes to each person's inbox, and sends a push when push is set up.
export async function notify(env, companyId, userIds, { kind, title, body, link }, exceptUserId) {
  let ids = [...new Set(userIds.filter(Boolean))].filter((u) => u !== exceptUserId);
  const topic = mutedTopic(kind);
  if (topic && ids.length) {
    const { results } = await env.DB.prepare(
      `SELECT user_id FROM notification_prefs WHERE company_id = ? AND topic = ? AND muted = 1 AND user_id IN (${ids.map(() => "?").join(",")})`
    ).bind(companyId, topic, ...ids).all();
    const muted = new Set(results.map((r) => r.user_id));
    ids = ids.filter((u) => !muted.has(u));
  }
  if (!ids.length) return 0;
  const stamp = now();
  // Each person gets the message in the language they chose in JORDAN.
  const languages = await languagesOf(env.DB, ids);
  const byLanguage = new Map();
  for (const userId of ids) {
    const language = languages.get(userId) ?? "en";
    if (!byLanguage.has(language)) byLanguage.set(language, { ids: [], title: localize(language, title), body: localize(language, body ?? "") });
    byLanguage.get(language).ids.push(userId);
  }
  const statements = [];
  for (const group of byLanguage.values()) {
    for (const userId of group.ids) statements.push(env.DB.prepare(
      "INSERT INTO notifications (id, company_id, user_id, kind, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(uuid(), companyId, userId, kind, group.title.slice(0, 120), group.body.slice(0, 500), link ?? null, stamp));
  }
  await env.DB.batch(statements);
  if (env.PUSH) {
    for (const group of byLanguage.values()) {
      const message = { title: group.title, body: group.body, link };
      await env.PUSH.send(env, group.ids, message).catch((e) => queueJob(env, "push", { userIds: e.userIds ?? group.ids, message }, e));
    }
  }
  return ids.length;
}

export async function companyRow(db, ctx, table, rowId, label) {
  const row = await db.prepare(`SELECT * FROM ${table} WHERE id = ? AND company_id = ?`)
    .bind(id(rowId), ctx.companyId).first();
  if (!row) fail(404, label + " not found.");
  return row;
}

function joinCode() {
  // No 0/O or 1/I so codes read cleanly over a radio.
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

// ---- Accounts -----------------------------------------------------------

async function register(request, env) {
  await limit(env, request, "register");
  const input = await readJson(request);
  const name = text(input.name, 80, { required: true, field: "Name" });
  const email = text(input.email, 254, { required: true, field: "Email" })?.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "Enter a valid email.");
  if (typeof input.password !== "string" || input.password.length < 10 || input.password.length > 200) {
    fail(400, "Use a password with at least 10 characters.");
  }
  if (input.acceptTerms !== true) fail(400, "Accept the terms and privacy policy to continue.");
  const language = oneOf(input.language, ["en", "es"], "Language", "en");

  const exists = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first();
  if (exists) fail(409, "An account already uses that email. Sign in instead.");

  const userId = uuid();
  const salt = randomHex(16);
  const created = now();
  await env.DB.prepare(
    "INSERT INTO users (id, email, name, password_hash, password_salt, language, terms_accepted_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(userId, email, name, await hashPassword(input.password, salt), salt, language, created, created).run();
  const session = await createSession(env.DB, userId, null, text(input.device, 80));
  await audit(env.DB, { userId }, "account.created", "user", userId);
  return json({ ...session, user: { id: userId, name, email } }, 201);
}

async function signIn(request, env) {
  await limit(env, request, "login");
  const input = await readJson(request);
  const email = text(input.email, 254, { required: true, field: "Email" }).toLowerCase();
  const user = await env.DB.prepare("SELECT id, name, email, password_hash, password_salt FROM users WHERE email = ?")
    .bind(email).first();
  // Hash even when the account is missing so timing does not reveal accounts.
  const hash = await hashPassword(String(input.password ?? ""), user?.password_salt ?? "00".repeat(16));
  if (!user || !sameText(hash, user.password_hash)) fail(401, "Email or password is incorrect.");

  // Two-step sign-in: hand back a short-lived challenge instead of a session.
  const mfa = await env.DB.prepare("SELECT mfa_enabled_at FROM users WHERE id = ?").bind(user.id).first();
  if (mfa?.mfa_enabled_at) {
    const challenge = uuid();
    await env.DB.prepare("INSERT INTO mfa_challenges (id, user_id, device_label, expires_at) VALUES (?, ?, ?, ?)")
      .bind(challenge, user.id, text(input.device, 80), new Date(Date.now() + 5 * 6e4).toISOString()).run();
    return json({ mfaRequired: true, challenge });
  }

  const membership = await env.DB.prepare(
    "SELECT company_id FROM memberships WHERE user_id = ? AND status = 'active' ORDER BY created_at LIMIT 1"
  ).bind(user.id).first();
  const session = await createSession(env.DB, user.id, membership?.company_id ?? null, text(input.device, 80));
  return json({ ...session, user: { id: user.id, name: user.name, email: user.email } });
}

// ---- Password reset by email ------------------------------------------------
// The answer is the same whether or not the email has an account, so the
// screen cannot be used to find out who uses JORDAN.
const RESET_MINUTES = 30;
async function requestReset(request, env) {
  await limit(env, request, "reset");
  if (!messagingStatus(env).email) fail(503, "Password reset by email is not set up yet. Ask your company admin or JORDAN support.");
  const input = await readJson(request);
  const email = text(input.email, 254, { required: true, field: "Email" }).toLowerCase();
  const user = await env.DB.prepare("SELECT id, name, language FROM users WHERE email = ?").bind(email).first();
  if (user) {
    const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ? AND created_at > ?")
      .bind(user.id, new Date(Date.now() - 3600e3).toISOString()).first();
    if (recent.n < 3) {
      const token = randomHex(32);
      await env.DB.prepare("INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
        .bind(await sha256(token), user.id, now(), new Date(Date.now() + RESET_MINUTES * 6e4).toISOString()).run();
      const link = appOrigin(env) + "/#/reset?token=" + token;
      const es = user.language === "es";
      await sendEmail(env, {
        to: email,
        subject: es ? "Restablecer su contraseña de JORDAN" : "Reset your JORDAN password",
        text: es
          ? "Hola " + user.name + ",\n\nPara elegir una contraseña nueva, abra este enlace en los próximos " + RESET_MINUTES + " minutos:\n" + link + "\n\nSi usted no lo pidió, ignore este correo. Su contraseña no cambia."
          : "Hi " + user.name + ",\n\nTo choose a new password, open this link within " + RESET_MINUTES + " minutes:\n" + link + "\n\nIf you did not ask for this, ignore this email. Your password stays the same.",
      });
    }
  }
  return json({ sent: true, message: "If that email has a JORDAN account, a reset link is on its way. Check your inbox." });
}

async function completeReset(request, env) {
  await limit(env, request, "reset");
  const input = await readJson(request);
  const token = text(input.token, 128, { required: true, field: "Reset link" });
  if (typeof input.password !== "string" || input.password.length < 10 || input.password.length > 200) fail(400, "Use a password with at least 10 characters.");
  const reset = await env.DB.prepare("SELECT * FROM password_resets WHERE token_hash = ?").bind(await sha256(token)).first();
  if (!reset || reset.used_at || reset.expires_at < now()) fail(400, "This reset link has expired or was already used. Ask for a new one.");
  const salt = randomHex(16);
  const stamp = now();
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?").bind(await hashPassword(input.password, salt), salt, reset.user_id),
    env.DB.prepare("UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL").bind(stamp, reset.user_id),
    // Everyone signed in with the old password is signed out.
    env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(stamp, reset.user_id),
  ]);
  await audit(env.DB, { userId: reset.user_id }, "account.password_reset", "user", reset.user_id);
  return json({ reset: true });
}

async function me(env, ctx) {
  const user = await env.DB.prepare(
    "SELECT id, email, name, phone, language, emergency_contact_name AS emergencyContactName, " +
    "emergency_contact_phone AS emergencyContactPhone FROM users WHERE id = ?"
  ).bind(ctx.userId).first();
  const { results: memberships } = await env.DB.prepare(
    "SELECT c.id AS companyId, c.name AS companyName, m.role FROM memberships m JOIN companies c ON c.id = m.company_id " +
    "WHERE m.user_id = ? AND m.status = 'active' ORDER BY c.name"
  ).bind(ctx.userId).all();
  const settings = ctx.companyId ? companySettings((await env.DB.prepare("SELECT settings FROM companies WHERE id = ?").bind(ctx.companyId).first())?.settings) : null;
  return json({ user, memberships, companyId: ctx.companyId, role: ctx.role, companyOptions: settings ? { allowAnonymousReports: settings.allowAnonymousReports } : null });
}

async function updateProfile(request, env, ctx) {
  const input = await readJson(request);
  const name = text(input.name, 80, { required: true, field: "Name" });
  const phone = text(input.phone, 30);
  const language = oneOf(input.language, ["en", "es"], "Language", "en");
  await env.DB.prepare(
    "UPDATE users SET name = ?, phone = ?, language = ?, emergency_contact_name = ?, emergency_contact_phone = ? WHERE id = ?"
  ).bind(name, phone, language, text(input.emergencyContactName, 80), text(input.emergencyContactPhone, 30), ctx.userId).run();
  return me(env, ctx);
}

async function deleteAccount(request, env, ctx) {
  const input = await readJson(request);
  const user = await env.DB.prepare("SELECT password_hash, password_salt FROM users WHERE id = ?").bind(ctx.userId).first();
  const hash = await hashPassword(String(input.password ?? ""), user.password_salt);
  if (!sameText(hash, user.password_hash)) fail(403, "Password is incorrect.");

  // Reports a person filed stay with their company as safety records, without their name.
  await env.DB.batch([
    env.DB.prepare("UPDATE hazards SET reporter_user_id = NULL WHERE reporter_user_id = ?").bind(ctx.userId),
    env.DB.prepare("UPDATE hazards SET assigned_user_id = NULL WHERE assigned_user_id = ?").bind(ctx.userId),
    env.DB.prepare("UPDATE hazard_events SET user_id = NULL WHERE user_id = ?").bind(ctx.userId),
    env.DB.prepare("UPDATE crews SET foreman_user_id = NULL WHERE foreman_user_id = ?").bind(ctx.userId),
    env.DB.prepare("UPDATE alerts SET created_by = NULL WHERE created_by = ?").bind(ctx.userId),
    env.DB.prepare("UPDATE emergencies SET declared_by = NULL WHERE declared_by = ?").bind(ctx.userId),
    env.DB.prepare("UPDATE emergencies SET closed_by = NULL WHERE closed_by = ?").bind(ctx.userId),
    env.DB.prepare("DELETE FROM devices WHERE user_id = ?").bind(ctx.userId),
    env.DB.prepare("DELETE FROM roll_call WHERE user_id = ?").bind(ctx.userId),
    env.DB.prepare("DELETE FROM alert_receipts WHERE user_id = ?").bind(ctx.userId),
    env.DB.prepare("DELETE FROM checkins WHERE user_id = ?").bind(ctx.userId),
    env.DB.prepare("DELETE FROM crew_members WHERE user_id = ?").bind(ctx.userId),
    env.DB.prepare("DELETE FROM memberships WHERE user_id = ?").bind(ctx.userId),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(ctx.userId),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(ctx.userId),
    env.DB.prepare("UPDATE audit_log SET user_id = NULL WHERE user_id = ?").bind(ctx.userId),
  ]);
  await audit(env.DB, { companyId: null, userId: null }, "account.deleted", "user", null);
  return json({ deleted: true });
}

async function listSessions(env, ctx) {
  const { results } = await env.DB.prepare(
    "SELECT id, device_label AS device, created_at AS createdAt, last_seen_at AS lastSeenAt FROM sessions " +
    "WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC"
  ).bind(ctx.userId, now()).all();
  return json({ sessions: results.map((s) => ({ ...s, current: s.id === ctx.sessionId })) });
}

async function revokeSession(env, ctx, sessionId) {
  await env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?")
    .bind(now(), id(sessionId), ctx.userId).run();
  return json({ revoked: true });
}

// ---- Companies ----------------------------------------------------------

async function createCompany(request, env, ctx) {
  const input = await readJson(request);
  const name = text(input.name, 100, { required: true, field: "Company name" });
  const companyId = uuid();
  const created = now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO companies (id, name, join_code, created_at) VALUES (?, ?, ?, ?)").bind(companyId, name, joinCode(), created),
    env.DB.prepare("INSERT INTO memberships (user_id, company_id, role, created_at) VALUES (?, ?, 'admin', ?)").bind(ctx.userId, companyId, created),
    env.DB.prepare("UPDATE sessions SET company_id = ? WHERE id = ?").bind(companyId, ctx.sessionId),
  ]);
  await audit(env.DB, { companyId, userId: ctx.userId }, "company.created", "company", companyId);
  return json({ companyId, role: "admin" }, 201);
}

async function joinCompany(request, env, ctx) {
  await limit(env, request, "join");
  const input = await readJson(request);
  const code = text(input.code, 20, { required: true, field: "Join code" }).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const company = await env.DB.prepare("SELECT id, name FROM companies WHERE join_code = ?").bind(code).first();
  if (!company) fail(404, "That join code did not match a company. Check it with your foreman.");
  const existing = await env.DB.prepare("SELECT role, status FROM memberships WHERE user_id = ? AND company_id = ?")
    .bind(ctx.userId, company.id).first();
  if (existing?.status === "deactivated") fail(403, "Your access to this company was turned off. Contact your company admin.");
  let role = existing?.role ?? "worker";
  if (!existing) {
    await env.DB.prepare("INSERT INTO memberships (user_id, company_id, role, created_at) VALUES (?, ?, 'worker', ?)")
      .bind(ctx.userId, company.id, now()).run();
    role = await applyInvitation(env, company.id, ctx.userId) ?? role;
  }
  await env.DB.prepare("UPDATE sessions SET company_id = ? WHERE id = ?").bind(company.id, ctx.sessionId).run();
  await audit(env.DB, { companyId: company.id, userId: ctx.userId }, "company.joined", "company", company.id);
  return json({ companyId: company.id, companyName: company.name, role });
}

async function switchCompany(request, env, ctx) {
  const input = await readJson(request);
  const companyId = id(input.companyId, "Company");
  const membership = await env.DB.prepare("SELECT role FROM memberships WHERE user_id = ? AND company_id = ? AND status = 'active'")
    .bind(ctx.userId, companyId).first();
  if (!membership) fail(403, "You are not a member of that company.");
  await env.DB.prepare("UPDATE sessions SET company_id = ? WHERE id = ?").bind(companyId, ctx.sessionId).run();
  return json({ companyId, role: membership.role });
}

async function getCompany(env, ctx) {
  requireCompany(ctx);
  const company = await env.DB.prepare("SELECT id, name, join_code AS joinCode FROM companies WHERE id = ?").bind(ctx.companyId).first();
  if (!SUPERVISORS.includes(ctx.role)) delete company.joinCode;
  return json({ company, role: ctx.role });
}

async function rotateJoinCode(env, ctx) {
  requireRole(ctx, ["admin"]);
  const code = joinCode();
  await env.DB.prepare("UPDATE companies SET join_code = ? WHERE id = ?").bind(code, ctx.companyId).run();
  await audit(env.DB, ctx, "company.join_code_rotated", "company", ctx.companyId);
  return json({ joinCode: code });
}

async function listMembers(env, ctx) {
  requireCompany(ctx);
  const { results } = await env.DB.prepare(
    "SELECT u.id, u.name, m.role, m.status" +
    (SUPERVISORS.includes(ctx.role) ? ", u.email, u.phone" : "") +
    " FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? ORDER BY u.name"
  ).bind(ctx.companyId).all();
  return json({ members: SUPERVISORS.includes(ctx.role) ? results : results.filter((m) => m.status === "active") });
}

async function updateMember(request, env, ctx, userId) {
  requireRole(ctx, ["admin"]);
  const input = await readJson(request);
  const role = oneOf(input.role, ROLES, "Role");
  const status = oneOf(input.status, ["active", "deactivated"], "Status");
  if (userId === ctx.userId && (role !== "admin" || status !== "active")) {
    const { count } = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM memberships WHERE company_id = ? AND role = 'admin' AND status = 'active'"
    ).bind(ctx.companyId).first();
    if (count < 2) fail(400, "Make someone else an admin first.");
  }
  const result = await env.DB.prepare("UPDATE memberships SET role = ?, status = ? WHERE user_id = ? AND company_id = ?")
    .bind(role, status, id(userId), ctx.companyId).run();
  if (!result.meta.changes) fail(404, "Member not found.");
  await audit(env.DB, ctx, "member." + status + "." + role, "user", userId);
  return json({ userId, role, status });
}

// ---- Jobsites and crews -------------------------------------------------

function jobsiteFields(input) {
  const [latitude, longitude] = point(input);
  const [assemblyLatitude, assemblyLongitude] = point(input, "assembly");
  return {
    name: text(input.name, 100, { required: true, field: "Jobsite name" }),
    address: text(input.address, 200),
    latitude, longitude,
    status: oneOf(input.status, ["planned", "active", "paused", "closed"], "Status", "active"),
    operating_hours: text(input.operatingHours, 120),
    roadway: text(input.roadway, 300),
    lane_closures: text(input.laneClosures, 500),
    assembly_point: text(input.assemblyPoint, 200),
    assembly_latitude: assemblyLatitude,
    assembly_longitude: assemblyLongitude,
    emergency_contacts: text(input.emergencyContacts, 500),
    safety_notes: text(input.safetyNotes, 2000),
  };
}

export function presentJobsite(row) {
  return row && {
    id: row.id, name: row.name, address: row.address, latitude: row.latitude, longitude: row.longitude,
    status: row.status, operatingHours: row.operating_hours, roadway: row.roadway, laneClosures: row.lane_closures,
    assemblyPoint: row.assembly_point, assemblyLatitude: row.assembly_latitude, assemblyLongitude: row.assembly_longitude,
    emergencyContacts: row.emergency_contacts, safetyNotes: row.safety_notes, updatedAt: row.updated_at,
    archivedAt: row.archived_at ?? null,
  };
}

async function listJobsites(env, ctx) {
  requireCompany(ctx);
  const { results } = await env.DB.prepare(
    "SELECT * FROM jobsites WHERE company_id = ? ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'planned' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END, name"
  ).bind(ctx.companyId).all();
  return json({ jobsites: results.map(presentJobsite) });
}

async function saveJobsite(request, env, ctx, jobsiteId) {
  requireRole(ctx, SUPERVISORS);
  const fields = jobsiteFields(await readJson(request));
  const columns = Object.keys(fields);
  const stamp = now();
  if (jobsiteId) {
    const before = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
    await env.DB.prepare(`UPDATE jobsites SET ${columns.map((c) => c + " = ?").join(", ")}, updated_at = ? WHERE id = ? AND company_id = ?`)
      .bind(...Object.values(fields), stamp, jobsiteId, ctx.companyId).run();
    // Closing a jobsite archives it: everyone still checked in is checked
    // out and the records stay for history. Reopening clears the archive mark.
    if (fields.status === "closed" && before.status !== "closed") {
      await env.DB.batch([
        env.DB.prepare("UPDATE jobsites SET archived_at = ? WHERE id = ?").bind(stamp, jobsiteId),
        env.DB.prepare("UPDATE checkins SET checked_out_at = ? WHERE jobsite_id = ? AND checked_out_at IS NULL").bind(stamp, jobsiteId),
      ]);
    } else if (fields.status !== "closed" && before.archived_at) {
      await env.DB.prepare("UPDATE jobsites SET archived_at = NULL WHERE id = ?").bind(jobsiteId).run();
    }
  } else {
    jobsiteId = uuid();
    await env.DB.prepare(
      `INSERT INTO jobsites (id, company_id, ${columns.join(", ")}, created_by, created_at, updated_at) VALUES (?, ?, ${columns.map(() => "?").join(", ")}, ?, ?, ?)`
    ).bind(jobsiteId, ctx.companyId, ...Object.values(fields), ctx.userId, stamp, stamp).run();
  }
  await audit(env.DB, ctx, "jobsite.saved", "jobsite", jobsiteId);
  return getJobsite(env, ctx, jobsiteId, 201);
}

async function getJobsite(env, ctx, jobsiteId, status = 200) {
  requireCompany(ctx);
  const row = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  return json({ jobsite: presentJobsite(row) }, status);
}

async function listCrews(env, ctx) {
  requireCompany(ctx);
  const { results: crews } = await env.DB.prepare(
    "SELECT c.id, c.name, c.jobsite_id AS jobsiteId, c.foreman_user_id AS foremanUserId, u.name AS foremanName " +
    "FROM crews c LEFT JOIN users u ON u.id = c.foreman_user_id WHERE c.company_id = ? ORDER BY c.name"
  ).bind(ctx.companyId).all();
  const { results: members } = await env.DB.prepare(
    "SELECT cm.crew_id AS crewId, u.id, u.name FROM crew_members cm JOIN crews c ON c.id = cm.crew_id " +
    "JOIN users u ON u.id = cm.user_id WHERE c.company_id = ? ORDER BY u.name"
  ).bind(ctx.companyId).all();
  return json({
    crews: crews.map((crew) => ({ ...crew, members: members.filter((m) => m.crewId === crew.id).map(({ id: uid, name }) => ({ id: uid, name })) })),
  });
}

async function saveCrew(request, env, ctx, crewId) {
  requireRole(ctx, SUPERVISORS);
  const input = await readJson(request);
  const name = text(input.name, 80, { required: true, field: "Crew name" });
  const jobsiteId = input.jobsiteId ? (await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite")).id : null;
  const memberIds = Array.isArray(input.memberIds) ? [...new Set(input.memberIds.map((m) => id(m, "Member")))] : [];
  if (memberIds.length > 200) fail(400, "A crew can have up to 200 people.");
  const foremanUserId = input.foremanUserId ? id(input.foremanUserId, "Foreman") : null;

  // Only active members of this company can be placed on its crews.
  const allowed = new Set((await env.DB.prepare(
    "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active'"
  ).bind(ctx.companyId).all()).results.map((r) => r.user_id));
  if (foremanUserId && !allowed.has(foremanUserId)) fail(400, "Pick a foreman from your company.");
  if (memberIds.some((m) => !allowed.has(m))) fail(400, "Pick crew members from your company.");

  const statements = [];
  if (crewId) {
    await companyRow(env.DB, ctx, "crews", crewId, "Crew");
    statements.push(env.DB.prepare("UPDATE crews SET name = ?, jobsite_id = ?, foreman_user_id = ? WHERE id = ? AND company_id = ?")
      .bind(name, jobsiteId, foremanUserId, crewId, ctx.companyId));
  } else {
    crewId = uuid();
    statements.push(env.DB.prepare("INSERT INTO crews (id, company_id, name, jobsite_id, foreman_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(crewId, ctx.companyId, name, jobsiteId, foremanUserId, now()));
  }
  statements.push(env.DB.prepare("DELETE FROM crew_members WHERE crew_id = ?").bind(crewId));
  for (const memberId of memberIds) {
    statements.push(env.DB.prepare("INSERT INTO crew_members (crew_id, user_id) VALUES (?, ?)").bind(crewId, memberId));
  }
  const before = new Set((await env.DB.prepare("SELECT user_id FROM crew_members WHERE crew_id = ?").bind(crewId).all()).results.map((r) => r.user_id));
  await env.DB.batch(statements);
  await audit(env.DB, ctx, "crew.saved", "crew", crewId);
  const site = jobsiteId ? await env.DB.prepare("SELECT name FROM jobsites WHERE id = ?").bind(jobsiteId).first() : null;
  await notify(env, ctx.companyId, memberIds.filter((m) => !before.has(m)), {
    kind: "crew.assigned", title: "You were added to " + name,
    body: site ? "Jobsite: " + site.name + ". Open JORDAN for the address, hours and assembly point." : "Open JORDAN for details.",
    link: "/home",
  }, ctx.userId);
  return json({ crewId }, 201);
}

// ---- Check-in and roster ------------------------------------------------

export async function openCheckin(db, ctx) {
  return db.prepare(
    "SELECT ch.id, ch.jobsite_id AS jobsiteId, ch.checked_in_at AS checkedInAt, j.name AS jobsiteName FROM checkins ch " +
    "JOIN jobsites j ON j.id = ch.jobsite_id WHERE ch.user_id = ? AND ch.company_id = ? AND ch.checked_out_at IS NULL " +
    "ORDER BY ch.checked_in_at DESC LIMIT 1"
  ).bind(ctx.userId, ctx.companyId).first();
}

export async function checkIn(request, env, ctx, jobsiteId, via = null) {
  requireCompany(ctx);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  if (site.status === "closed") fail(400, "This jobsite is closed.");
  const input = await readJson(request);
  const [latitude, longitude] = point(input);
  const accuracy = input.accuracy == null ? null : Math.max(0, Math.min(100000, Number(input.accuracy) || 0));
  const current = await openCheckin(env.DB, ctx);
  const stamp = now();
  const statements = [];
  if (current) {
    if (current.jobsiteId === site.id) return json({ checkin: current });
    statements.push(env.DB.prepare("UPDATE checkins SET checked_out_at = ? WHERE id = ?").bind(stamp, current.id));
  }
  const checkinId = uuid();
  const inside = latitude === null ? null : await insideZone(env.DB, ctx.companyId, site.id, latitude, longitude);
  statements.push(env.DB.prepare(
    "INSERT INTO checkins (id, company_id, jobsite_id, user_id, method, checked_in_at, latitude, longitude, accuracy, inside_zone, via) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(checkinId, ctx.companyId, site.id, ctx.userId, latitude === null ? "manual" : "location", stamp, latitude, longitude, accuracy,
    inside === null ? null : inside ? 1 : 0, via));
  await env.DB.batch(statements);
  return json({ checkin: { id: checkinId, jobsiteId: site.id, jobsiteName: site.name, checkedInAt: stamp, insideZone: inside } }, 201);
}

async function checkOut(env, ctx) {
  requireCompany(ctx);
  const result = await env.DB.prepare("UPDATE checkins SET checked_out_at = ? WHERE user_id = ? AND company_id = ? AND checked_out_at IS NULL")
    .bind(now(), ctx.userId, ctx.companyId).run();
  return json({ checkedOut: result.meta.changes > 0 });
}

async function correctAttendance(request, env, ctx, jobsiteId) {
  requireRole(ctx, SUPERVISORS, "attendance.manage");
  await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const input = await readJson(request);
  const userId = id(input.userId, "Worker");
  const member = await env.DB.prepare("SELECT 1 FROM memberships WHERE user_id = ? AND company_id = ? AND status = 'active'")
    .bind(userId, ctx.companyId).first();
  if (!member) fail(400, "Pick a worker from your company.");
  const stamp = now();
  if (input.action === "check_in") {
    await env.DB.batch([
      env.DB.prepare("UPDATE checkins SET checked_out_at = ? WHERE user_id = ? AND company_id = ? AND checked_out_at IS NULL").bind(stamp, userId, ctx.companyId),
      env.DB.prepare("INSERT INTO checkins (id, company_id, jobsite_id, user_id, method, checked_in_at) VALUES (?, ?, ?, ?, 'corrected', ?)")
        .bind(uuid(), ctx.companyId, jobsiteId, userId, stamp),
    ]);
  } else if (input.action === "check_out") {
    await env.DB.prepare("UPDATE checkins SET checked_out_at = ? WHERE user_id = ? AND company_id = ? AND jobsite_id = ? AND checked_out_at IS NULL")
      .bind(stamp, userId, ctx.companyId, jobsiteId).run();
  } else fail(400, "Choose check in or check out.");
  await audit(env.DB, ctx, "attendance." + input.action, "user", userId);
  return roster(new URL("https://x/"), env, ctx, jobsiteId);
}

async function roster(url, env, ctx, jobsiteId) {
  requireCompany(ctx);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const since = isoTime(url.searchParams.get("since"), "Since") ?? new Date(Date.now() - 16 * 36e5).toISOString();
  const { results: expected } = await env.DB.prepare(
    "SELECT DISTINCT u.id, u.name, c.name AS crewName FROM crews c JOIN crew_members cm ON cm.crew_id = c.id " +
    "JOIN users u ON u.id = cm.user_id JOIN memberships m ON m.user_id = u.id AND m.company_id = c.company_id AND m.status = 'active' " +
    "WHERE c.company_id = ? AND c.jobsite_id = ?"
  ).bind(ctx.companyId, site.id).all();
  const { results: checkins } = await env.DB.prepare(
    "SELECT ch.user_id AS userId, u.name, ch.checked_in_at AS checkedInAt, ch.checked_out_at AS checkedOutAt, ch.method " +
    "FROM checkins ch JOIN users u ON u.id = ch.user_id WHERE ch.company_id = ? AND ch.jobsite_id = ? AND " +
    "(ch.checked_out_at IS NULL OR ch.checked_in_at >= ?) ORDER BY ch.checked_in_at DESC"
  ).bind(ctx.companyId, site.id, since).all();

  const people = new Map();
  for (const person of expected) people.set(person.id, { userId: person.id, name: person.name, crewName: person.crewName, expected: true, status: "not_checked_in" });
  for (const row of checkins) {
    const person = people.get(row.userId) ?? { userId: row.userId, name: row.name, expected: false };
    if (person.checkedInAt) continue; // Keep only the latest check-in per person.
    Object.assign(person, {
      status: row.checkedOutAt ? "checked_out" : "on_site",
      checkedInAt: row.checkedInAt, checkedOutAt: row.checkedOutAt, method: row.method,
    });
    people.set(row.userId, person);
  }
  const list = [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
  return json({
    jobsiteId: site.id,
    since,
    counts: {
      onSite: list.filter((p) => p.status === "on_site").length,
      expected: list.filter((p) => p.expected).length,
      missing: list.filter((p) => p.expected && p.status === "not_checked_in").length,
    },
    people: list,
  });
}

async function remindMissing(env, ctx, jobsiteId) {
  requireRole(ctx, SUPERVISORS, "attendance.manage");
  const response = await roster(new URL("https://x/"), env, ctx, jobsiteId);
  const data = await response.json();
  const missing = data.people.filter((p) => p.expected && p.status === "not_checked_in").map((p) => p.userId);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const sent = await notify(env, ctx.companyId, missing, {
    kind: "checkin.reminder", title: "Check in at " + site.name,
    body: "Your foreman has not seen your check-in today. Check in when you arrive, or tell them if you are out.",
    link: "/home",
  });
  return json({ reminded: sent });
}

// ---- Notifications -------------------------------------------------------

async function listNotifications(env, ctx) {
  requireCompany(ctx);
  const { results } = await env.DB.prepare(
    "SELECT id, kind, title, body, link, created_at AS createdAt, read_at AS readAt FROM notifications " +
    "WHERE user_id = ? AND company_id = ? ORDER BY created_at DESC LIMIT 100"
  ).bind(ctx.userId, ctx.companyId).all();
  return json({ notifications: results, unread: results.filter((n) => !n.readAt).length });
}

async function readNotifications(env, ctx) {
  requireCompany(ctx);
  await env.DB.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND company_id = ? AND read_at IS NULL")
    .bind(now(), ctx.userId, ctx.companyId).run();
  return json({ ok: true });
}

// ---- Scheduled automations (Cron Trigger, every 5 minutes) ---------------

export async function runAutomations(env, at = new Date()) {
  const stamp = at.toISOString();
  const summary = { escalated: 0, overdue: 0 };

  // Emergency alerts nobody has acknowledged after 3 minutes go to every
  // supervisor in the company, naming who has not answered.
  // Each company sets its own wait (1 to 15 minutes, default 3) and who is
  // escalated to (all supervisors, or admins only).
  const cutoff = new Date(at.getTime() - 60 * 6e4).toISOString();
  const { results: candidates } = await env.DB.prepare(
    "SELECT a.id, a.company_id, a.title, a.created_at, c.settings, j.name AS jobsite FROM alerts a JOIN jobsites j ON j.id = a.jobsite_id " +
    "JOIN companies c ON c.id = a.company_id " +
    "WHERE a.severity = 'emergency' AND a.ended_at IS NULL AND a.expires_at > ? AND a.escalated_at IS NULL AND a.created_at >= ?"
  ).bind(stamp, cutoff).all();
  const alerts = candidates.filter((a) => {
    const settings = companySettings(a.settings);
    a.minutes = settings.escalationMinutes;
    a.escalateTo = settings.escalateTo;
    return Date.parse(a.created_at) <= at.getTime() - a.minutes * 6e4;
  });
  for (const alert of alerts) {
    const { results: silent } = await env.DB.prepare(
      "SELECT u.name, u.phone, u.language FROM alert_receipts r JOIN users u ON u.id = r.user_id WHERE r.alert_id = ? AND r.acknowledged_at IS NULL"
    ).bind(alert.id).all();
    await env.DB.prepare("UPDATE alerts SET escalated_at = ? WHERE id = ?").bind(stamp, alert.id).run();
    if (!silent.length) continue;
    summary.escalated += 1;
    const targets = alert.escalateTo === "admins"
      ? (await env.DB.prepare("SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role = 'admin'").bind(alert.company_id).all()).results.map((r) => r.user_id)
      : await supervisorsOf(env.DB, alert.company_id);
    await notify(env, alert.company_id, targets, {
      kind: "alert.escalation",
      title: silent.length + " not answering: " + alert.title,
      body: "No acknowledgment after " + alert.minutes + " minutes from: " + silent.map((p) => p.name).join(", ").slice(0, 400) + ". Reach them by radio or in person.",
      link: "/alerts/" + alert.id,
    });
    // Texts to the people who have not answered, when the company turned this on.
    if (companySettings(alert.settings).textUnanswered && messagingStatus(env).sms) {
      for (const person of silent.filter((p) => p.phone)) {
        const es = person.language === "es";
        await sendText(env, { to: person.phone, text: (es ? "JORDAN alerta de emergencia en " : "JORDAN emergency alert at ") + alert.jobsite + ": " + alert.title +
          (es ? ". Abra JORDAN y confirme, o avise a su capataz por radio. " : ". Open JORDAN and acknowledge, or tell your foreman by radio. ") + appOrigin(env) + "/#/alerts/" + alert.id });
      }
    }
  }

  // Overdue corrective actions: tell the owner and supervisors once.
  const { results: overdue } = await env.DB.prepare(
    "SELECT h.id, h.company_id, h.category, h.assigned_user_id, j.name AS jobsite FROM hazards h JOIN jobsites j ON j.id = h.jobsite_id " +
    "WHERE h.due_at IS NOT NULL AND h.due_at < ? AND h.status IN ('open', 'acknowledged', 'in_progress') AND h.overdue_notified_at IS NULL"
  ).bind(stamp).all();
  for (const hazard of overdue) {
    summary.overdue += 1;
    await env.DB.prepare("UPDATE hazards SET overdue_notified_at = ? WHERE id = ?").bind(stamp, hazard.id).run();
    await notify(env, hazard.company_id, [hazard.assigned_user_id, ...(await supervisorsOf(env.DB, hazard.company_id))], {
      kind: "action.overdue", title: "Overdue: " + hazard.category + " at " + hazard.jobsite,
      body: "This corrective action passed its deadline and is not resolved.", link: "/hazards/" + hazard.id,
    });
  }
  Object.assign(summary, await runWorkdayAutomations(env, at));
  Object.assign(summary, await runCompanyAutomations(env, at));
  return summary;
}

// ---- Hazard reports -----------------------------------------------------

function presentHazard(row, ctx) {
  return {
    id: row.id, jobsiteId: row.jobsite_id, jobsiteName: row.jobsite_name, category: row.category,
    severity: row.severity, nearMiss: Boolean(row.near_miss), happeningNow: Boolean(row.happening_now),
    note: row.hidden_at ? (SUPERVISORS.includes(ctx.role) ? row.note : "Note hidden by an admin.") : row.note, latitude: row.latitude, longitude: row.longitude, status: row.status,
    confidential: Boolean(row.confidential),
    anonymous: Boolean(row.anonymous),
    possibleDuplicateOf: row.possible_duplicate_of ?? null,
    duplicateOf: row.duplicate_of ?? null,
    noteHidden: Boolean(row.hidden_at),
    reporterName: row.anonymous ? "Anonymous" : row.confidential && !SUPERVISORS.includes(ctx.role) ? (row.reporter_user_id === ctx.userId ? "You" : "Confidential") : (row.reporter_name ?? "Former member"),
    mine: row.reporter_user_id === ctx.userId,
    assignedUserId: row.assigned_user_id, assignedName: row.assigned_name, dueAt: row.due_at,
    reportedAt: row.reported_at, updatedAt: row.updated_at,
  };
}

const hazardSelect =
  "SELECT h.*, j.name AS jobsite_name, r.name AS reporter_name, a.name AS assigned_name FROM hazards h " +
  "JOIN jobsites j ON j.id = h.jobsite_id LEFT JOIN users r ON r.id = h.reporter_user_id " +
  "LEFT JOIN users a ON a.id = h.assigned_user_id ";

async function listHazards(url, env, ctx) {
  requireCompany(ctx);
  const where = ["h.company_id = ?"];
  const values = [ctx.companyId];
  const jobsiteId = url.searchParams.get("jobsiteId");
  if (jobsiteId) { where.push("h.jobsite_id = ?"); values.push(id(jobsiteId, "Jobsite")); }
  const status = url.searchParams.get("status");
  if (status === "open") where.push("h.status IN ('open', 'acknowledged', 'in_progress')");
  else if (status === "closed") where.push("h.status IN ('resolved', 'verified')");
  if (url.searchParams.get("mine") === "1") { where.push("h.reporter_user_id = ?"); values.push(ctx.userId); }
  if (url.searchParams.get("assigned") === "1") { where.push("h.assigned_user_id = ?"); values.push(ctx.userId); }
  const category = url.searchParams.get("category");
  if (category) { where.push("h.category = ?"); values.push(oneOf(category, HAZARD_CATEGORIES, "Category")); }
  const q = url.searchParams.get("q");
  if (q) { where.push("h.note LIKE ? ESCAPE '\\'"); values.push("%" + q.slice(0, 80).replace(/[\\%_]/g, "\\$&") + "%"); }
  const { results } = await env.DB.prepare(hazardSelect + "WHERE " + where.join(" AND ") + " ORDER BY h.created_at DESC LIMIT 200")
    .bind(...values).all();
  return json({ hazards: results.map((row) => presentHazard(row, ctx)), categories: HAZARD_CATEGORIES });
}

async function createHazard(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  // The app makes the id on the phone, so a report sent twice (for
  // example after reconnecting) is stored once.
  const hazardId = id(input.id, "Report id");
  const existing = await env.DB.prepare("SELECT company_id FROM hazards WHERE id = ?").bind(hazardId).first();
  if (existing) {
    if (existing.company_id !== ctx.companyId) fail(409, "Report id already used.");
    return getHazard(env, ctx, hazardId);
  }
  const site = await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite");
  const [latitude, longitude] = point(input);
  const stamp = now();
  const reportedAt = isoTime(input.reportedAt, "Report time") ?? stamp;
  // Anonymous: no one, supervisors included, can see who sent it, and JORDAN
  // does not store it. Only when the company has turned anonymous reports on.
  let anonymous = false;
  if (input.anonymous === true) {
    const settings = companySettings((await env.DB.prepare("SELECT settings FROM companies WHERE id = ?").bind(ctx.companyId).first())?.settings);
    if (!settings.allowAnonymousReports) fail(403, "Your company does not accept anonymous reports. Use \"keep my name from other workers\" instead.");
    anonymous = true;
  }
  const reporterId = anonymous ? null : ctx.userId;
  const fields = {
    category: oneOf(input.category, HAZARD_CATEGORIES, "Category"),
    severity: oneOf(input.severity, SEVERITIES, "Severity", "medium"),
    near_miss: input.nearMiss ? 1 : 0,
    happening_now: input.happeningNow ? 1 : 0,
    confidential: input.confidential || anonymous ? 1 : 0,
    note: text(input.note, 2000, { required: true, field: "Description" }),
  };
  const earlier = await similarHazard(env, ctx.companyId, site.id, fields.category, latitude, longitude);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO hazards (id, company_id, jobsite_id, reporter_user_id, confidential, anonymous, possible_duplicate_of, category, severity, near_miss, happening_now, note, latitude, longitude, reported_at, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(hazardId, ctx.companyId, site.id, reporterId, fields.confidential, anonymous ? 1 : 0, earlier?.id ?? null, fields.category, fields.severity, fields.near_miss,
      fields.happening_now, fields.note, latitude, longitude, reportedAt, stamp, stamp),
    env.DB.prepare("INSERT INTO hazard_events (id, hazard_id, company_id, user_id, type, created_at) VALUES (?, ?, ?, ?, 'reported', ?)")
      .bind(uuid(), hazardId, ctx.companyId, reporterId, stamp),
    // The earlier report shows that someone else saw the same thing.
    ...(earlier ? [env.DB.prepare("INSERT INTO hazard_events (id, hazard_id, company_id, user_id, type, note, created_at) VALUES (?, ?, ?, NULL, 'seen_again', ?, ?)")
      .bind(uuid(), earlier.id, ctx.companyId, "Another report may be the same hazard: /hazards/" + hazardId, stamp)] : []),
  ]);

  // Automations: route serious reports to supervisors right away, and flag
  // the same kind of hazard reported again and again at one jobsite.
  const supervisors = await supervisorsOf(env.DB, ctx.companyId);
  if (["high", "critical"].includes(fields.severity) || fields.happening_now) {
    await notify(env, ctx.companyId, supervisors, {
      kind: "hazard.serious",
      title: (fields.happening_now ? "Happening now: " : "") + (earlier ? "Reported again: " : "") + fields.category + " at " + site.name,
      body: "[" + fields.severity + "] " + fields.note.slice(0, 200),
      link: "/hazards/" + hazardId,
    }, reporterId ?? undefined);
  }
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const { count } = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM hazards WHERE company_id = ? AND jobsite_id = ? AND category = ? AND created_at >= ?"
  ).bind(ctx.companyId, site.id, fields.category, since).first();
  if (count === 3 || (count > 3 && count % 5 === 0)) {
    await notify(env, ctx.companyId, supervisors, {
      kind: "hazard.recurring",
      title: "Recurring risk: " + fields.category + " at " + site.name,
      body: count + " reports of this kind in the last 14 days. Review for a lasting fix.",
      link: "/hazards?view=open",
    });
  }
  await enqueueEvent(env, ctx.companyId, "hazard.reported", { id: hazardId, jobsiteId: site.id, category: fields.category, severity: fields.severity, nearMiss: Boolean(fields.near_miss) });
  return getHazard(env, ctx, hazardId, 201);
}

// An open report of the same kind at the same jobsite in the last day, close
// by when both have a location. Used to link, never to refuse, a report.
const SAME_PLACE_METERS = 100;
async function similarHazard(env, companyId, jobsiteId, category, latitude, longitude, exceptId) {
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const { results } = await env.DB.prepare(
    "SELECT id, latitude, longitude, note, created_at FROM hazards WHERE company_id = ? AND jobsite_id = ? AND category = ? AND created_at >= ? " +
    "AND status IN ('open', 'acknowledged', 'in_progress') AND duplicate_of IS NULL AND id != ? ORDER BY created_at DESC LIMIT 20"
  ).bind(companyId, jobsiteId, category, since, exceptId ?? "").all();
  return results.find((h) => latitude == null || h.latitude == null || distanceMeters(latitude, longitude, h.latitude, h.longitude) <= SAME_PLACE_METERS) ?? null;
}

function distanceMeters(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

// Before sending: open reports that may already cover this hazard.
async function similarHazards(url, env, ctx) {
  requireCompany(ctx);
  const site = await companyRow(env.DB, ctx, "jobsites", url.searchParams.get("jobsiteId"), "Jobsite");
  const category = oneOf(url.searchParams.get("category"), HAZARD_CATEGORIES, "Category");
  const lat = url.searchParams.get("latitude"), lng = url.searchParams.get("longitude");
  const [latitude, longitude] = lat && lng ? point({ latitude: Number(lat), longitude: Number(lng) }) : [null, null];
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const { results } = await env.DB.prepare(hazardSelect +
    "WHERE h.company_id = ? AND h.jobsite_id = ? AND h.category = ? AND h.created_at >= ? AND h.status IN ('open', 'acknowledged', 'in_progress') AND h.duplicate_of IS NULL ORDER BY h.created_at DESC LIMIT 20"
  ).bind(ctx.companyId, site.id, category, since).all();
  const near = results.filter((h) => latitude == null || h.latitude == null || distanceMeters(latitude, longitude, h.latitude, h.longitude) <= SAME_PLACE_METERS);
  return json({ hazards: near.slice(0, 5).map((row) => presentHazard(row, ctx)) });
}

async function getHazard(env, ctx, hazardId, status = 200) {
  requireCompany(ctx);
  const row = await env.DB.prepare(hazardSelect + "WHERE h.id = ? AND h.company_id = ?").bind(id(hazardId), ctx.companyId).first();
  if (!row) fail(404, "Report not found.");
  const { results: events } = await env.DB.prepare(
    "SELECT e.id, e.type, e.note, e.created_at AS createdAt, u.name AS userName, e.user_id AS userId FROM hazard_events e " +
    "LEFT JOIN users u ON u.id = e.user_id WHERE e.hazard_id = ? AND e.company_id = ? ORDER BY e.created_at"
  ).bind(row.id, ctx.companyId).all();
  const hazard = presentHazard(row, ctx);
  const hidden = row.confidential && !SUPERVISORS.includes(ctx.role);
  return json({
    hazard,
    events: events.map((e) => ({
      ...e,
      userName: (hidden || row.anonymous) && e.type === "reported" ? hazard.reporterName : e.type === "seen_again" ? null : (e.userName ?? "Former member"),
      userId: undefined,
    })),
  }, status);
}

async function hazardAction(request, env, ctx, hazardId) {
  requireCompany(ctx);
  const input = await readJson(request);
  const row = await companyRow(env.DB, ctx, "hazards", hazardId, "Report");
  const action = input.action;
  const note = text(input.note, 2000);
  const stamp = now();
  const updates = {};

  let mentioned = [];
  if (action === "comment") {
    if (!note) fail(400, "Write a comment.");
    // People picked with @ in the app. Only active members of this company.
    const asked = [...new Set((Array.isArray(input.mentions) ? input.mentions : []).slice(0, 10).map((m) => id(m, "Person")))];
    if (asked.length) {
      const { results } = await env.DB.prepare(
        `SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND user_id IN (${asked.map(() => "?").join(",")})`
      ).bind(ctx.companyId, ...asked).all();
      mentioned = results.map((r) => r.user_id);
    }
  } else if (action === "seen_too") {
    // "I see it too": adds weight without a second report.
    if (["resolved", "verified"].includes(row.status)) fail(409, "This report is already closed. Send a new report if the hazard is back.");
  } else if (action === "duplicate") {
    requireRole(ctx, SUPERVISORS, "hazards.manage");
    const original = await companyRow(env.DB, ctx, "hazards", input.duplicateOf, "Original report");
    if (original.id === row.id) fail(400, "Pick a different report.");
    if (original.duplicate_of) fail(400, "That report is itself a duplicate. Pick the original.");
    if (["resolved", "verified"].includes(row.status)) fail(409, "This report changed. Refresh and try again.");
    updates.duplicate_of = original.id;
    updates.status = "verified";
  } else if (action === "assign") {
    requireRole(ctx, SUPERVISORS, "hazards.manage");
    const assignee = id(input.assigneeId, "Assignee");
    const member = await env.DB.prepare("SELECT 1 FROM memberships WHERE user_id = ? AND company_id = ? AND status = 'active'")
      .bind(assignee, ctx.companyId).first();
    if (!member) fail(400, "Assign someone in your company.");
    updates.assigned_user_id = assignee;
    updates.due_at = isoTime(input.dueAt, "Deadline");
  } else if (HAZARD_FLOW[action]) {
    if (action === "reopen") updates.duplicate_of = null;
    const isAssignee = row.assigned_user_id === ctx.userId;
    const supervisor = SUPERVISORS.includes(ctx.role);
    if (!supervisor && !(isAssignee && ["start", "resolve"].includes(action))) fail(403, "Your role cannot do that.");
    if (!HAZARD_FLOW[action].from.includes(row.status)) fail(409, "This report changed. Refresh and try again.");
    if (["resolve", "reopen"].includes(action) && !note) fail(400, action === "resolve" ? "Describe what was done." : "Say why it is reopened.");
    if (action === "resolve") {
      // A corrective action that waits on another cannot be resolved first.
      const waiting = await env.DB.prepare(
        "SELECT h.category FROM hazard_dependencies d JOIN hazards h ON h.id = d.depends_on_id WHERE d.hazard_id = ? AND h.status NOT IN ('resolved', 'verified', 'closed') LIMIT 1"
      ).bind(row.id).first();
      if (waiting) fail(409, "This waits on another open item (" + waiting.category + "). Finish that one first.");
    }
    if (action === "verify" && row.status === "resolved") {
      const resolver = await env.DB.prepare("SELECT user_id FROM hazard_events WHERE hazard_id = ? AND type = 'resolve' ORDER BY created_at DESC LIMIT 1")
        .bind(row.id).first();
      if (resolver?.user_id === ctx.userId && ctx.role !== "admin") fail(403, "Someone other than the person who resolved it must verify it.");
    }
    updates.status = HAZARD_FLOW[action].to;
  } else fail(400, "Unknown action.");

  const statements = [];
  if (Object.keys(updates).length) {
    statements.push(env.DB.prepare(
      `UPDATE hazards SET ${Object.keys(updates).map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ? AND company_id = ?`
    ).bind(...Object.values(updates), stamp, row.id, ctx.companyId));
  }
  statements.push(env.DB.prepare("INSERT INTO hazard_events (id, hazard_id, company_id, user_id, type, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(uuid(), row.id, ctx.companyId, ctx.userId, action, action === "duplicate" ? ("Same hazard as /hazards/" + updates.duplicate_of + (note ? ". " + note : "")) : note, stamp));
  await env.DB.batch(statements);

  if (mentioned.length) {
    const who = (await env.DB.prepare("SELECT name FROM users WHERE id = ?").bind(ctx.userId).first())?.name ?? "Someone";
    await notify(env, ctx.companyId, mentioned, {
      kind: "hazard.mention", title: who + " mentioned you on " + row.category, body: note.slice(0, 300), link: "/hazards/" + row.id,
    }, ctx.userId);
  }
  if (action === "duplicate") {
    await notify(env, ctx.companyId, [row.reporter_user_id], {
      kind: "hazard.update", title: "Your report was linked to an earlier one: " + row.category,
      body: "Someone reported the same hazard first. Updates continue on that report.", link: "/hazards/" + updates.duplicate_of,
    }, ctx.userId);
  }

  // Automations: tell the new owner, and close the loop with the reporter.
  if (action === "assign") {
    await notify(env, ctx.companyId, [updates.assigned_user_id], {
      kind: "action.assigned", title: "Corrective action assigned to you: " + row.category,
      body: (updates.due_at ? "Due " + updates.due_at.slice(0, 16).replace("T", " ") + " UTC. " : "") + row.note.slice(0, 200),
      link: "/hazards/" + row.id,
    }, ctx.userId);
  }
  if (["acknowledge", "resolve", "verify", "reopen"].includes(action)) {
    const words = { acknowledge: "was acknowledged", resolve: "was marked resolved", verify: "fix was verified", reopen: "was reopened" };
    await notify(env, ctx.companyId, [row.reporter_user_id], {
      kind: "hazard.update", title: "Your report " + words[action] + ": " + row.category,
      body: note || "Open JORDAN to see the update.", link: "/hazards/" + row.id,
    }, ctx.userId);
  }
  if (action === "resolve") {
    await notify(env, ctx.companyId, await supervisorsOf(env.DB, ctx.companyId), {
      kind: "hazard.verify", title: "Ready to verify: " + row.category, body: note, link: "/hazards/" + row.id,
    }, ctx.userId);
  }
  return getHazard(env, ctx, row.id);
}

// ---- Alerts -------------------------------------------------------------

export async function audienceFor(db, ctx, alert) {
  // Who an alert is for: the crew it targets, or everyone assigned to or
  // checked in at the jobsite in the last 16 hours, plus supervisors.
  const since = new Date(Date.now() - 16 * 36e5).toISOString();
  const queries = alert.crew_id
    ? [db.prepare("SELECT user_id FROM crew_members WHERE crew_id = ?").bind(alert.crew_id)]
    : [
      db.prepare("SELECT cm.user_id FROM crew_members cm JOIN crews c ON c.id = cm.crew_id WHERE c.company_id = ? AND c.jobsite_id = ?")
        .bind(ctx.companyId, alert.jobsite_id),
      db.prepare("SELECT user_id FROM checkins WHERE company_id = ? AND jobsite_id = ? AND (checked_out_at IS NULL OR checked_in_at >= ?)")
        .bind(ctx.companyId, alert.jobsite_id, since),
    ];
  const ids = new Set();
  for (const result of await db.batch(queries)) for (const row of result.results) ids.add(row.user_id);
  return ids;
}

export async function createAlert(env, ctx, { jobsiteId, crewId, severity, title, body, drill, minutes, userIds, zoneOnly }) {
  const alertId = uuid();
  const stamp = now();
  const expires = new Date(Date.now() + minutes * 6e4).toISOString();
  await env.DB.prepare(
    "INSERT INTO alerts (id, company_id, jobsite_id, crew_id, severity, title, body, drill, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(alertId, ctx.companyId, jobsiteId, crewId, severity, title, body, drill ? 1 : 0, ctx.userId, stamp, expires).run();
  let audience;
  if (userIds) {
    // One named worker (or a short list), checked against the company.
    const { results } = await env.DB.prepare(
      `SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND user_id IN (${userIds.map(() => "?").join(",")})`
    ).bind(ctx.companyId, ...userIds).all();
    audience = new Set(results.map((r) => r.user_id));
  } else if (zoneOnly) {
    // People whose last check-in placed them inside the drawn work zone.
    const { results } = await env.DB.prepare(
      "SELECT user_id FROM checkins WHERE company_id = ? AND jobsite_id = ? AND checked_out_at IS NULL AND inside_zone = 1"
    ).bind(ctx.companyId, jobsiteId).all();
    audience = new Set(results.map((r) => r.user_id));
  } else {
    audience = await audienceFor(env.DB, ctx, { crew_id: crewId, jobsite_id: jobsiteId });
  }
  audience.delete(ctx.userId);
  if (audience.size) {
    await env.DB.batch([...audience].map((userId) =>
      env.DB.prepare("INSERT OR IGNORE INTO alert_receipts (alert_id, user_id) VALUES (?, ?)").bind(alertId, userId)));
  }
  await audit(env.DB, ctx, "alert.sent", "alert", alertId);
  if (env.PUSH) await env.PUSH.send(env, [...audience], { title, body, severity, alertId }).catch((e) => queueJob(env, "push", { userIds: e.userIds ?? [...audience], message: { title, body, severity, alertId } }, e));
  if (!drill) await enqueueEvent(env, ctx.companyId, "alert.sent", { id: alertId, jobsiteId: jobsiteId ?? null, severity, title });
  return { alertId, audienceSize: audience.size, pushConfigured: Boolean(env.PUSH) };
}

async function sendAlert(request, env, ctx) {
  requireRole(ctx, SUPERVISORS, "alerts.send");
  const input = await readJson(request);
  const site = await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite");
  const crewId = input.crewId ? (await companyRow(env.DB, ctx, "crews", input.crewId, "Crew")).id : null;
  const minutes = Math.max(5, Math.min(24 * 60, Number(input.expiresInMinutes) || 120));
  const userIds = input.userId ? [id(input.userId, "Worker")] : undefined;
  const result = await createAlert(env, ctx, {
    jobsiteId: site.id, crewId: userIds ? null : crewId, userIds, zoneOnly: !userIds && !crewId && input.zoneOnly === true,
    severity: oneOf(input.severity, ALERT_SEVERITIES, "Severity", "warning"),
    title: text(input.title, 80, { required: true, field: "Title" }),
    body: text(input.body, 1000, { required: true, field: "Message" }),
    drill: Boolean(input.drill),
    minutes,
  });
  return json(result, 201);
}

async function listAlerts(url, env, ctx) {
  requireCompany(ctx);
  const stamp = now();
  const supervisor = SUPERVISORS.includes(ctx.role);
  const { results } = await env.DB.prepare(
    "SELECT a.id, a.jobsite_id AS jobsiteId, j.name AS jobsiteName, a.crew_id AS crewId, a.severity, a.title, a.body, a.drill, " +
    "a.created_at AS createdAt, a.expires_at AS expiresAt, a.ended_at AS endedAt, a.end_reason AS endReason, u.name AS senderName, " +
    "r.seen_at AS seenAt, r.acknowledged_at AS acknowledgedAt, (r.user_id IS NOT NULL) AS addressed " +
    "FROM alerts a JOIN jobsites j ON j.id = a.jobsite_id LEFT JOIN users u ON u.id = a.created_by " +
    "LEFT JOIN alert_receipts r ON r.alert_id = a.id AND r.user_id = ? " +
    "WHERE a.company_id = ? AND (r.user_id IS NOT NULL OR a.created_by = ? OR ?) ORDER BY a.created_at DESC LIMIT 100"
  ).bind(ctx.userId, ctx.companyId, ctx.userId, supervisor ? 1 : 0).all();

  // Record that this phone received the alerts it was sent.
  const unseen = results.filter((a) => a.addressed && !a.seenAt);
  if (unseen.length) {
    await env.DB.batch(unseen.map((a) =>
      env.DB.prepare("UPDATE alert_receipts SET seen_at = ? WHERE alert_id = ? AND user_id = ? AND seen_at IS NULL").bind(stamp, a.id, ctx.userId)));
  }
  const alerts = results.map((a) => ({
    ...a, drill: Boolean(a.drill), addressed: Boolean(a.addressed), seenAt: a.seenAt ?? (a.addressed ? stamp : null),
    active: !a.endedAt && a.expiresAt > stamp,
  }));
  return json({ alerts, serverTime: stamp });
}

async function acknowledgeAlert(env, ctx, alertId) {
  requireCompany(ctx);
  await companyRow(env.DB, ctx, "alerts", alertId, "Alert");
  const stamp = now();
  const result = await env.DB.prepare(
    "UPDATE alert_receipts SET acknowledged_at = COALESCE(acknowledged_at, ?), seen_at = COALESCE(seen_at, ?) WHERE alert_id = ? AND user_id = ?"
  ).bind(stamp, stamp, alertId, ctx.userId).run();
  if (!result.meta.changes) fail(404, "This alert was not sent to you.");
  return json({ acknowledgedAt: stamp });
}

async function endAlert(request, env, ctx, alertId) {
  requireRole(ctx, SUPERVISORS, "alerts.send");
  const input = await readJson(request);
  const reason = oneOf(input.reason, ["cancelled", "all_clear"], "Reason");
  const alert = await companyRow(env.DB, ctx, "alerts", alertId, "Alert");
  if (alert.ended_at) fail(409, "This alert already ended.");
  await env.DB.prepare("UPDATE alerts SET ended_at = ?, end_reason = ? WHERE id = ?").bind(now(), reason, alert.id).run();
  await audit(env.DB, ctx, "alert." + reason, "alert", alert.id);
  if (reason === "all_clear") {
    await createAlert(env, ctx, {
      jobsiteId: alert.jobsite_id, crewId: alert.crew_id, severity: "info",
      title: "All clear: " + alert.title.slice(0, 68), body: text(input.note, 1000) || "The supervisor has given the all clear.",
      drill: Boolean(alert.drill), minutes: 60,
    });
  }
  return json({ ended: true });
}

async function alertReceipts(env, ctx, alertId) {
  requireRole(ctx, SUPERVISORS, "alerts.send");
  const alert = await companyRow(env.DB, ctx, "alerts", alertId, "Alert");
  const { results } = await env.DB.prepare(
    "SELECT u.id AS userId, u.name, r.seen_at AS seenAt, r.acknowledged_at AS acknowledgedAt FROM alert_receipts r " +
    "JOIN users u ON u.id = r.user_id WHERE r.alert_id = ? ORDER BY r.acknowledged_at IS NULL DESC, u.name"
  ).bind(alert.id).all();
  return json({
    receipts: results,
    counts: {
      total: results.length,
      seen: results.filter((r) => r.seenAt).length,
      acknowledged: results.filter((r) => r.acknowledgedAt).length,
    },
  });
}

// ---- Emergencies --------------------------------------------------------

async function declareEmergency(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  const site = await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite");
  const type = oneOf(input.type, Object.keys(EMERGENCY_TYPES), "Emergency type");
  const drill = Boolean(input.drill);
  if (drill && !SUPERVISORS.includes(ctx.role)) fail(403, "Only supervisors can start a drill.");
  const active = await env.DB.prepare("SELECT id FROM emergencies WHERE company_id = ? AND jobsite_id = ? AND closed_at IS NULL")
    .bind(ctx.companyId, site.id).first();
  if (active) return getEmergency(env, ctx, active.id);

  const [latitude, longitude] = point(input);
  const note = text(input.note, 1000);
  const label = (drill ? "DRILL: " : "") + EMERGENCY_TYPES[type];
  const { alertId } = await createAlert(env, ctx, {
    jobsiteId: site.id, crewId: null, severity: "emergency", title: label + " at " + site.name.slice(0, 50),
    body: (note ? note + " " : "") + "Tell your foreman you are OK or ask for help in JORDAN." +
      (site.assembly_point ? " Assembly point: " + site.assembly_point + "." : ""),
    drill, minutes: 12 * 60,
  });
  const emergencyId = uuid();
  await env.DB.prepare(
    "INSERT INTO emergencies (id, company_id, jobsite_id, type, drill, note, declared_by, declared_at, latitude, longitude, alert_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(emergencyId, ctx.companyId, site.id, type, drill ? 1 : 0, note, ctx.userId, now(), latitude, longitude, alertId).run();
  await audit(env.DB, ctx, "emergency.declared", "emergency", emergencyId);
  if (!drill) await enqueueEvent(env, ctx.companyId, "emergency.declared", { id: emergencyId, jobsiteId: site.id, type });
  return getEmergency(env, ctx, emergencyId, 201);
}

async function getEmergency(env, ctx, emergencyId, status = 200) {
  requireCompany(ctx);
  const row = await env.DB.prepare(
    "SELECT e.*, j.name AS jobsite_name, j.address, j.latitude AS site_latitude, j.longitude AS site_longitude, j.assembly_point, " +
    "j.emergency_contacts, u.name AS declared_by_name, cu.name AS commander_name FROM emergencies e JOIN jobsites j ON j.id = e.jobsite_id " +
    "LEFT JOIN users u ON u.id = e.declared_by LEFT JOIN users cu ON cu.id = e.commander_user_id WHERE e.id = ? AND e.company_id = ?"
  ).bind(id(emergencyId), ctx.companyId).first();
  if (!row) fail(404, "Emergency not found.");

  const audience = row.alert_id
    ? (await env.DB.prepare("SELECT user_id FROM alert_receipts WHERE alert_id = ?").bind(row.alert_id).all()).results.map((r) => r.user_id)
    : [];
  if (row.declared_by) audience.push(row.declared_by);
  const { results: answers } = await env.DB.prepare(
    "SELECT user_id AS userId, status, latitude, longitude, accuracy, updated_at AS updatedAt FROM roll_call WHERE emergency_id = ?"
  ).bind(row.id).all();
  const ids = [...new Set([...audience, ...answers.map((a) => a.userId)])];
  const names = ids.length
    ? new Map((await env.DB.prepare(`SELECT id, name FROM users WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all()).results.map((u) => [u.id, u.name]))
    : new Map();
  const supervisor = SUPERVISORS.includes(ctx.role);
  const people = ids.map((userId) => {
    const answer = answers.find((a) => a.userId === userId);
    const person = { userId, name: names.get(userId) ?? "Former member", status: answer?.status ?? "unknown", updatedAt: answer?.updatedAt ?? null };
    if (supervisor && answer) Object.assign(person, { latitude: answer.latitude, longitude: answer.longitude, accuracy: answer.accuracy });
    return person;
  }).sort((a, b) => ["needs_help", "unknown", "safe"].indexOf(a.status) - ["needs_help", "unknown", "safe"].indexOf(b.status) || a.name.localeCompare(b.name));

  return json({
    emergency: {
      id: row.id, type: row.type, typeLabel: EMERGENCY_TYPES[row.type], drill: Boolean(row.drill), note: row.note,
      jobsiteId: row.jobsite_id, jobsiteName: row.jobsite_name, address: row.address,
      siteLatitude: row.site_latitude, siteLongitude: row.site_longitude, assemblyPoint: row.assembly_point,
      emergencyContacts: row.emergency_contacts, declaredBy: row.declared_by_name ?? "Former member", declaredAt: row.declared_at,
      latitude: row.latitude, longitude: row.longitude, closedAt: row.closed_at, closingNote: row.closing_note,
      workMayResume: row.work_may_resume === null ? null : Boolean(row.work_may_resume),
      commanderUserId: row.commander_user_id, commanderName: row.commander_name ?? null, incidentId: row.incident_id,
      myStatus: answers.find((a) => a.userId === ctx.userId)?.status ?? "unknown",
    },
    counts: {
      safe: people.filter((p) => p.status === "safe").length,
      needsHelp: people.filter((p) => p.status === "needs_help").length,
      unknown: people.filter((p) => p.status === "unknown").length,
    },
    people,
  }, status);
}

async function activeEmergencies(env, ctx) {
  requireCompany(ctx);
  const { results } = await env.DB.prepare(
    "SELECT e.id, e.type, e.drill, e.jobsite_id AS jobsiteId, j.name AS jobsiteName, e.declared_at AS declaredAt FROM emergencies e " +
    "JOIN jobsites j ON j.id = e.jobsite_id WHERE e.company_id = ? AND e.closed_at IS NULL ORDER BY e.declared_at DESC"
  ).bind(ctx.companyId).all();
  return json({ emergencies: results.map((e) => ({ ...e, drill: Boolean(e.drill), typeLabel: EMERGENCY_TYPES[e.type] })) });
}

async function rollCallAnswer(request, env, ctx, emergencyId) {
  requireCompany(ctx);
  const input = await readJson(request);
  const emergency = await companyRow(env.DB, ctx, "emergencies", emergencyId, "Emergency");
  if (emergency.closed_at) fail(409, "This emergency is closed.");
  const status = oneOf(input.status, ["safe", "needs_help"], "Status");
  const [latitude, longitude] = point(input);
  const accuracy = input.accuracy == null ? null : Math.max(0, Math.min(100000, Number(input.accuracy) || 0));
  await env.DB.prepare(
    "INSERT INTO roll_call (emergency_id, user_id, status, latitude, longitude, accuracy, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT (emergency_id, user_id) DO UPDATE SET status = excluded.status, latitude = excluded.latitude, " +
    "longitude = excluded.longitude, accuracy = excluded.accuracy, updated_at = excluded.updated_at"
  ).bind(emergency.id, ctx.userId, status, latitude, longitude, accuracy, now()).run();
  return getEmergency(env, ctx, emergency.id);
}

async function closeEmergency(request, env, ctx, emergencyId) {
  requireRole(ctx, SUPERVISORS);
  const input = await readJson(request);
  const emergency = await companyRow(env.DB, ctx, "emergencies", emergencyId, "Emergency");
  if (emergency.closed_at) fail(409, "This emergency is already closed.");
  const note = text(input.note, 1000, { required: true, field: "Closing note" });
  if (typeof input.workMayResume !== "boolean") fail(400, "Say whether work may resume.");
  const { count } = await env.DB.prepare("SELECT COUNT(*) AS count FROM roll_call WHERE emergency_id = ? AND status = 'needs_help'")
    .bind(emergency.id).first();
  if (count && input.confirmNeedsHelp !== true) fail(409, count + " person still needs help. Confirm they are cared for before closing.");
  await env.DB.prepare("UPDATE emergencies SET closed_at = ?, closed_by = ?, closing_note = ?, work_may_resume = ? WHERE id = ?")
    .bind(now(), ctx.userId, note, input.workMayResume ? 1 : 0, emergency.id).run();
  if (emergency.alert_id) {
    await env.DB.prepare("UPDATE alerts SET ended_at = ?, end_reason = 'all_clear' WHERE id = ? AND ended_at IS NULL")
      .bind(now(), emergency.alert_id).run();
    await createAlert(env, ctx, {
      jobsiteId: emergency.jobsite_id, crewId: null, severity: "info",
      title: (emergency.drill ? "Drill ended" : "Emergency closed") + (input.workMayResume ? ": work may resume" : ": work stays stopped"), body: note,
      drill: Boolean(emergency.drill), minutes: 60,
    });
  }
  await audit(env.DB, ctx, "emergency.closed", "emergency", emergency.id);
  if (!emergency.drill) await enqueueEvent(env, ctx.companyId, "emergency.closed", { id: emergency.id, jobsiteId: emergency.jobsite_id, workMayResume: Boolean(input.workMayResume) });
  return getEmergency(env, ctx, emergency.id);
}

// ---- Home screens -------------------------------------------------------

async function home(url, env, ctx) {
  requireCompany(ctx);
  const checkin = await openCheckin(env.DB, ctx);
  const assigned = await env.DB.prepare(
    "SELECT c.id AS crewId, c.name AS crewName, c.jobsite_id AS jobsiteId, u.name AS foremanName, u.phone AS foremanPhone FROM crews c " +
    "JOIN crew_members cm ON cm.crew_id = c.id LEFT JOIN users u ON u.id = c.foreman_user_id " +
    "WHERE cm.user_id = ? AND c.company_id = ? ORDER BY c.jobsite_id IS NULL, c.name LIMIT 1"
  ).bind(ctx.userId, ctx.companyId).first();
  let siteId = checkin?.jobsiteId ?? assigned?.jobsiteId ?? null;
  if (!siteId && SUPERVISORS.includes(ctx.role)) {
    // Foremen see the jobsite of a crew they lead, else the first active one.
    const led = await env.DB.prepare(
      "SELECT c.jobsite_id FROM crews c JOIN jobsites j ON j.id = c.jobsite_id WHERE c.company_id = ? AND c.foreman_user_id = ? AND j.status = 'active' LIMIT 1"
    ).bind(ctx.companyId, ctx.userId).first();
    const first = led ? null : await env.DB.prepare("SELECT id FROM jobsites WHERE company_id = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 1")
      .bind(ctx.companyId).first();
    siteId = led?.jobsite_id ?? first?.id ?? null;
  }
  const site = siteId ? presentJobsite(await env.DB.prepare("SELECT * FROM jobsites WHERE id = ? AND company_id = ?").bind(siteId, ctx.companyId).first()) : null;
  const stamp = now();
  const [hazards, alerts, emergencies, mine] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS count FROM hazards WHERE company_id = ? AND status IN ('open', 'acknowledged', 'in_progress')" + (siteId ? " AND jobsite_id = ?" : ""))
      .bind(...[ctx.companyId, siteId].filter(Boolean)),
    env.DB.prepare(
      "SELECT COUNT(*) AS count FROM alerts a JOIN alert_receipts r ON r.alert_id = a.id AND r.user_id = ? " +
      "WHERE a.company_id = ? AND a.ended_at IS NULL AND a.expires_at > ? AND r.acknowledged_at IS NULL"
    ).bind(ctx.userId, ctx.companyId, stamp),
    env.DB.prepare(
      "SELECT e.id, e.type, e.drill, j.name AS jobsiteName FROM emergencies e JOIN jobsites j ON j.id = e.jobsite_id " +
      "WHERE e.company_id = ? AND e.closed_at IS NULL ORDER BY e.declared_at DESC"
    ).bind(ctx.companyId),
    env.DB.prepare("SELECT COUNT(*) AS count FROM hazards WHERE company_id = ? AND assigned_user_id = ? AND status IN ('open', 'acknowledged', 'in_progress')")
      .bind(ctx.companyId, ctx.userId),
  ]);
  return json({
    role: ctx.role,
    checkin,
    crew: assigned ?? null,
    jobsite: site,
    openHazards: hazards.results[0].count,
    unacknowledgedAlerts: alerts.results[0].count,
    assignedActions: mine.results[0].count,
    unreadNotifications: (await env.DB.prepare("SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND company_id = ? AND read_at IS NULL")
      .bind(ctx.userId, ctx.companyId).first()).count,
    emergencies: emergencies.results.map((e) => ({ ...e, drill: Boolean(e.drill), typeLabel: EMERGENCY_TYPES[e.type] })),
    ...(await workdayHome(env, ctx, siteId, checkin)),
    serverTime: stamp,
  });
}

// Safety operations overview: every jobsite in the company at once.
async function operations(env, ctx) {
  requireRole(ctx, SUPERVISORS, "reports.view");
  const stamp = now();
  const since = new Date(Date.now() - 16 * 36e5).toISOString();
  const [sites, hazards, onSite, emergencies, overdue, unacked] = await env.DB.batch([
    env.DB.prepare("SELECT id, name, status, latitude, longitude FROM jobsites WHERE company_id = ? AND status != 'closed' ORDER BY name").bind(ctx.companyId),
    env.DB.prepare(
      "SELECT jobsite_id AS jobsiteId, severity, COUNT(*) AS count FROM hazards WHERE company_id = ? AND status IN ('open', 'acknowledged', 'in_progress') GROUP BY jobsite_id, severity"
    ).bind(ctx.companyId),
    env.DB.prepare(
      "SELECT jobsite_id AS jobsiteId, COUNT(DISTINCT user_id) AS count FROM checkins WHERE company_id = ? AND checked_out_at IS NULL AND checked_in_at >= ? GROUP BY jobsite_id"
    ).bind(ctx.companyId, since),
    env.DB.prepare("SELECT id, jobsite_id AS jobsiteId, type, drill, declared_at AS declaredAt FROM emergencies WHERE company_id = ? AND closed_at IS NULL").bind(ctx.companyId),
    env.DB.prepare(
      "SELECT h.id, h.category, h.due_at AS dueAt, j.name AS jobsiteName, u.name AS ownerName FROM hazards h JOIN jobsites j ON j.id = h.jobsite_id " +
      "LEFT JOIN users u ON u.id = h.assigned_user_id WHERE h.company_id = ? AND h.due_at < ? AND h.status IN ('open', 'acknowledged', 'in_progress') ORDER BY h.due_at LIMIT 50"
    ).bind(ctx.companyId, stamp),
    env.DB.prepare(
      "SELECT a.id, a.title, a.severity, a.jobsite_id AS jobsiteId, COUNT(r.user_id) AS waiting FROM alerts a JOIN alert_receipts r ON r.alert_id = a.id " +
      "WHERE a.company_id = ? AND a.ended_at IS NULL AND a.expires_at > ? AND r.acknowledged_at IS NULL GROUP BY a.id ORDER BY a.created_at DESC LIMIT 50"
    ).bind(ctx.companyId, stamp),
  ]);
  const by = (rows, siteId) => rows.results.filter((r) => r.jobsiteId === siteId);
  return json({
    jobsites: sites.results.map((site) => ({
      ...site,
      onSite: by(onSite, site.id)[0]?.count ?? 0,
      openHazards: Object.fromEntries(by(hazards, site.id).map((r) => [r.severity, r.count])),
      emergency: by(emergencies, site.id).map((e) => ({ ...e, drill: Boolean(e.drill), typeLabel: EMERGENCY_TYPES[e.type] }))[0] ?? null,
      unacknowledgedAlerts: by(unacked, site.id).reduce((n, a) => n + a.waiting, 0),
    })),
    overdueActions: overdue.results,
    unacknowledgedAlerts: unacked.results,
    generatedAt: stamp,
  });
}

async function registerDevice(request, env, ctx) {
  const input = await readJson(request);
  const platform = oneOf(input.platform, ["ios", "android", "web"], "Platform");
  const token = text(input.token, 4096, { required: true, field: "Token" });
  const stamp = now();
  await env.DB.prepare(
    "INSERT INTO devices (id, user_id, session_id, platform, push_token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT (push_token) DO UPDATE SET user_id = excluded.user_id, session_id = excluded.session_id, updated_at = excluded.updated_at"
  ).bind(uuid(), ctx.userId, ctx.sessionId, platform, token, stamp, stamp).run();
  return json({ registered: true, pushConfigured: Boolean(env.PUSH) });
}

// Sends a test push to the signed-in person's own phones, so set-up can be checked.
async function testPush(env, ctx) {
  await limit(env, { headers: new Headers({ "CF-Connecting-IP": ctx.userId }) }, "push-test");
  if (!env.PUSH) return json({ configured: false, sent: 0, message: "Push is not set up on the server yet." });
  try {
    const counts = await env.PUSH.send(env, [ctx.userId], { title: "JORDAN test", body: "Push notifications reach this phone.", link: "/me" });
    return json({ configured: true, ...counts });
  } catch (error) {
    return json({ configured: true, sent: 0, error: error.message });
  }
}

// ---- Router -------------------------------------------------------------

// Requests that take longer than this are recorded for the health screens.
const SLOW_MS = 1500;

export async function handlePlatform(request, env, url) {
  const started = Date.now();
  const response = await routePlatform(request, env, url);
  const ms = Date.now() - started;
  if (ms > SLOW_MS) {
    const path = url.pathname.replace(/^\/api\/v1/, "").replace(/[0-9a-f-]{36}/g, ":id");
    await recordServiceEvent(env, "api.slow", true, ms, request.method + " " + path).catch(() => {});
  }
  return response;
}

async function routePlatform(request, env, url) {
  const path = url.pathname.replace(/^\/api\/v1/, "");
  const method = request.method;
  const route = (pattern) => path.match(pattern);
  let m;

  try {
    if (path === "/health" && method === "GET") {
      await env.DB.prepare("SELECT 1").first();
      return json({ ok: true, time: now() });
    }
    if (path === "/auth/register" && method === "POST") return await register(request, env);
    if (path === "/auth/login" && method === "POST") return await signIn(request, env);
    if (path === "/auth/reset/request" && method === "POST") return await requestReset(request, env);
    if (path === "/auth/reset" && method === "POST") return await completeReset(request, env);
    if (path === "/meta" && method === "GET") {
      return json({ hazardCategories: HAZARD_CATEGORIES, severities: SEVERITIES, emergencyTypes: EMERGENCY_TYPES, pushConfigured: Boolean(env.PUSH), emailConfigured: Boolean(messagingStatus(env).email), textConfigured: Boolean(messagingStatus(env).sms) });
    }

    // Routes that do not use a signed-in session: the two-step sign-in
    // step, the public work-zone feed, and the integration API (API keys).
    const open = await handleCompanyPlatform(request, env, url, null, path, method);
    if (open) return open;

    const ctx = await context(request, env.DB);
    if (path === "/auth/logout" && method === "POST") {
      await env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?").bind(now(), ctx.sessionId).run();
      return json({ signedOut: true });
    }
    if (path === "/me" && method === "GET") return await me(env, ctx);
    if (path === "/me" && method === "PATCH") return await updateProfile(request, env, ctx);
    if (path === "/me/delete" && method === "POST") return await deleteAccount(request, env, ctx);
    if (path === "/me/sessions" && method === "GET") return await listSessions(env, ctx);
    if ((m = route(/^\/me\/sessions\/([^/]+)$/)) && method === "DELETE") return await revokeSession(env, ctx, m[1]);
    if (path === "/me/devices" && method === "POST") return await registerDevice(request, env, ctx);
    if (path === "/me/devices/test" && method === "POST") return await testPush(env, ctx);

    if (path === "/companies" && method === "POST") return await createCompany(request, env, ctx);
    if (path === "/companies/join" && method === "POST") return await joinCompany(request, env, ctx);
    if (path === "/session/company" && method === "POST") return await switchCompany(request, env, ctx);
    if (path === "/company" && method === "GET") return await getCompany(env, ctx);
    if (path === "/company/join-code" && method === "POST") return await rotateJoinCode(env, ctx);
    if (path === "/company/members" && method === "GET") return await listMembers(env, ctx);
    if ((m = route(/^\/company\/members\/([^/]+)$/)) && method === "PATCH") return await updateMember(request, env, ctx, m[1]);

    if (path === "/home" && method === "GET") return await home(url, env, ctx);
    if (path === "/operations" && method === "GET") return await operations(env, ctx);

    if (path === "/jobsites" && method === "GET") return await listJobsites(env, ctx);
    if (path === "/jobsites" && method === "POST") return await saveJobsite(request, env, ctx);
    if ((m = route(/^\/jobsites\/([^/]+)$/))) {
      if (method === "GET") return await getJobsite(env, ctx, m[1]);
      if (method === "PUT") return await saveJobsite(request, env, ctx, m[1]);
    }
    if ((m = route(/^\/jobsites\/([^/]+)\/check-in$/)) && method === "POST") return await checkIn(request, env, ctx, m[1]);
    if (path === "/check-out" && method === "POST") return await checkOut(env, ctx);
    if ((m = route(/^\/jobsites\/([^/]+)\/roster$/))) {
      if (method === "GET") return await roster(url, env, ctx, m[1]);
      if (method === "POST") return await correctAttendance(request, env, ctx, m[1]);
    }

    if ((m = route(/^\/jobsites\/([^/]+)\/remind-missing$/)) && method === "POST") return await remindMissing(env, ctx, m[1]);
    if (path === "/notifications" && method === "GET") return await listNotifications(env, ctx);
    if (path === "/notifications/read" && method === "POST") return await readNotifications(env, ctx);

    if (path === "/crews" && method === "GET") return await listCrews(env, ctx);
    if (path === "/crews" && method === "POST") return await saveCrew(request, env, ctx);
    if ((m = route(/^\/crews\/([^/]+)$/)) && method === "PUT") return await saveCrew(request, env, ctx, m[1]);

    if (path === "/hazards/similar" && method === "GET") return await similarHazards(url, env, ctx);
    if (path === "/hazards" && method === "GET") return await listHazards(url, env, ctx);
    if (path === "/hazards" && method === "POST") return await createHazard(request, env, ctx);
    if ((m = route(/^\/hazards\/([^/]+)$/)) && method === "GET") return await getHazard(env, ctx, m[1]);
    if ((m = route(/^\/hazards\/([^/]+)\/actions$/)) && method === "POST") return await hazardAction(request, env, ctx, m[1]);

    if (path === "/alerts" && method === "GET") return await listAlerts(url, env, ctx);
    if (path === "/alerts" && method === "POST") return await sendAlert(request, env, ctx);
    if ((m = route(/^\/alerts\/([^/]+)\/ack$/)) && method === "POST") return await acknowledgeAlert(env, ctx, m[1]);
    if ((m = route(/^\/alerts\/([^/]+)\/end$/)) && method === "POST") return await endAlert(request, env, ctx, m[1]);
    if ((m = route(/^\/alerts\/([^/]+)\/receipts$/)) && method === "GET") return await alertReceipts(env, ctx, m[1]);

    if (path === "/emergencies" && method === "GET") return await activeEmergencies(env, ctx);
    if (path === "/emergencies" && method === "POST") return await declareEmergency(request, env, ctx);
    if ((m = route(/^\/emergencies\/([^/]+)$/)) && method === "GET") return await getEmergency(env, ctx, m[1]);
    if ((m = route(/^\/emergencies\/([^/]+)\/roll-call$/)) && method === "POST") return await rollCallAnswer(request, env, ctx, m[1]);
    if ((m = route(/^\/emergencies\/([^/]+)\/close$/)) && method === "POST") return await closeEmergency(request, env, ctx, m[1]);

    const handled = await handleWorkday(request, env, url, ctx, path, method);
    if (handled) return handled;
    const more = await handleCompanyPlatform(request, env, url, ctx, path, method);
    if (more) return more;
    const files = await handleFiles(request, env, url, ctx, path, method);
    if (files) return files;

    return json({ error: "Not found." }, 404);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error("JORDAN API error", path, err?.message);
    await recordServiceEvent(env, "api.error", false, null, method + " " + path.replace(/[0-9a-f-]{36}/g, ":id") + " " + String(err?.message ?? "").slice(0, 200)).catch(() => {});
    return json({ error: "Something went wrong on the JORDAN service. Try again." }, 500);
  }
}
