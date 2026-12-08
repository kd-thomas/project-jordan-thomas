// JORDAN platform, phase 3: account security, company structure, field
// tools, knowledge checks and Safety Ops tools. Integrations, support and
// reliability live in integrations.mjs. Every company-owned query filters on
// the company in the session.
import {
  fail, now, uuid, json, text, oneOf, point, id, readJson, requireCompany, requireRole, audit, auditHash,
  supervisorsOf, notify, companyRow, sha256, hashPassword, sameText, randomHex, createSession, limit, checkIn,
  SUPERVISORS, ROLES,
} from "./platform.mjs";
import { companySettings, pointInPolygon } from "./workday.mjs";
import { handleIntegrations, runIntegrationAutomations } from "./integrations.mjs";
export { enqueueEvent, recordServiceEvent, apiKeyContext } from "./integrations.mjs";

const rows = async (env, sql, ...values) => (await env.DB.prepare(sql).bind(...values).all()).results;
const one = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).first();
const run = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).run();
const parse = (value, fallback) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };
const isSupervisor = (ctx) => SUPERVISORS.includes(ctx.role);
const placeholders = (list) => list.map(() => "?").join(",");

// ---- Two-step sign-in (authenticator app codes, RFC 6238) ------------------

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(bytes) {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(textValue) {
  const clean = String(textValue).toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

export async function totpAt(secret, step) {
  const key = await crypto.subtle.importKey("raw", base32Decode(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const counter = new Uint8Array(8);
  let n = step;
  for (let i = 7; i >= 0; i--) { counter[i] = n & 255; n = Math.floor(n / 256); }
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = mac[mac.length - 1] & 15;
  const code = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(code % 1e6).padStart(6, "0");
}

// Accepts the current 30-second code or one step either side, and never the
// same step twice. Returns the step used, or null.
export async function verifyTotp(secret, code, lastStep, at = Date.now()) {
  const clean = String(code ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const step = Math.floor(at / 30000);
  for (const s of [step - 1, step, step + 1]) {
    if (lastStep != null && s <= lastStep) continue;
    if (sameText(await totpAt(secret, s), clean)) return s;
  }
  return null;
}

// Secrets are encrypted with MFA_KEY (32 random bytes, base64) when the
// service has one. Without it they are stored as-is, which the release
// checklist flags.
async function sealKey(env) {
  if (!env.MFA_KEY) return null;
  const raw = Uint8Array.from(atob(env.MFA_KEY), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function sealSecret(env, secret) {
  const key = await sealKey(env);
  if (!key) return "plain:" + secret;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(secret)));
  return "v1:" + btoa(String.fromCharCode(...iv)) + ":" + btoa(String.fromCharCode(...data));
}

export async function openSecret(env, stored) {
  if (!stored) return null;
  if (stored.startsWith("plain:")) return stored.slice(6);
  const [, ivText, dataText] = stored.split(":");
  const key = await sealKey(env);
  if (!key) fail(500, "Two-step sign-in is not available on this server.");
  const iv = Uint8Array.from(atob(ivText), (c) => c.charCodeAt(0));
  const data = Uint8Array.from(atob(dataText), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data));
}

function recoveryCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const raw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return raw.slice(0, 5) + "-" + raw.slice(5);
}

async function newRecoveryCodes(env, userId) {
  const codes = Array.from({ length: 10 }, recoveryCode);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM mfa_recovery_codes WHERE user_id = ?").bind(userId),
    ...await Promise.all(codes.map(async (c) => env.DB.prepare("INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES (?, ?)").bind(userId, await sha256(c.replace("-", ""))))),
  ]);
  return codes;
}

// Checks an authenticator code or an unused recovery code for this person.
async function checkSecondFactor(env, userId, code) {
  const user = await one(env, "SELECT mfa_secret, mfa_last_step FROM users WHERE id = ?", userId);
  if (!user?.mfa_secret) return false;
  const step = await verifyTotp(await openSecret(env, user.mfa_secret), code, user.mfa_last_step);
  if (step !== null) {
    await run(env, "UPDATE users SET mfa_last_step = ? WHERE id = ?", step, userId);
    return true;
  }
  const clean = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length !== 10) return false;
  const used = await run(env, "UPDATE mfa_recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL", now(), userId, await sha256(clean));
  return used.meta.changes === 1;
}

async function finishSignIn(request, env) {
  await limit(env, request, "mfa");
  const input = await readJson(request);
  const challengeId = id(input.challenge, "Challenge");
  const challenge = await one(env, "SELECT * FROM mfa_challenges WHERE id = ?", challengeId);
  if (!challenge || challenge.expires_at < now() || challenge.attempts >= 5) fail(401, "That sign-in timed out. Start again.");
  await run(env, "UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = ?", challengeId);
  if (!(await checkSecondFactor(env, challenge.user_id, input.code))) fail(401, "That code did not work. Check the time on your phone and try again.");
  await run(env, "DELETE FROM mfa_challenges WHERE id = ?", challengeId);
  const user = await one(env, "SELECT id, name, email FROM users WHERE id = ?", challenge.user_id);
  const membership = await one(env, "SELECT company_id FROM memberships WHERE user_id = ? AND status = 'active' ORDER BY created_at LIMIT 1", user.id);
  const session = await createSession(env.DB, user.id, membership?.company_id ?? null, challenge.device_label);
  await audit(env.DB, { userId: user.id, companyId: membership?.company_id ?? null }, "account.signin_2step", "user", user.id);
  return json({ ...session, user });
}

async function security(env, ctx) {
  const user = await one(env, "SELECT mfa_enabled_at FROM users WHERE id = ?", ctx.userId);
  const left = await one(env, "SELECT COUNT(*) AS n FROM mfa_recovery_codes WHERE user_id = ? AND used_at IS NULL", ctx.userId);
  return json({ mfaEnabled: Boolean(user?.mfa_enabled_at), mfaEnabledAt: user?.mfa_enabled_at ?? null, recoveryCodesLeft: left.n, encrypted: Boolean(env.MFA_KEY) });
}

async function startMfa(env, ctx) {
  const user = await one(env, "SELECT email, mfa_enabled_at FROM users WHERE id = ?", ctx.userId);
  if (user.mfa_enabled_at) fail(409, "Two-step sign-in is already on.");
  const secret = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
  await run(env, "UPDATE users SET mfa_secret = ?, mfa_last_step = NULL WHERE id = ?", await sealSecret(env, secret), ctx.userId);
  const label = encodeURIComponent("JORDAN:" + user.email);
  return json({ secret, otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=JORDAN&algorithm=SHA1&digits=6&period=30` });
}

async function enableMfa(request, env, ctx) {
  const input = await readJson(request);
  const user = await one(env, "SELECT mfa_secret, mfa_enabled_at FROM users WHERE id = ?", ctx.userId);
  if (user.mfa_enabled_at) fail(409, "Two-step sign-in is already on.");
  if (!user.mfa_secret) fail(400, "Start setup first.");
  const step = await verifyTotp(await openSecret(env, user.mfa_secret), input.code, null);
  if (step === null) fail(400, "That code did not match. Check the time on your phone and try again.");
  await run(env, "UPDATE users SET mfa_enabled_at = ?, mfa_last_step = ? WHERE id = ?", now(), step, ctx.userId);
  const codes = await newRecoveryCodes(env, ctx.userId);
  await audit(env.DB, ctx, "account.mfa_on", "user", ctx.userId);
  return json({ enabled: true, recoveryCodes: codes });
}

async function disableMfa(request, env, ctx) {
  const input = await readJson(request);
  const user = await one(env, "SELECT password_hash, password_salt, mfa_enabled_at FROM users WHERE id = ?", ctx.userId);
  if (!user.mfa_enabled_at) fail(409, "Two-step sign-in is already off.");
  const hash = await hashPassword(String(input.password ?? ""), user.password_salt);
  if (!sameText(hash, user.password_hash)) fail(401, "Password is incorrect.");
  if (!(await checkSecondFactor(env, ctx.userId, input.code))) fail(401, "That code did not work.");
  // Admins in companies that require it cannot turn it off.
  const locked = await rows(env, "SELECT c.settings FROM memberships m JOIN companies c ON c.id = m.company_id WHERE m.user_id = ? AND m.status = 'active' AND m.role = 'admin'", ctx.userId);
  if (locked.some((c) => companySettings(c.settings).requireAdminMfa)) fail(409, "Your company requires two-step sign-in for admins.");
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET mfa_secret = NULL, mfa_enabled_at = NULL, mfa_last_step = NULL WHERE id = ?").bind(ctx.userId),
    env.DB.prepare("DELETE FROM mfa_recovery_codes WHERE user_id = ?").bind(ctx.userId),
  ]);
  await audit(env.DB, ctx, "account.mfa_off", "user", ctx.userId);
  return json({ enabled: false });
}

async function regenerateRecovery(request, env, ctx) {
  const input = await readJson(request);
  if (!(await checkSecondFactor(env, ctx.userId, input.code))) fail(401, "That code did not work.");
  return json({ recoveryCodes: await newRecoveryCodes(env, ctx.userId) });
}

// ---- Tamper-evident activity log ---------------------------------------------

async function verifyAudit(env, ctx) {
  requireRole(ctx, ["admin"]);
  const list = await rows(env, "SELECT * FROM audit_log WHERE company_id = ? AND seq IS NOT NULL ORDER BY seq", ctx.companyId);
  let prev = null;
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    if (row.seq !== i + 1 || row.prev_hash !== prev || row.hash !== await auditHash(prev, row)) {
      return json({ intact: false, checked: i, brokenAtSeq: row.seq ?? i + 1, brokenAt: row.created_at });
    }
    prev = row.hash;
  }
  const older = await one(env, "SELECT COUNT(*) AS n FROM audit_log WHERE company_id = ? AND seq IS NULL", ctx.companyId);
  return json({ intact: true, checked: list.length, beforeChain: older.n });
}

// ---- Company profile and setup ---------------------------------------------------

function presentCompany(c) {
  return {
    id: c.id, name: c.name, legalName: c.legal_name, phone: c.phone, address: c.address, website: c.website,
    brandColor: c.brand_color, logo: c.logo, setupCompletedAt: c.setup_completed_at,
  };
}

async function getProfile(env, ctx) {
  requireCompany(ctx);
  return json({ profile: presentCompany(await one(env, "SELECT * FROM companies WHERE id = ?", ctx.companyId)) });
}

async function saveProfile(request, env, ctx) {
  requireRole(ctx, ["admin"]);
  const input = await readJson(request);
  const name = text(input.name, 120, { required: true, field: "Company name" });
  const color = input.brandColor ? String(input.brandColor) : null;
  if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) fail(400, "Brand color must look like #0b56c4.");
  let logo = input.logo ?? null;
  if (logo !== null) {
    logo = String(logo);
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)) fail(400, "Logo must be a PNG, JPEG or WebP image.");
    if (logo.length > 60000) fail(413, "Logo is too large. Use an image under 40 KB.");
  }
  const website = text(input.website, 200);
  if (website && !/^https:\/\/[^\s]+$/.test(website)) fail(400, "Website must start with https://");
  await run(env, "UPDATE companies SET name = ?, legal_name = ?, phone = ?, address = ?, website = ?, brand_color = ?, logo = ? WHERE id = ?",
    name, text(input.legalName, 160), text(input.phone, 40), text(input.address, 300), website, color, logo, ctx.companyId);
  await audit(env.DB, ctx, "company.profile", "company", ctx.companyId);
  return getProfile(env, ctx);
}

async function setupStatus(env, ctx) {
  requireRole(ctx, ["admin"]);
  const c = await one(env, "SELECT * FROM companies WHERE id = ?", ctx.companyId);
  const count = async (sql) => (await one(env, sql, ctx.companyId)).n;
  const steps = [
    { key: "profile", label: "Company details", done: Boolean(c.legal_name || c.phone || c.address), link: "/company/profile" },
    { key: "jobsite", label: "Add your first jobsite", done: (await count("SELECT COUNT(*) AS n FROM jobsites WHERE company_id = ?")) > 0, link: "/sites/new" },
    { key: "people", label: "Invite your crew", done: (await count("SELECT COUNT(*) AS n FROM memberships WHERE company_id = ? AND status = 'active'")) > 1, link: "/team/invite" },
    { key: "crew", label: "Set up a crew", done: (await count("SELECT COUNT(*) AS n FROM crews WHERE company_id = ?")) > 0, link: "/crews/new" },
    { key: "contacts", label: "Emergency contacts", done: (await count("SELECT COUNT(*) AS n FROM emergency_contacts WHERE company_id = ?")) > 0, link: "/company/contacts" },
    { key: "settings", label: "Check safety settings", done: Boolean(c.settings), link: "/settings" },
  ];
  return json({ steps, completedAt: c.setup_completed_at });
}

async function completeSetup(env, ctx) {
  requireRole(ctx, ["admin"]);
  await run(env, "UPDATE companies SET setup_completed_at = COALESCE(setup_completed_at, ?) WHERE id = ?", now(), ctx.companyId);
  return setupStatus(env, ctx);
}

// ---- Regions, offices, divisions and departments ---------------------------------

const UNIT_KINDS = ["region", "office", "division", "department"];

async function listUnits(env, ctx) {
  requireCompany(ctx);
  const list = await rows(env,
    "SELECT u.id, u.kind, u.name, u.parent_id AS parentId, (SELECT COUNT(*) FROM jobsites j WHERE j.org_unit_id = u.id) AS jobsites, " +
    "(SELECT COUNT(*) FROM memberships m WHERE m.org_unit_id = u.id AND m.status = 'active') AS people FROM org_units u WHERE u.company_id = ? ORDER BY u.kind, u.name", ctx.companyId);
  return json({ units: list });
}

async function saveUnit(request, env, ctx, unitId) {
  requireRole(ctx, ["admin"]);
  const input = await readJson(request);
  const kind = oneOf(input.kind, UNIT_KINDS, "Kind");
  const name = text(input.name, 100, { required: true, field: "Name" });
  const parentId = input.parentId ? (await companyRow(env.DB, ctx, "org_units", input.parentId, "Parent")).id : null;
  if (unitId) {
    const unit = await companyRow(env.DB, ctx, "org_units", unitId, "Unit");
    if (parentId === unit.id) fail(400, "A unit cannot be inside itself.");
    await run(env, "UPDATE org_units SET kind = ?, name = ?, parent_id = ? WHERE id = ?", kind, name, parentId, unit.id);
  } else {
    unitId = uuid();
    await run(env, "INSERT INTO org_units (id, company_id, kind, name, parent_id, created_at) VALUES (?, ?, ?, ?, ?, ?)", unitId, ctx.companyId, kind, name, parentId, now());
  }
  await audit(env.DB, ctx, "org_unit.saved", "org_unit", unitId);
  return listUnits(env, ctx);
}

async function deleteUnit(env, ctx, unitId) {
  requireRole(ctx, ["admin"]);
  const unit = await companyRow(env.DB, ctx, "org_units", unitId, "Unit");
  await run(env, "DELETE FROM org_units WHERE id = ?", unit.id);
  await audit(env.DB, ctx, "org_unit.deleted", "org_unit", unit.id);
  return listUnits(env, ctx);
}

// ---- Contractors ---------------------------------------------------------------------

async function listContractors(env, ctx) {
  requireRole(ctx, SUPERVISORS);
  const list = await rows(env,
    "SELECT c.*, (SELECT COUNT(*) FROM memberships m WHERE m.contractor_id = c.id AND m.status = 'active') AS people FROM contractors c WHERE c.company_id = ? ORDER BY c.active DESC, c.name", ctx.companyId);
  return json({
    contractors: list.map((c) => ({
      id: c.id, name: c.name, contactName: c.contact_name, contactPhone: c.contact_phone, contactEmail: c.contact_email,
      insuranceExpiresOn: c.insurance_expires_on, notes: c.notes, active: Boolean(c.active), people: c.people,
    })),
  });
}

async function saveContractor(request, env, ctx, contractorId) {
  requireRole(ctx, ["admin"]);
  const input = await readJson(request);
  const insurance = input.insuranceExpiresOn ? String(input.insuranceExpiresOn) : null;
  if (insurance && !/^\d{4}-\d{2}-\d{2}$/.test(insurance)) fail(400, "Insurance date must be a date.");
  const values = [text(input.name, 120, { required: true, field: "Name" }), text(input.contactName, 80), text(input.contactPhone, 40), text(input.contactEmail, 254),
    insurance, text(input.notes, 1000), input.active === false ? 0 : 1];
  if (contractorId) {
    const c = await companyRow(env.DB, ctx, "contractors", contractorId, "Contractor");
    await run(env, "UPDATE contractors SET name = ?, contact_name = ?, contact_phone = ?, contact_email = ?, insurance_expires_on = ?, notes = ?, active = ? WHERE id = ?", ...values, c.id);
  } else {
    contractorId = uuid();
    await run(env, "INSERT INTO contractors (id, company_id, name, contact_name, contact_phone, contact_email, insurance_expires_on, notes, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      contractorId, ctx.companyId, ...values, now());
  }
  await audit(env.DB, ctx, "contractor.saved", "contractor", contractorId);
  return listContractors(env, ctx);
}

// ---- Custom roles ------------------------------------------------------------------

export const PERMISSIONS = {
  "alerts.send": "Send and end alerts",
  "hazards.manage": "Assign and work on hazard reports",
  "schedule.manage": "Create and change shifts",
  "attendance.manage": "Correct attendance and send check-in reminders",
  "checklists.approve": "Approve checklists and jobsite readiness",
  "briefings.run": "Run briefings and edit toolbox talks",
  "training.manage": "Assign training and see completion",
  "announcements.send": "Send announcements",
  "documents.manage": "Add and update safety documents",
  "zones.edit": "Draw work zones on the map",
  "reports.view": "See insights and the Safety Ops overview",
  "reports.export": "Download exports",
};

export function permissionsFor(raw) {
  return new Set(parse(raw, []).filter((p) => p in PERMISSIONS));
}

async function listRoles(env, ctx) {
  requireCompany(ctx);
  const list = await rows(env,
    "SELECT r.*, (SELECT COUNT(*) FROM memberships m WHERE m.custom_role_id = r.id AND m.status = 'active') AS people FROM custom_roles r WHERE r.company_id = ? ORDER BY r.name", ctx.companyId);
  return json({
    permissions: PERMISSIONS,
    roles: list.map((r) => ({ id: r.id, name: r.name, baseRole: r.base_role, permissions: parse(r.permissions, []), people: r.people })),
  });
}

async function saveRole(request, env, ctx, roleId) {
  requireRole(ctx, ["admin"]);
  const input = await readJson(request);
  const permissions = Array.isArray(input.permissions) ? [...new Set(input.permissions.filter((p) => p in PERMISSIONS))] : [];
  const values = [text(input.name, 60, { required: true, field: "Name" }), oneOf(input.baseRole, ROLES, "Base role"), JSON.stringify(permissions)];
  if (roleId) {
    const r = await companyRow(env.DB, ctx, "custom_roles", roleId, "Role");
    await run(env, "UPDATE custom_roles SET name = ?, base_role = ?, permissions = ? WHERE id = ?", ...values, r.id);
    // People with this role take its base role.
    await run(env, "UPDATE memberships SET role = ? WHERE custom_role_id = ? AND company_id = ?", values[1], r.id, ctx.companyId);
  } else {
    roleId = uuid();
    await run(env, "INSERT INTO custom_roles (id, company_id, name, base_role, permissions, created_at) VALUES (?, ?, ?, ?, ?, ?)", roleId, ctx.companyId, ...values, now());
  }
  await audit(env.DB, ctx, "role.saved", "custom_role", roleId);
  return listRoles(env, ctx);
}

async function deleteRole(env, ctx, roleId) {
  requireRole(ctx, ["admin"]);
  const r = await companyRow(env.DB, ctx, "custom_roles", roleId, "Role");
  await env.DB.batch([
    env.DB.prepare("UPDATE memberships SET custom_role_id = NULL WHERE custom_role_id = ?").bind(r.id),
    env.DB.prepare("DELETE FROM custom_roles WHERE id = ?").bind(r.id),
  ]);
  await audit(env.DB, ctx, "role.deleted", "custom_role", r.id);
  return listRoles(env, ctx);
}

// Department, contractor, custom role and temporary access for one person.
async function saveMemberDetails(request, env, ctx, userId) {
  requireRole(ctx, ["admin"]);
  const input = await readJson(request);
  const member = await one(env, "SELECT * FROM memberships WHERE user_id = ? AND company_id = ?", id(userId, "Person"), ctx.companyId);
  if (!member) fail(404, "Person not found.");
  const orgUnitId = input.orgUnitId ? (await companyRow(env.DB, ctx, "org_units", input.orgUnitId, "Department")).id : null;
  const contractorId = input.contractorId ? (await companyRow(env.DB, ctx, "contractors", input.contractorId, "Contractor")).id : null;
  const role = input.customRoleId ? await companyRow(env.DB, ctx, "custom_roles", input.customRoleId, "Role") : null;
  const workerType = oneOf(input.workerType, ["employee", "contractor", "temporary", "seasonal"], "Worker type", contractorId ? "contractor" : "employee");
  let accessUntil = null;
  if (input.accessUntil) {
    const t = Date.parse(input.accessUntil);
    if (!Number.isFinite(t)) fail(400, "Access end must be a date.");
    if (t < Date.now()) fail(400, "Access end must be in the future.");
    accessUntil = new Date(t).toISOString();
  }
  if (["temporary", "seasonal"].includes(workerType) && !accessUntil) fail(400, "Temporary and seasonal access needs an end date.");
  if (userId === ctx.userId && role && role.base_role !== "admin") fail(400, "You cannot remove your own admin role.");
  await run(env, "UPDATE memberships SET org_unit_id = ?, contractor_id = ?, custom_role_id = ?, access_until = ?, worker_type = ?" + (role ? ", role = ?" : "") + " WHERE user_id = ? AND company_id = ?",
    orgUnitId, contractorId, role?.id ?? null, accessUntil, workerType, ...(role ? [role.base_role] : []), member.user_id, ctx.companyId);
  await audit(env.DB, ctx, "member.details", "user", member.user_id);
  return json({ saved: true });
}

async function memberDirectory(env, ctx) {
  requireRole(ctx, SUPERVISORS);
  const list = await rows(env,
    "SELECT m.user_id AS userId, u.name, m.role, m.status, m.worker_type AS workerType, m.access_until AS accessUntil, m.org_unit_id AS orgUnitId, o.name AS orgUnitName, " +
    "m.contractor_id AS contractorId, c.name AS contractorName, m.custom_role_id AS customRoleId, r.name AS customRoleName FROM memberships m JOIN users u ON u.id = m.user_id " +
    "LEFT JOIN org_units o ON o.id = m.org_unit_id LEFT JOIN contractors c ON c.id = m.contractor_id LEFT JOIN custom_roles r ON r.id = m.custom_role_id " +
    "WHERE m.company_id = ? ORDER BY m.status, u.name", ctx.companyId);
  const stamp = now();
  return json({ people: list.map((p) => ({ ...p, accessEnded: Boolean(p.accessUntil && p.accessUntil <= stamp) })) });
}

// ---- Jobsite: roadway details and region ------------------------------------------------

async function saveRoadway(request, env, ctx, jobsiteId) {
  requireRole(ctx, SUPERVISORS);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const input = await readJson(request);
  const num = (value, min, max, field) => {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max) fail(400, field + " must be between " + min + " and " + max + ".");
    return n;
  };
  const start = num(input.startMilepost, 0, 5000, "Start mile marker");
  const end = num(input.endMilepost, 0, 5000, "End mile marker");
  const lanesTotal = num(input.lanesTotal, 1, 20, "Total lanes");
  const lanesClosed = num(input.lanesClosed, 0, 20, "Closed lanes");
  if (lanesTotal !== null && lanesClosed !== null && lanesClosed > lanesTotal) fail(400, "Closed lanes cannot be more than total lanes.");
  const orgUnitId = input.orgUnitId ? (await companyRow(env.DB, ctx, "org_units", input.orgUnitId, "Region")).id : null;
  await run(env,
    "UPDATE jobsites SET route_name = ?, direction = ?, start_milepost = ?, end_milepost = ?, speed_limit_mph = ?, lanes_closed = ?, lanes_total = ?, publish_feed = ?, org_unit_id = ?, updated_at = ? WHERE id = ?",
    text(input.routeName, 80), oneOf(input.direction, ["northbound", "southbound", "eastbound", "westbound", "inner_loop", "outer_loop", "both"], "Direction", null),
    start, end, num(input.speedLimitMph, 5, 85, "Speed limit"), lanesClosed, lanesTotal, input.publishFeed === true ? 1 : 0, orgUnitId, now(), site.id);
  await audit(env.DB, ctx, "jobsite.roadway", "jobsite", site.id);
  return getRoadway(env, ctx, site.id);
}

async function getRoadway(env, ctx, jobsiteId) {
  requireCompany(ctx);
  const s = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  return json({
    roadway: {
      routeName: s.route_name, direction: s.direction, startMilepost: s.start_milepost, endMilepost: s.end_milepost,
      speedLimitMph: s.speed_limit_mph, lanesClosed: s.lanes_closed, lanesTotal: s.lanes_total, publishFeed: Boolean(s.publish_feed), orgUnitId: s.org_unit_id,
      lengthMiles: s.start_milepost !== null && s.end_milepost !== null ? Math.abs(s.end_milepost - s.start_milepost) : null,
    },
  });
}

// ---- QR jobsite check-in ---------------------------------------------------------------

function checkinCode() {
  return "JS" + randomHex(10).toUpperCase();
}

async function getCheckinCode(env, ctx, jobsiteId, rotate) {
  requireRole(ctx, SUPERVISORS);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  let code = site.checkin_code;
  if (!code || rotate) {
    code = checkinCode();
    await run(env, "UPDATE jobsites SET checkin_code = ? WHERE id = ?", code, site.id);
    await audit(env.DB, ctx, rotate ? "jobsite.qr_rotated" : "jobsite.qr_created", "jobsite", site.id);
  }
  return json({ code, jobsiteName: site.name, link: "/#/check-in?code=" + code });
}

async function checkInWithCode(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  const code = String(input.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^JS[0-9A-F]{20}$/.test(code)) fail(400, "That is not a JORDAN jobsite code.");
  const site = await one(env, "SELECT id FROM jobsites WHERE company_id = ? AND checkin_code = ?", ctx.companyId, code);
  if (!site) fail(404, "That code is not for a jobsite in your company, or it was replaced. Ask your foreman for the current code.");
  const body = JSON.stringify({ latitude: input.latitude ?? null, longitude: input.longitude ?? null, accuracy: input.accuracy ?? null });
  return checkIn(new Request("https://jordan.local/", { method: "POST", headers: { "Content-Type": "application/json" }, body }), env, ctx, site.id, "qr");
}

// ---- Emergency contacts by time of day ------------------------------------------------------

function localTime(at, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { day, minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

export function onDutyNow(contact, at, timeZone) {
  const { day, minute } = localTime(at, timeZone);
  const days = parse(contact.days, [0, 1, 2, 3, 4, 5, 6]);
  if (contact.start_minute <= contact.end_minute) return days.includes(day) && minute >= contact.start_minute && minute < contact.end_minute;
  // Overnight: 18:00 to 06:00 counts the evening of a listed day and the next morning.
  const yesterday = (day + 6) % 7;
  return (days.includes(day) && minute >= contact.start_minute) || (days.includes(yesterday) && minute < contact.end_minute);
}

async function listContacts(url, env, ctx) {
  requireCompany(ctx);
  const jobsiteId = url.searchParams.get("jobsiteId") ? id(url.searchParams.get("jobsiteId"), "Jobsite") : null;
  const settings = companySettings((await one(env, "SELECT settings FROM companies WHERE id = ?", ctx.companyId))?.settings);
  const list = await rows(env,
    "SELECT c.*, j.name AS jobsite_name FROM emergency_contacts c LEFT JOIN jobsites j ON j.id = c.jobsite_id WHERE c.company_id = ?" +
    (jobsiteId ? " AND (c.jobsite_id = ? OR c.jobsite_id IS NULL)" : "") + " ORDER BY c.priority, c.name", ctx.companyId, ...(jobsiteId ? [jobsiteId] : []));
  const at = new Date();
  const contacts = list.map((c) => ({
    id: c.id, jobsiteId: c.jobsite_id, jobsiteName: c.jobsite_name, name: c.name, role: c.role, phone: c.phone, userId: c.user_id,
    days: parse(c.days, []), startMinute: c.start_minute, endMinute: c.end_minute, priority: c.priority, onDutyNow: onDutyNow(c, at, settings.timeZone),
  }));
  // Site-specific contacts come before company-wide ones; on-duty first.
  contacts.sort((a, b) => (b.onDutyNow - a.onDutyNow) || ((b.jobsiteId ? 1 : 0) - (a.jobsiteId ? 1 : 0)) || (a.priority - b.priority));
  return json({ contacts, timeZone: settings.timeZone });
}

async function saveContact(request, env, ctx, contactId) {
  requireRole(ctx, SUPERVISORS);
  const input = await readJson(request);
  const minute = (v, field) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 1440) fail(400, field + " is not a valid time."); return n; };
  const days = Array.isArray(input.days) ? [...new Set(input.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] : [0, 1, 2, 3, 4, 5, 6];
  if (!days.length) fail(400, "Pick at least one day.");
  const jobsiteId = input.jobsiteId ? (await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite")).id : null;
  const userId = input.userId ? (await one(env, "SELECT user_id FROM memberships WHERE user_id = ? AND company_id = ?", id(input.userId, "Person"), ctx.companyId))?.user_id ?? fail(400, "Pick someone in your company.") : null;
  const phone = text(input.phone, 40, { required: true, field: "Phone" });
  if (!/^[+0-9 ().-]{7,40}$/.test(phone)) fail(400, "Enter a phone number.");
  const values = [jobsiteId, text(input.name, 80, { required: true, field: "Name" }), text(input.role, 80), phone, userId, JSON.stringify(days.sort()),
    minute(input.startMinute ?? 0, "Start"), minute(input.endMinute ?? 1440, "End"), Math.max(1, Math.min(9, Number(input.priority) || 1))];
  if (contactId) {
    const c = await companyRow(env.DB, ctx, "emergency_contacts", contactId, "Contact");
    await run(env, "UPDATE emergency_contacts SET jobsite_id = ?, name = ?, role = ?, phone = ?, user_id = ?, days = ?, start_minute = ?, end_minute = ?, priority = ? WHERE id = ?", ...values, c.id);
  } else {
    contactId = uuid();
    await run(env, "INSERT INTO emergency_contacts (id, company_id, jobsite_id, name, role, phone, user_id, days, start_minute, end_minute, priority, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      contactId, ctx.companyId, ...values, now());
  }
  await audit(env.DB, ctx, "contact.saved", "emergency_contact", contactId);
  return json({ id: contactId }, 201);
}

async function deleteContact(env, ctx, contactId) {
  requireRole(ctx, SUPERVISORS);
  const c = await companyRow(env.DB, ctx, "emergency_contacts", contactId, "Contact");
  await run(env, "DELETE FROM emergency_contacts WHERE id = ?", c.id);
  return json({ deleted: true });
}

// ---- On-shift location sharing and work-zone events -------------------------------------------
// Only while checked in, only after the person turns it on, never after
// check-out. Entering a restricted area tells the person and their foreman.

async function shareLocation(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  const checkin = await one(env, "SELECT * FROM checkins WHERE company_id = ? AND user_id = ? AND checked_out_at IS NULL", ctx.companyId, ctx.userId);
  if (!checkin) fail(409, "Location sharing works only while you are checked in.");
  if (input.on === false) {
    await run(env, "UPDATE checkins SET share_location = 0 WHERE id = ?", checkin.id);
    return json({ sharing: false });
  }
  if (input.on === true) await run(env, "UPDATE checkins SET share_location = 1 WHERE id = ?", checkin.id);
  const sharing = input.on === true || Boolean(checkin.share_location);
  if (!sharing) fail(409, "Turn on location sharing first.");
  const [latitude, longitude] = point(input);
  if (latitude === null) return json({ sharing: true });
  const accuracy = input.accuracy == null ? null : Math.max(0, Math.min(100000, Number(input.accuracy) || 0));

  const features = await rows(env, "SELECT id, kind, label, points FROM map_features WHERE company_id = ? AND jobsite_id = ? AND kind IN ('zone', 'restricted')", ctx.companyId, checkin.jobsite_id);
  const inZone = features.some((f) => f.kind === "zone" && pointInPolygon(latitude, longitude, parse(f.points, [])));
  const restricted = features.find((f) => f.kind === "restricted" && pointInPolygon(latitude, longitude, parse(f.points, [])));
  const state = (features.some((f) => f.kind === "zone") ? (inZone ? "in" : "out") : "none") + (restricted ? ":restricted:" + restricted.id : "");
  const last = await one(env, "SELECT zone_state FROM location_pings WHERE checkin_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", checkin.id);
  const stamp = now();
  await run(env, "INSERT INTO location_pings (id, company_id, user_id, checkin_id, latitude, longitude, accuracy, zone_state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    uuid(), ctx.companyId, ctx.userId, checkin.id, latitude, longitude, accuracy, state, stamp);

  const events = [];
  const before = last?.zone_state ?? null;
  const wasIn = before?.startsWith("in");
  const wasRestricted = before?.includes(":restricted:");
  if (before !== null && state.startsWith("in") && !wasIn) events.push(["entered", null]);
  if (before !== null && state.startsWith("out") && wasIn) events.push(["left", null]);
  if (restricted && !wasRestricted) events.push(["entered_restricted", restricted.id]);
  if (!restricted && wasRestricted) events.push(["left_restricted", before.split(":restricted:")[1]]);
  for (const [kind, featureId] of events) {
    await run(env, "INSERT INTO zone_events (id, company_id, jobsite_id, user_id, kind, feature_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      uuid(), ctx.companyId, checkin.jobsite_id, ctx.userId, kind, featureId, stamp);
  }
  if (restricted && !wasRestricted) {
    const crew = await one(env, "SELECT c.foreman_user_id FROM crews c JOIN crew_members m ON m.crew_id = c.id WHERE c.company_id = ? AND m.user_id = ? AND c.jobsite_id = ? LIMIT 1",
      ctx.companyId, ctx.userId, checkin.jobsite_id);
    const label = restricted.label || "a restricted area";
    await notify(env, ctx.companyId, [ctx.userId], {
      kind: "zone.restricted", title: "You are in " + label, body: "Your phone shows you inside a restricted area. Check with your foreman before working here.", link: "/sites/" + checkin.jobsite_id + "/zones",
    });
    await notify(env, ctx.companyId, crew?.foreman_user_id ? [crew.foreman_user_id] : await supervisorsOf(env.DB, ctx.companyId), {
      kind: "zone.restricted", title: ctx.name + " entered " + label, body: "Location sharing shows them inside a restricted area.", link: "/sites/" + checkin.jobsite_id + "/zones",
    }, ctx.userId);
  }
  return json({ sharing: true, insideZone: state.startsWith("none") ? null : inZone, inRestrictedArea: Boolean(restricted), restrictedLabel: restricted?.label ?? null, events: events.map((e) => e[0]) });
}

async function zoneActivity(env, ctx, jobsiteId) {
  requireRole(ctx, SUPERVISORS);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const events = await rows(env,
    "SELECT e.kind, e.created_at AS createdAt, u.name, f.label FROM zone_events e JOIN users u ON u.id = e.user_id LEFT JOIN map_features f ON f.id = e.feature_id " +
    "WHERE e.company_id = ? AND e.jobsite_id = ? ORDER BY e.created_at DESC LIMIT 100", ctx.companyId, site.id);
  const sharing = await rows(env,
    "SELECT u.name, (SELECT zone_state FROM location_pings p WHERE p.checkin_id = c.id ORDER BY p.created_at DESC, p.rowid DESC LIMIT 1) AS state, " +
    "(SELECT created_at FROM location_pings p WHERE p.checkin_id = c.id ORDER BY p.created_at DESC LIMIT 1) AS lastAt FROM checkins c JOIN users u ON u.id = c.user_id " +
    "WHERE c.company_id = ? AND c.jobsite_id = ? AND c.checked_out_at IS NULL AND c.share_location = 1", ctx.companyId, site.id);
  return json({
    events,
    sharing: sharing.map((s) => ({ name: s.name, lastAt: s.lastAt, insideZone: s.state ? (s.state.startsWith("none") ? null : s.state.startsWith("in")) : null, inRestrictedArea: Boolean(s.state?.includes(":restricted:")) })),
    note: "Shown only for people who turned on location sharing and are checked in. It stops when they check out.",
  });
}

// ---- Knowledge checks on toolbox talks -----------------------------------------------------------

async function getQuiz(env, ctx, talkId) {
  requireCompany(ctx);
  const talk = await companyRow(env.DB, ctx, "talks", talkId, "Talk");
  const questions = parse(talk.quiz, []);
  const supervisor = isSupervisor(ctx) || ctx.grants?.has("briefings.run");
  const best = await one(env, "SELECT MAX(score * 100 / total) AS best, MAX(passed) AS passed FROM quiz_attempts WHERE company_id = ? AND user_id = ? AND talk_id = ?", ctx.companyId, ctx.userId, talk.id);
  return json({
    talkId: talk.id, title: talk.title, passPercent: talk.pass_percent ?? 80,
    questions: questions.map((q) => (supervisor ? q : { question: q.question, options: q.options })),
    myBest: best?.best ?? null, passed: Boolean(best?.passed),
  });
}

async function saveQuiz(request, env, ctx, talkId) {
  requireRole(ctx, SUPERVISORS, "briefings.run");
  const talk = await companyRow(env.DB, ctx, "talks", talkId, "Talk");
  const input = await readJson(request);
  if (!Array.isArray(input.questions) || input.questions.length > 10) fail(400, "Add up to 10 questions.");
  const questions = input.questions.map((q, i) => {
    const options = Array.isArray(q?.options) ? q.options.map((o) => text(o, 160)).filter(Boolean) : [];
    if (options.length < 2 || options.length > 5) fail(400, "Question " + (i + 1) + " needs 2 to 5 answers.");
    const answer = Number(q.answer);
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) fail(400, "Pick the right answer for question " + (i + 1) + ".");
    return { question: text(q.question, 300, { required: true, field: "Question " + (i + 1) }), options, answer };
  });
  const pass = Math.max(50, Math.min(100, Number(input.passPercent) || 80));
  await run(env, "UPDATE talks SET quiz = ?, pass_percent = ?, updated_at = ? WHERE id = ?", questions.length ? JSON.stringify(questions) : null, pass, now(), talk.id);
  await audit(env.DB, ctx, "talk.quiz", "talk", talk.id);
  return getQuiz(env, ctx, talk.id);
}

async function attemptQuiz(request, env, ctx, talkId) {
  requireCompany(ctx);
  const talk = await companyRow(env.DB, ctx, "talks", talkId, "Talk");
  const questions = parse(talk.quiz, []);
  if (!questions.length) fail(404, "This talk has no knowledge check.");
  const input = await readJson(request);
  if (!Array.isArray(input.answers) || input.answers.length !== questions.length) fail(400, "Answer every question.");
  const score = questions.reduce((n, q, i) => n + (Number(input.answers[i]) === q.answer ? 1 : 0), 0);
  const percent = Math.round((score / questions.length) * 100);
  const passed = percent >= (talk.pass_percent ?? 80);
  await run(env, "INSERT INTO quiz_attempts (id, company_id, talk_id, user_id, assignment_id, score, total, passed, answers, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    uuid(), ctx.companyId, talk.id, ctx.userId, input.assignmentId ? id(input.assignmentId) : null, score, questions.length, passed ? 1 : 0, JSON.stringify(input.answers.map(Number)), now());
  // Show which ones were wrong and the right answer, so the check teaches.
  return json({
    score, total: questions.length, percent, passed, passPercent: talk.pass_percent ?? 80,
    review: questions.map((q, i) => ({ question: q.question, correct: Number(input.answers[i]) === q.answer, rightAnswer: q.options[q.answer] })),
  });
}

// ---- Corrective-action dependencies ----------------------------------------------------------------

async function listDependencies(env, ctx, hazardId) {
  requireCompany(ctx);
  const h = await companyRow(env.DB, ctx, "hazards", hazardId, "Report");
  const waitsOn = await rows(env, "SELECT h.id, h.category, h.status, j.name AS jobsiteName FROM hazard_dependencies d JOIN hazards h ON h.id = d.depends_on_id JOIN jobsites j ON j.id = h.jobsite_id WHERE d.hazard_id = ?", h.id);
  const blocks = await rows(env, "SELECT h.id, h.category, h.status, j.name AS jobsiteName FROM hazard_dependencies d JOIN hazards h ON h.id = d.hazard_id JOIN jobsites j ON j.id = h.jobsite_id WHERE d.depends_on_id = ?", h.id);
  return json({ waitsOn, blocks });
}

async function addDependency(request, env, ctx, hazardId) {
  requireRole(ctx, SUPERVISORS, "hazards.manage");
  const h = await companyRow(env.DB, ctx, "hazards", hazardId, "Report");
  const input = await readJson(request);
  const other = await companyRow(env.DB, ctx, "hazards", input.dependsOnId, "Report");
  if (other.id === h.id) fail(400, "A report cannot wait on itself.");
  // Refuse loops: walk what `other` already waits on.
  const seen = new Set([other.id]);
  const queue = [other.id];
  while (queue.length) {
    const next = queue.shift();
    for (const r of await rows(env, "SELECT depends_on_id FROM hazard_dependencies WHERE hazard_id = ?", next)) {
      if (r.depends_on_id === h.id) fail(400, "That would make the two wait on each other.");
      if (!seen.has(r.depends_on_id)) { seen.add(r.depends_on_id); queue.push(r.depends_on_id); }
    }
  }
  await run(env, "INSERT OR IGNORE INTO hazard_dependencies (hazard_id, depends_on_id, company_id, created_at) VALUES (?, ?, ?, ?)", h.id, other.id, ctx.companyId, now());
  await audit(env.DB, ctx, "hazard.dependency", "hazard", h.id);
  return listDependencies(env, ctx, h.id);
}

async function removeDependency(env, ctx, hazardId, otherId) {
  requireRole(ctx, SUPERVISORS, "hazards.manage");
  const h = await companyRow(env.DB, ctx, "hazards", hazardId, "Report");
  await run(env, "DELETE FROM hazard_dependencies WHERE hazard_id = ? AND depends_on_id = ?", h.id, id(otherId));
  return listDependencies(env, ctx, h.id);
}

// ---- Saved views and search ---------------------------------------------------------------------

async function listViews(url, env, ctx) {
  requireCompany(ctx);
  const screen = url.searchParams.get("screen");
  const list = await rows(env, "SELECT * FROM saved_views WHERE company_id = ? AND (user_id = ? OR shared = 1)" + (screen ? " AND screen = ?" : "") + " ORDER BY name",
    ctx.companyId, ctx.userId, ...(screen ? [screen] : []));
  return json({ views: list.map((v) => ({ id: v.id, name: v.name, screen: v.screen, filters: parse(v.filters, {}), shared: Boolean(v.shared), mine: v.user_id === ctx.userId })) });
}

async function saveView(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  const filters = input.filters && typeof input.filters === "object" && !Array.isArray(input.filters) ? input.filters : {};
  const clean = Object.fromEntries(Object.entries(filters).slice(0, 12).map(([k, v]) => [String(k).slice(0, 40), String(v ?? "").slice(0, 200)]));
  const viewId = uuid();
  await run(env, "INSERT INTO saved_views (id, company_id, user_id, name, screen, filters, shared, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    viewId, ctx.companyId, ctx.userId, text(input.name, 60, { required: true, field: "Name" }), oneOf(input.screen, ["insights", "hazards", "ops", "incidents"], "Screen"),
    JSON.stringify(clean), input.shared === true && isSupervisor(ctx) ? 1 : 0, now());
  return json({ id: viewId }, 201);
}

async function deleteView(env, ctx, viewId) {
  requireCompany(ctx);
  const v = await companyRow(env.DB, ctx, "saved_views", viewId, "View");
  if (v.user_id !== ctx.userId && ctx.role !== "admin") fail(403, "Only the person who saved it can delete it.");
  await run(env, "DELETE FROM saved_views WHERE id = ?", v.id);
  return json({ deleted: true });
}

async function search(url, env, ctx) {
  requireCompany(ctx);
  const q = String(url.searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return json({ results: [] });
  const like = "%" + q.replace(/[%_\\]/g, (c) => "\\" + c) + "%";
  const L = " LIKE ? ESCAPE '\\'";
  const supervisor = isSupervisor(ctx);
  const results = [];
  const add = (type, list, title, sub, link) => list.forEach((r) => results.push({ type, title: title(r), subtitle: sub(r), link: link(r) }));
  add("Jobsite", await rows(env, "SELECT id, name, address, route_name FROM jobsites WHERE company_id = ? AND (name" + L + " OR address" + L + " OR route_name" + L + ") LIMIT 8", ctx.companyId, like, like, like),
    (r) => r.name, (r) => r.address || r.route_name || "", (r) => "/sites/" + r.id);
  // Workers see their own reports; supervisors see all, without revealing confidential reporters.
  add("Hazard", await rows(env, "SELECT h.id, h.category, h.status, j.name AS site FROM hazards h JOIN jobsites j ON j.id = h.jobsite_id WHERE h.company_id = ? AND (h.category" + L + " OR h.note" + L + ")" +
    (supervisor ? "" : " AND h.reporter_user_id = ?") + " ORDER BY h.reported_at DESC LIMIT 8", ctx.companyId, like, like, ...(supervisor ? [] : [ctx.userId])),
    (r) => r.category, (r) => r.site + " · " + r.status.replace("_", " "), (r) => "/hazards/" + r.id);
  add("Document", await rows(env, "SELECT id, title, kind FROM documents WHERE company_id = ? AND active = 1 AND (title" + L + " OR body" + L + ") LIMIT 8", ctx.companyId, like, like),
    (r) => r.title, (r) => r.kind.replace("_", " "), () => "/documents");
  add("Toolbox talk", await rows(env, "SELECT id, title FROM talks WHERE company_id = ? AND archived_at IS NULL AND (title" + L + " OR body" + L + ") LIMIT 6", ctx.companyId, like, like),
    (r) => r.title, () => "", (r) => "/talks/" + r.id);
  if (supervisor) {
    add("Person", await rows(env, "SELECT u.id, u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? AND u.name" + L + " LIMIT 8", ctx.companyId, like),
      (r) => r.name, (r) => r.role, () => "/team");
    add("Crew", await rows(env, "SELECT id, name FROM crews WHERE company_id = ? AND name" + L + " LIMIT 6", ctx.companyId, like), (r) => r.name, () => "", () => "/team");
    // Restricted incident records only for admins.
    add("Incident", await rows(env, "SELECT id, summary, type FROM incidents WHERE company_id = ? AND summary" + L + (ctx.role === "admin" ? "" : " AND restricted = 0") + " LIMIT 6", ctx.companyId, like),
      (r) => r.summary, (r) => r.type.replace("_", " "), (r) => "/incidents/" + r.id);
  }
  return json({ results });
}

// ---- Content reports and moderation ---------------------------------------------------------------

async function reportContent(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  const entity = oneOf(input.entity, ["announcement", "hazard"], "Item");
  const row = await companyRow(env.DB, ctx, entity === "announcement" ? "announcements" : "hazards", input.entityId, "Item");
  const reportId = uuid();
  await run(env, "INSERT INTO content_reports (id, company_id, reporter_id, entity, entity_id, reason, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    reportId, ctx.companyId, ctx.userId, entity, row.id, oneOf(input.reason, ["harassment", "personal_information", "false", "offensive", "other"], "Reason"), text(input.note, 500), now());
  const admins = (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role = 'admin'", ctx.companyId)).map((r) => r.user_id);
  await notify(env, ctx.companyId, admins, { kind: "moderation.report", title: "Someone reported " + (entity === "hazard" ? "a hazard note" : "an announcement"), body: "Review it in Moderation.", link: "/moderation" }, ctx.userId);
  return json({ reported: true }, 201);
}

async function listReports(env, ctx) {
  requireRole(ctx, ["admin"]);
  const list = await rows(env,
    "SELECT r.*, u.name AS reporter, a.title AS announcement_title, a.body AS announcement_body, h.note AS hazard_note, h.category AS hazard_category FROM content_reports r " +
    "LEFT JOIN users u ON u.id = r.reporter_id LEFT JOIN announcements a ON r.entity = 'announcement' AND a.id = r.entity_id LEFT JOIN hazards h ON r.entity = 'hazard' AND h.id = r.entity_id " +
    "WHERE r.company_id = ? ORDER BY r.status = 'open' DESC, r.created_at DESC LIMIT 100", ctx.companyId);
  return json({
    reports: list.map((r) => ({
      id: r.id, entity: r.entity, entityId: r.entity_id, reason: r.reason, note: r.note, status: r.status, reporter: r.reporter, createdAt: r.created_at,
      content: r.entity === "announcement" ? (r.announcement_title ?? "") + ": " + (r.announcement_body ?? "").slice(0, 300) : (r.hazard_category ?? "") + ": " + (r.hazard_note ?? "").slice(0, 300),
    })),
    note: "Hiding a hazard report hides only its written note. The report, its location and its corrective action stay visible, because the danger may be real.",
  });
}

async function decideReport(request, env, ctx, reportId) {
  requireRole(ctx, ["admin"]);
  const r = await companyRow(env.DB, ctx, "content_reports", reportId, "Report");
  const input = await readJson(request);
  const action = oneOf(input.action, ["hide", "dismiss", "restore"], "Action");
  const table = r.entity === "announcement" ? "announcements" : "hazards";
  if (action === "hide") await run(env, `UPDATE ${table} SET hidden_at = ? WHERE id = ? AND company_id = ?`, now(), r.entity_id, ctx.companyId);
  if (action === "restore") await run(env, `UPDATE ${table} SET hidden_at = NULL WHERE id = ? AND company_id = ?`, r.entity_id, ctx.companyId);
  await run(env, "UPDATE content_reports SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?", action === "hide" ? "hidden" : "dismissed", ctx.userId, now(), r.id);
  await audit(env.DB, ctx, "moderation." + action, r.entity, r.entity_id);
  return listReports(env, ctx);
}

// ---- Automations -----------------------------------------------------------------------------------

export async function runCompanyAutomations(env, at = new Date()) {
  const summary = {};
  const iso = (d) => d.toISOString();
  // Temporary and seasonal access ending within 3 days: tell admins once.
  const ending = await rows(env,
    "SELECT m.company_id, m.user_id, m.access_until, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.status = 'active' AND m.access_until IS NOT NULL AND m.access_until > ? AND m.access_until <= ?",
    iso(at), iso(new Date(at.getTime() + 3 * 864e5)));
  for (const m of ending) {
    if (!(await mark(env, "access-ending:" + m.company_id + ":" + m.user_id + ":" + m.access_until))) continue;
    const admins = (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role = 'admin'", m.company_id)).map((r) => r.user_id);
    await notify(env, m.company_id, admins, { kind: "member.access_ending", title: m.name + "'s access ends soon", body: "Ends " + m.access_until.slice(0, 10) + ". Extend it in Team if they are staying on.", link: "/team" });
  }
  summary.accessEnding = ending.length;
  // Contractor insurance expiring within 30 days.
  const insurance = await rows(env, "SELECT * FROM contractors WHERE active = 1 AND insurance_expires_on IS NOT NULL AND insurance_expires_on <= ?", iso(new Date(at.getTime() + 30 * 864e5)).slice(0, 10));
  for (const c of insurance) {
    if (!(await mark(env, "insurance:" + c.id + ":" + c.insurance_expires_on))) continue;
    const admins = (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role = 'admin'", c.company_id)).map((r) => r.user_id);
    await notify(env, c.company_id, admins, { kind: "contractor.insurance", title: c.name + " insurance " + (c.insurance_expires_on < iso(at).slice(0, 10) ? "has expired" : "expires soon"), body: "On file until " + c.insurance_expires_on + ".", link: "/company/contractors" });
  }
  // Location sharing ends at check-out; clear pings past the retention period.
  const companies = await rows(env, "SELECT id, settings FROM companies");
  for (const c of companies) {
    const days = companySettings(c.settings).locationRetentionDays;
    await run(env, "DELETE FROM location_pings WHERE company_id = ? AND created_at < ?", c.id, iso(new Date(at.getTime() - days * 864e5)));
  }
  await run(env, "UPDATE checkins SET share_location = 0 WHERE share_location = 1 AND checked_out_at IS NOT NULL");
  await run(env, "DELETE FROM mfa_challenges WHERE expires_at < ?", iso(at));
  Object.assign(summary, await runIntegrationAutomations(env, at));
  return summary;
}

async function mark(env, key) {
  const r = await run(env, "INSERT OR IGNORE INTO automation_marks (key, created_at) VALUES (?, ?)", key, now());
  return r.meta.changes === 1;
}

// ---- Router -------------------------------------------------------------------------------------------

export async function handleCompanyPlatform(request, env, url, ctx, path, method) {
  let m;
  const route = (pattern) => path.match(pattern);
  if (!ctx) {
    if (path === "/auth/mfa" && method === "POST") return finishSignIn(request, env);
    return handleIntegrations(request, env, url, null, path, method);
  }

  if (path === "/me/security" && method === "GET") return security(env, ctx);
  if (path === "/me/mfa/setup" && method === "POST") return startMfa(env, ctx);
  if (path === "/me/mfa/enable" && method === "POST") return enableMfa(request, env, ctx);
  if (path === "/me/mfa/disable" && method === "POST") return disableMfa(request, env, ctx);
  if (path === "/me/mfa/recovery-codes" && method === "POST") return regenerateRecovery(request, env, ctx);
  if (path === "/me/location" && method === "POST") return shareLocation(request, env, ctx);

  if (path === "/company/audit/verify" && method === "GET") return verifyAudit(env, ctx);
  if (path === "/company/profile" && method === "GET") return getProfile(env, ctx);
  if (path === "/company/profile" && method === "PUT") return saveProfile(request, env, ctx);
  if (path === "/company/setup" && method === "GET") return setupStatus(env, ctx);
  if (path === "/company/setup/complete" && method === "POST") return completeSetup(env, ctx);
  if (path === "/company/directory" && method === "GET") return memberDirectory(env, ctx);
  if ((m = route(/^\/company\/members\/([^/]+)\/details$/)) && method === "PUT") return saveMemberDetails(request, env, ctx, m[1]);

  if (path === "/org-units" && method === "GET") return listUnits(env, ctx);
  if (path === "/org-units" && method === "POST") return saveUnit(request, env, ctx);
  if ((m = route(/^\/org-units\/([^/]+)$/))) {
    if (method === "PUT") return saveUnit(request, env, ctx, m[1]);
    if (method === "DELETE") return deleteUnit(env, ctx, m[1]);
  }
  if (path === "/contractors" && method === "GET") return listContractors(env, ctx);
  if (path === "/contractors" && method === "POST") return saveContractor(request, env, ctx);
  if ((m = route(/^\/contractors\/([^/]+)$/)) && method === "PUT") return saveContractor(request, env, ctx, m[1]);
  if (path === "/custom-roles" && method === "GET") return listRoles(env, ctx);
  if (path === "/custom-roles" && method === "POST") return saveRole(request, env, ctx);
  if ((m = route(/^\/custom-roles\/([^/]+)$/))) {
    if (method === "PUT") return saveRole(request, env, ctx, m[1]);
    if (method === "DELETE") return deleteRole(env, ctx, m[1]);
  }

  if ((m = route(/^\/jobsites\/([^/]+)\/roadway$/))) {
    if (method === "GET") return getRoadway(env, ctx, m[1]);
    if (method === "PUT") return saveRoadway(request, env, ctx, m[1]);
  }
  if ((m = route(/^\/jobsites\/([^/]+)\/checkin-code$/)) && method === "GET") return getCheckinCode(env, ctx, m[1], false);
  if ((m = route(/^\/jobsites\/([^/]+)\/checkin-code$/)) && method === "POST") return getCheckinCode(env, ctx, m[1], true);
  if ((m = route(/^\/jobsites\/([^/]+)\/zone-activity$/)) && method === "GET") return zoneActivity(env, ctx, m[1]);
  if (path === "/check-in/code" && method === "POST") return checkInWithCode(request, env, ctx);

  if (path === "/emergency-contacts" && method === "GET") return listContacts(url, env, ctx);
  if (path === "/emergency-contacts" && method === "POST") return saveContact(request, env, ctx);
  if ((m = route(/^\/emergency-contacts\/([^/]+)$/))) {
    if (method === "PUT") return saveContact(request, env, ctx, m[1]);
    if (method === "DELETE") return deleteContact(env, ctx, m[1]);
  }

  if ((m = route(/^\/talks\/([^/]+)\/quiz$/))) {
    if (method === "GET") return getQuiz(env, ctx, m[1]);
    if (method === "PUT") return saveQuiz(request, env, ctx, m[1]);
  }
  if ((m = route(/^\/talks\/([^/]+)\/quiz\/attempts$/)) && method === "POST") return attemptQuiz(request, env, ctx, m[1]);

  if ((m = route(/^\/hazards\/([^/]+)\/dependencies$/))) {
    if (method === "GET") return listDependencies(env, ctx, m[1]);
    if (method === "POST") return addDependency(request, env, ctx, m[1]);
  }
  if ((m = route(/^\/hazards\/([^/]+)\/dependencies\/([^/]+)$/)) && method === "DELETE") return removeDependency(env, ctx, m[1], m[2]);

  if (path === "/saved-views" && method === "GET") return listViews(url, env, ctx);
  if (path === "/saved-views" && method === "POST") return saveView(request, env, ctx);
  if ((m = route(/^\/saved-views\/([^/]+)$/)) && method === "DELETE") return deleteView(env, ctx, m[1]);
  if (path === "/search" && method === "GET") return search(url, env, ctx);

  if (path === "/content-reports" && method === "POST") return reportContent(request, env, ctx);
  if (path === "/moderation" && method === "GET") return listReports(env, ctx);
  if ((m = route(/^\/moderation\/([^/]+)$/)) && method === "POST") return decideReport(request, env, ctx, m[1]);

  return handleIntegrations(request, env, url, ctx, path, method);
}
