// JORDAN platform API, phase 2: the workday.
//
// Shifts and call-outs, checklists and inspections, jobsite readiness,
// briefings and toolbox talks, training and certifications, incidents,
// stop-work, announcements and documents, work-zone map features, weather,
// analytics and exports. Same rules as phase 1: every query is scoped by
// the company on the caller's session, never by an id the client sends.

import {
  fail, now, uuid, json, text, oneOf, point, id, isoTime, readJson, requireCompany, requireRole, audit,
  supervisorsOf, notify, companyRow, createAlert, audienceFor, presentJobsite, SUPERVISORS, ROLES,
  HAZARD_CATEGORIES, SEVERITIES, EMERGENCY_TYPES,
} from "./platform.mjs";
import { STARTER_CHECKLISTS, STARTER_TALKS, STARTER_NOTE, STARTER_TALKS_ES, STARTER_NOTE_ES } from "./starter-content.mjs";
import { enqueueEvent } from "./company.mjs";
import { messagingStatus, sendEmail, sendText, appOrigin } from "./messaging.mjs";

// ---- Small helpers --------------------------------------------------------

const rows = async (env, sql, ...values) => (await env.DB.prepare(sql).bind(...values).all()).results;
const one = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).first();
const run = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).run();
const stmt = (env, sql, ...values) => env.DB.prepare(sql).bind(...values);
const isSupervisor = (ctx) => SUPERVISORS.includes(ctx.role);
const parse = (value, fallback) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };
const marks = (list) => list.map(() => "?").join(",");
const HOUR = 36e5;

async function member(env, ctx, userId, label = "Worker") {
  const row = await one(env, "SELECT u.id, u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? AND m.user_id = ? AND m.status = 'active'",
    ctx.companyId, id(userId, label));
  if (!row) fail(400, "Pick someone in your company.");
  return row;
}

async function names(env, ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Map();
  return new Map((await rows(env, `SELECT id, name FROM users WHERE id IN (${marks(list)})`, ...list)).map((u) => [u.id, u.name]));
}

async function mark(env, key) {
  // True the first time a key is seen; automations use it to send once.
  const result = await run(env, "INSERT OR IGNORE INTO automation_marks (key, created_at) VALUES (?, ?)", key, now());
  return result.meta.changes > 0;
}

function day(value, field) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) fail(400, field + " must be a date.");
  return value;
}

function bool(value) { return value === true || value === 1 || value === "true"; }

function range(url, defaultsDays = [-30, 0]) {
  const from = isoTime(url.searchParams.get("from"), "From") ?? new Date(Date.now() + defaultsDays[0] * 864e5).toISOString();
  const to = isoTime(url.searchParams.get("to"), "To") ?? new Date(Date.now() + defaultsDays[1] * 864e5 + 1).toISOString();
  if (to <= from) fail(400, "The end of the range must be after the start.");
  if (Date.parse(to) - Date.parse(from) > 400 * 864e5) fail(400, "Pick a range of 400 days or less.");
  return { from, to };
}

// CSV with spreadsheet formula injection neutralised.
function csv(filename, columns, list) {
  const cell = (value) => {
    let s = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const body = [columns.map((c) => cell(c[0])).join(","), ...list.map((r) => columns.map((c) => cell(typeof c[1] === "function" ? c[1](r) : r[c[1]])).join(","))].join("\r\n");
  return new Response("﻿" + body + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

// ---- Company settings ------------------------------------------------------

const DEFAULT_SETTINGS = {
  escalationMinutes: 3,
  escalateTo: "supervisors",
  missingCheckinMinutes: 15,
  heatCautionF: 90,
  heatDangerF: 103,
  windMph: 30,
  coldF: 20,
  locationRetentionDays: 90,
  weeklySummary: true,
  requireAdminMfa: false,
  allowAnonymousReports: false,
  textUnanswered: false,
  timeZone: "America/New_York",
  jurisdiction: "",
};

// Where the company works decides who enforces workplace safety rules.
// Source: OSHA, https://www.osha.gov/stateplans (checked December 2026).
// JORDAN shows this as a pointer, not legal advice.
const US_STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VI VA WA WV WI WY".split(" ");
const STATE_PLAN_ALL = new Set("AK AZ CA HI IN IA KY MD MI MN NV NM NC OR PR SC TN UT VT VA WA WY".split(" "));
const STATE_PLAN_PUBLIC = new Set("CT IL ME MA NJ NY VI".split(" "));

export function jurisdictionInfo(code) {
  if (!code) return null;
  const plan = STATE_PLAN_ALL.has(code) ? "state_plan" : STATE_PLAN_PUBLIC.has(code) ? "public_only" : "federal";
  return {
    code, plan,
    summary: plan === "state_plan" ? "This state runs its own OSHA-approved State Plan for private employers. Its rules can be stricter than federal OSHA, and serious injuries are reported to the state program."
      : plan === "public_only" ? "Federal OSHA covers private employers here. The state's own plan covers only state and local government workers."
      : "Federal OSHA covers private employers here.",
    link: "https://www.osha.gov/stateplans",
    caution: "Check your state DOT's work-zone rules and your contracts too. This is a pointer, not legal advice.",
  };
}

export function companySettings(raw) {
  const saved = parse(raw, {});
  const out = { ...DEFAULT_SETTINGS };
  for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
    if (saved[key] !== undefined && typeof saved[key] === typeof fallback) out[key] = saved[key];
  }
  return out;
}

function validTimeZone(value) {
  const zone = String(value ?? "America/New_York");
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return zone; } catch { fail(400, "Pick a valid time zone."); }
}

async function settingsFor(env, companyId) {
  return companySettings((await one(env, "SELECT settings FROM companies WHERE id = ?", companyId))?.settings);
}

async function saveSettings(request, env, ctx) {
  requireRole(ctx, ["admin"]);
  const input = await readJson(request);
  const clamp = (value, min, max, field) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max) fail(400, field + " must be between " + min + " and " + max + ".");
    return Math.round(n);
  };
  const settings = {
    escalationMinutes: clamp(input.escalationMinutes, 1, 15, "Escalation wait"),
    escalateTo: oneOf(input.escalateTo, ["supervisors", "admins"], "Escalate to", "supervisors"),
    missingCheckinMinutes: clamp(input.missingCheckinMinutes, 5, 120, "Missing check-in wait"),
    heatCautionF: clamp(input.heatCautionF, 70, 120, "Heat caution"),
    heatDangerF: clamp(input.heatDangerF, 80, 130, "Heat danger"),
    windMph: clamp(input.windMph, 10, 80, "Wind limit"),
    coldF: clamp(input.coldF, -40, 50, "Cold limit"),
    locationRetentionDays: clamp(input.locationRetentionDays, 7, 730, "Location retention"),
    weeklySummary: Boolean(input.weeklySummary),
    requireAdminMfa: Boolean(input.requireAdminMfa),
    allowAnonymousReports: Boolean(input.allowAnonymousReports),
    textUnanswered: Boolean(input.textUnanswered),
    timeZone: validTimeZone(input.timeZone),
    jurisdiction: input.jurisdiction ? oneOf(String(input.jurisdiction).toUpperCase(), US_STATES, "State") : "",
  };
  if (settings.heatDangerF <= settings.heatCautionF) fail(400, "Heat danger must be above heat caution.");
  if (settings.requireAdminMfa) {
    const me = await one(env, "SELECT mfa_enabled_at FROM users WHERE id = ?", ctx.userId);
    if (!me?.mfa_enabled_at) fail(400, "Turn on two-step sign-in for yourself first, so you are not locked out.");
  }
  await run(env, "UPDATE companies SET settings = ? WHERE id = ?", JSON.stringify(settings), ctx.companyId);
  await audit(env.DB, ctx, "company.settings", "company", ctx.companyId);
  return json({ settings, jurisdiction: jurisdictionInfo(settings.jurisdiction) });
}

// ---- Notification preferences ---------------------------------------------
// People can quiet routine topics. Safety topics (alerts, emergencies,
// hazards, stop-work, weather warnings, escalations) cannot be muted.

const MUTABLE = {
  schedule: ["crew.assigned", "shift.assigned", "shift.cancelled"],
  reminders: ["reminder."],
  training: ["training.", "cert."],
  announcements: ["announcement.", "document."],
  digest: ["digest."],
};

export function mutedTopic(kind) {
  for (const [topic, prefixes] of Object.entries(MUTABLE)) {
    if (prefixes.some((p) => (p.endsWith(".") ? kind.startsWith(p) : kind === p))) return topic;
  }
  return null;
}

async function getPrefs(env, ctx) {
  requireCompany(ctx);
  const saved = await rows(env, "SELECT topic, muted FROM notification_prefs WHERE user_id = ? AND company_id = ?", ctx.userId, ctx.companyId);
  return json({
    topics: Object.keys(MUTABLE).map((topic) => ({ topic, muted: Boolean(saved.find((s) => s.topic === topic)?.muted) })),
    alwaysOn: ["Alerts and emergencies", "Hazard reports and corrective actions", "Stop-work", "Severe weather", "Shift changes and missing check-ins"],
  });
}

async function savePrefs(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  const statements = [];
  for (const topic of Object.keys(MUTABLE)) {
    if (input[topic] === undefined) continue;
    statements.push(stmt(env,
      "INSERT INTO notification_prefs (user_id, company_id, topic, muted) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, company_id, topic) DO UPDATE SET muted = excluded.muted",
      ctx.userId, ctx.companyId, topic, input[topic] ? 1 : 0));
  }
  if (statements.length) await env.DB.batch(statements);
  return getPrefs(env, ctx);
}

// ---- Invitations and bulk import -------------------------------------------

async function listInvitations(env, ctx) {
  requireRole(ctx, SUPERVISORS);
  const list = await rows(env,
    "SELECT i.id, i.name, i.email, i.phone, i.role, i.crew_id AS crewId, c.name AS crewName, i.created_at AS createdAt, i.accepted_at AS acceptedAt " +
    "FROM invitations i LEFT JOIN crews c ON c.id = i.crew_id WHERE i.company_id = ? ORDER BY i.accepted_at IS NOT NULL, i.name", ctx.companyId);
  return json({
    invitations: list,
    counts: { pending: list.filter((i) => !i.acceptedAt).length, joined: list.filter((i) => i.acceptedAt).length },
  });
}

async function createInvitations(request, env, ctx) {
  requireRole(ctx, SUPERVISORS);
  const input = await readJson(request);
  if (!Array.isArray(input.people) || !input.people.length) fail(400, "Add at least one person.");
  if (input.people.length > 500) fail(400, "Import 500 people or fewer at a time.");
  const crews = new Set((await rows(env, "SELECT id FROM crews WHERE company_id = ?", ctx.companyId)).map((c) => c.id));
  const errors = [];
  const statements = [];
  const added = [];
  input.people.forEach((person, index) => {
    try {
      const email = text(person.email, 254, { required: true, field: "Email" }).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "Email is not valid.");
      const role = oneOf(person.role || "worker", ROLES, "Role");
      if (role === "admin" && ctx.role !== "admin") fail(403, "Only admins can invite admins.");
      const crewId = person.crewId || null;
      if (crewId && !crews.has(crewId)) fail(400, "Crew not found.");
      statements.push(stmt(env,
        "INSERT INTO invitations (id, company_id, name, email, phone, role, crew_id, invited_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT (company_id, email) DO UPDATE SET name = excluded.name, phone = excluded.phone, role = excluded.role, crew_id = excluded.crew_id",
        uuid(), ctx.companyId, text(person.name, 80, { required: true, field: "Name" }), email, text(person.phone, 30), role, crewId, ctx.userId, now()));
      added.push({ name: text(person.name, 80), email, phone: text(person.phone, 30) });
    } catch (error) {
      errors.push({ row: index + 1, error: error.message });
    }
  });
  if (statements.length) await env.DB.batch(statements);
  await audit(env.DB, ctx, "invitations.imported", "company", ctx.companyId);
  // Sent by email or text when a provider is set up; otherwise the app's share sheet is used.
  let emailed = 0, texted = 0;
  const channels = messagingStatus(env);
  if (input.send !== false && (channels.email || channels.sms) && added.length) {
    const company = await one(env, "SELECT name, join_code FROM companies WHERE id = ?", ctx.companyId);
    const inviter = (await one(env, "SELECT name FROM users WHERE id = ?", ctx.userId))?.name ?? "Your supervisor";
    const link = appOrigin(env) + "/#/join?code=" + company.join_code;
    for (const p of added.slice(0, 200)) {
      if (channels.email && await sendEmail(env, { to: p.email, subject: inviter + " invited you to " + company.name + " on JORDAN",
        text: `Hi ${p.name},\n\n${inviter} added you to ${company.name} on JORDAN, the jobsite safety app for road crews: shift details, hazard reports and crew alerts.\n\n1. Open ${link}\n2. Create your account with this email address (${p.email}).\n3. Company code: ${company.join_code}\n\nJORDAN is free for workers.\n\n--\n${inviter} lo agregó a ${company.name} en JORDAN. Abra ${link} y cree su cuenta con este correo. Código de la empresa: ${company.join_code}` })) emailed++;
      else if (channels.sms && p.phone && await sendText(env, { to: p.phone, text: `${inviter} added you to ${company.name} on JORDAN. Sign up with ${p.email}: ${link} Code: ${company.join_code}` })) texted++;
    }
  }
  return json({ added: statements.length, errors, emailed, texted }, statements.length ? 201 : 400);
}

async function deleteInvitation(env, ctx, invitationId) {
  requireRole(ctx, SUPERVISORS);
  await run(env, "DELETE FROM invitations WHERE id = ? AND company_id = ? AND accepted_at IS NULL", id(invitationId), ctx.companyId);
  return json({ deleted: true });
}

// Called when someone joins with the company code: a matching invitation
// sets their role and crew. Returns the role, or null with no invitation.
export async function applyInvitation(env, companyId, userId) {
  const user = await one(env, "SELECT email FROM users WHERE id = ?", userId);
  const invite = await one(env, "SELECT * FROM invitations WHERE company_id = ? AND email = ? AND accepted_at IS NULL", companyId, user.email);
  if (!invite) return null;
  const statements = [
    stmt(env, "UPDATE memberships SET role = ? WHERE user_id = ? AND company_id = ?", invite.role, userId, companyId),
    stmt(env, "UPDATE invitations SET accepted_at = ?, accepted_user_id = ? WHERE id = ?", now(), userId, invite.id),
  ];
  if (invite.crew_id) statements.push(stmt(env, "INSERT OR IGNORE INTO crew_members (crew_id, user_id) VALUES (?, ?)", invite.crew_id, userId));
  await env.DB.batch(statements);
  return invite.role;
}

// ---- Shifts and scheduling --------------------------------------------------

async function shiftPeople(env, shiftList) {
  // Who is on each shift: the crew, plus people added to it, minus call-outs.
  if (!shiftList.length) return new Map();
  const crewIds = [...new Set(shiftList.map((s) => s.crew_id).filter(Boolean))];
  const shiftIds = shiftList.map((s) => s.id);
  const crewRows = crewIds.length ? await rows(env, `SELECT crew_id, user_id FROM crew_members WHERE crew_id IN (${marks(crewIds)})`, ...crewIds) : [];
  const extra = await rows(env, `SELECT shift_id, user_id FROM shift_people WHERE shift_id IN (${marks(shiftIds)})`, ...shiftIds);
  const absent = await rows(env, `SELECT shift_id, user_id, reason, replacement_user_id, id FROM absences WHERE shift_id IN (${marks(shiftIds)})`, ...shiftIds);
  const acks = await rows(env, `SELECT shift_id, user_id, version FROM shift_acks WHERE shift_id IN (${marks(shiftIds)})`, ...shiftIds);
  const out = new Map();
  for (const shift of shiftList) {
    const ids = new Set([...crewRows.filter((r) => r.crew_id === shift.crew_id), ...extra.filter((r) => r.shift_id === shift.id)].map((r) => r.user_id));
    const callouts = absent.filter((a) => a.shift_id === shift.id);
    out.set(shift.id, {
      ids,
      working: [...ids].filter((u) => !callouts.some((a) => a.user_id === u)),
      callouts,
      acks: new Map(acks.filter((a) => a.shift_id === shift.id).map((a) => [a.user_id, a.version])),
    });
  }
  return out;
}

const shiftSelect =
  "SELECT s.*, j.name AS jobsite_name, c.name AS crew_name, c.foreman_user_id FROM shifts s JOIN jobsites j ON j.id = s.jobsite_id " +
  "LEFT JOIN crews c ON c.id = s.crew_id ";

async function presentShifts(env, ctx, list) {
  const people = await shiftPeople(env, list);
  const nameMap = await names(env, [...people.values()].flatMap((p) => [...p.ids, ...p.callouts.map((c) => c.replacement_user_id)]));
  return list.map((s) => {
    const p = people.get(s.id);
    const mine = p.ids.has(ctx.userId);
    const out = {
      id: s.id, jobsiteId: s.jobsite_id, jobsiteName: s.jobsite_name, crewId: s.crew_id, crewName: s.crew_name,
      startsAt: s.starts_at, endsAt: s.ends_at, notes: s.notes, status: s.status, version: s.version, updatedAt: s.updated_at,
      mine,
      myCallout: p.callouts.some((c) => c.user_id === ctx.userId),
      needsAck: mine && s.status === "scheduled" && s.version > 1 && (p.acks.get(ctx.userId) ?? 0) < s.version,
      headcount: p.working.length,
    };
    if (isSupervisor(ctx)) {
      out.people = [...p.ids].map((userId) => ({
        userId, name: nameMap.get(userId) ?? "Former member",
        calledOut: p.callouts.find((c) => c.user_id === userId)?.reason ?? (p.callouts.some((c) => c.user_id === userId) ? "" : null),
        acknowledged: s.version === 1 || (p.acks.get(userId) ?? 0) >= s.version,
      })).sort((a, b) => a.name.localeCompare(b.name));
      out.callouts = p.callouts.map((c) => ({
        id: c.id, userId: c.user_id, name: nameMap.get(c.user_id) ?? "Former member", reason: c.reason,
        replacementUserId: c.replacement_user_id, replacementName: nameMap.get(c.replacement_user_id) ?? null,
      }));
    }
    return out;
  });
}

async function listShifts(url, env, ctx) {
  requireCompany(ctx);
  const { from, to } = range(url, [-1, 14]);
  const where = ["s.company_id = ?", "s.starts_at < ?", "s.ends_at > ?"];
  const values = [ctx.companyId, to, from];
  const jobsiteId = url.searchParams.get("jobsiteId");
  if (jobsiteId) { where.push("s.jobsite_id = ?"); values.push(id(jobsiteId, "Jobsite")); }
  const list = await rows(env, shiftSelect + "WHERE " + where.join(" AND ") + " ORDER BY s.starts_at LIMIT 1000", ...values);
  let shifts = await presentShifts(env, ctx, list);
  if (!isSupervisor(ctx) || url.searchParams.get("mine") === "1") shifts = shifts.filter((s) => s.mine);
  return json({ shifts, from, to });
}

function shiftTimes(input) {
  const startsAt = isoTime(input.startsAt, "Start");
  const endsAt = isoTime(input.endsAt, "End");
  if (!startsAt || !endsAt) fail(400, "Set a start and end time.");
  if (endsAt <= startsAt) fail(400, "The shift must end after it starts.");
  if (Date.parse(endsAt) - Date.parse(startsAt) > 24 * HOUR) fail(400, "A shift can be 24 hours at most.");
  return { startsAt, endsAt };
}

async function shiftNotice(env, ctx, shiftRows, kind, title, body) {
  const people = await shiftPeople(env, shiftRows);
  const ids = [...people.values()].flatMap((p) => p.working);
  await notify(env, ctx.companyId, ids, { kind, title, body, link: "/schedule" }, ctx.userId);
}

async function createShifts(request, env, ctx) {
  requireRole(ctx, SUPERVISORS, "schedule.manage");
  const input = await readJson(request);
  const site = await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite");
  if (site.status === "closed") fail(400, "This jobsite is closed.");
  const crewIds = Array.isArray(input.crewIds) ? input.crewIds : input.crewId ? [input.crewId] : [null];
  if (crewIds.length > 30) fail(400, "Pick 30 crews or fewer.");
  for (const crewId of crewIds) if (crewId) await companyRow(env.DB, ctx, "crews", crewId, "Crew");
  const { startsAt, endsAt } = shiftTimes(input);
  const repeatDays = Math.max(0, Math.min(27, Number(input.repeatDays) || 0));
  const skipWeekends = Boolean(input.skipWeekends);
  const tzOffset = Math.max(-840, Math.min(840, Number(input.tzOffsetMinutes) || 0)); // minutes, like Date#getTimezoneOffset
  const notes = text(input.notes, 500);
  const stamp = now();
  const created = [];
  for (let d = 0; d <= repeatDays; d++) {
    const start = new Date(Date.parse(startsAt) + d * 864e5);
    const localDay = new Date(start.getTime() - tzOffset * 6e4).getUTCDay();
    if (skipWeekends && (localDay === 0 || localDay === 6)) continue;
    for (const crewId of crewIds) {
      created.push({
        id: uuid(), crew_id: crewId, starts_at: start.toISOString(),
        ends_at: new Date(Date.parse(endsAt) + d * 864e5).toISOString(),
      });
    }
  }
  if (!created.length) fail(400, "No days left after skipping weekends.");
  if (created.length > 300) fail(400, "That would create more than 300 shifts. Use a shorter range.");
  await env.DB.batch(created.map((s) => stmt(env,
    "INSERT INTO shifts (id, company_id, jobsite_id, crew_id, starts_at, ends_at, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    s.id, ctx.companyId, site.id, s.crew_id, s.starts_at, s.ends_at, notes, ctx.userId, stamp, stamp)));
  await audit(env.DB, ctx, "shifts.created", "jobsite", site.id);
  await shiftNotice(env, ctx, created, "shift.assigned", "New shift" + (created.length > 1 ? "s" : "") + " at " + site.name,
    created.length + " shift" + (created.length > 1 ? "s" : "") + " added to your schedule. Open JORDAN for the times.");
  return json({ created: created.length, shiftIds: created.map((s) => s.id) }, 201);
}

async function updateShift(request, env, ctx, shiftId) {
  requireRole(ctx, SUPERVISORS, "schedule.manage");
  const shift = await companyRow(env.DB, ctx, "shifts", shiftId, "Shift");
  if (shift.status === "cancelled") fail(409, "This shift was cancelled.");
  const input = await readJson(request);
  const { startsAt, endsAt } = shiftTimes({ startsAt: input.startsAt ?? shift.starts_at, endsAt: input.endsAt ?? shift.ends_at });
  const jobsiteId = input.jobsiteId ? (await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite")).id : shift.jobsite_id;
  const crewId = input.crewId === undefined ? shift.crew_id : input.crewId ? (await companyRow(env.DB, ctx, "crews", input.crewId, "Crew")).id : null;
  const notes = input.notes === undefined ? shift.notes : text(input.notes, 500);
  const changed = startsAt !== shift.starts_at || endsAt !== shift.ends_at || jobsiteId !== shift.jobsite_id || crewId !== shift.crew_id;
  await run(env, "UPDATE shifts SET starts_at = ?, ends_at = ?, jobsite_id = ?, crew_id = ?, notes = ?, version = version + ?, updated_at = ?, missing_notified_at = NULL, end_notified_at = NULL WHERE id = ?",
    startsAt, endsAt, jobsiteId, crewId, notes, changed ? 1 : 0, now(), shift.id);
  await audit(env.DB, ctx, "shift.updated", "shift", shift.id);
  if (changed) {
    const updated = await one(env, "SELECT * FROM shifts WHERE id = ?", shift.id);
    const site = await one(env, "SELECT name FROM jobsites WHERE id = ?", jobsiteId);
    await shiftNotice(env, ctx, [updated], "shift.changed", "Shift changed at " + site.name, "Your shift time or place changed. Open JORDAN to confirm you saw it.");
  }
  const [out] = await presentShifts(env, ctx, await rows(env, shiftSelect + "WHERE s.id = ?", shift.id));
  return json({ shift: out });
}

async function cancelShift(env, ctx, shiftId) {
  requireRole(ctx, SUPERVISORS, "schedule.manage");
  const shift = await companyRow(env.DB, ctx, "shifts", shiftId, "Shift");
  if (shift.status === "cancelled") return json({ cancelled: true });
  await run(env, "UPDATE shifts SET status = 'cancelled', version = version + 1, updated_at = ? WHERE id = ?", now(), shift.id);
  const site = await one(env, "SELECT name FROM jobsites WHERE id = ?", shift.jobsite_id);
  await shiftNotice(env, ctx, [shift], "shift.cancelled", "Shift cancelled at " + site.name, "A shift on your schedule was cancelled. Open JORDAN for details.");
  await audit(env.DB, ctx, "shift.cancelled", "shift", shift.id);
  return json({ cancelled: true });
}

async function copyShifts(request, env, ctx) {
  requireRole(ctx, SUPERVISORS, "schedule.manage");
  const input = await readJson(request);
  const fromStart = isoTime(input.fromStart, "Day to copy");
  const toStart = isoTime(input.toStart, "Day to fill");
  if (!fromStart || !toStart) fail(400, "Pick the day to copy and the day to fill.");
  const delta = Date.parse(toStart) - Date.parse(fromStart);
  if (delta === 0) fail(400, "Pick a different day.");
  const fromEnd = new Date(Date.parse(fromStart) + 864e5).toISOString();
  const source = await rows(env, "SELECT * FROM shifts WHERE company_id = ? AND status = 'scheduled' AND starts_at >= ? AND starts_at < ?", ctx.companyId, fromStart, fromEnd);
  if (!source.length) fail(404, "No shifts on that day to copy.");
  const stamp = now();
  const statements = [];
  const created = [];
  for (const s of source) {
    const copy = { id: uuid(), crew_id: s.crew_id, starts_at: new Date(Date.parse(s.starts_at) + delta).toISOString(), ends_at: new Date(Date.parse(s.ends_at) + delta).toISOString() };
    created.push(copy);
    statements.push(stmt(env,
      "INSERT INTO shifts (id, company_id, jobsite_id, crew_id, starts_at, ends_at, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      copy.id, ctx.companyId, s.jobsite_id, s.crew_id, copy.starts_at, copy.ends_at, s.notes, ctx.userId, stamp, stamp));
    statements.push(stmt(env, "INSERT INTO shift_people (shift_id, user_id) SELECT ?, user_id FROM shift_people WHERE shift_id = ?", copy.id, s.id));
  }
  await env.DB.batch(statements);
  await audit(env.DB, ctx, "shifts.copied", "company", ctx.companyId);
  await shiftNotice(env, ctx, created, "shift.assigned", "New shifts on your schedule", "Your foreman copied a day's roster. Open JORDAN for the times.");
  return json({ created: created.length }, 201);
}

async function ackShift(env, ctx, shiftId) {
  requireCompany(ctx);
  const shift = await companyRow(env.DB, ctx, "shifts", shiftId, "Shift");
  const people = (await shiftPeople(env, [shift])).get(shift.id);
  if (!people.ids.has(ctx.userId)) fail(403, "This shift is not on your schedule.");
  await run(env, "INSERT INTO shift_acks (shift_id, user_id, version, acknowledged_at) VALUES (?, ?, ?, ?) ON CONFLICT (shift_id, user_id) DO UPDATE SET version = excluded.version, acknowledged_at = excluded.acknowledged_at",
    shift.id, ctx.userId, shift.version, now());
  return json({ acknowledged: true, version: shift.version });
}

async function reportCallout(request, env, ctx, shiftId) {
  requireCompany(ctx);
  const shift = await companyRow(env.DB, ctx, "shifts", shiftId, "Shift");
  const input = await readJson(request);
  const userId = input.userId && isSupervisor(ctx) ? (await member(env, ctx, input.userId)).id : ctx.userId;
  const people = (await shiftPeople(env, [shift])).get(shift.id);
  if (!people.ids.has(userId)) fail(400, "That person is not on this shift.");
  const reason = text(input.reason, 300);
  await run(env, "INSERT INTO absences (id, company_id, shift_id, user_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (shift_id, user_id) DO UPDATE SET reason = excluded.reason",
    uuid(), ctx.companyId, shift.id, userId, reason, now());
  const crew = shift.crew_id ? await one(env, "SELECT foreman_user_id FROM crews WHERE id = ?", shift.crew_id) : null;
  const who = (await names(env, [userId])).get(userId);
  await notify(env, ctx.companyId, crew?.foreman_user_id ? [crew.foreman_user_id] : await supervisorsOf(env.DB, ctx.companyId), {
    kind: "shift.callout", title: who + " is out for a shift",
    body: (reason ? "Reason: " + reason + ". " : "") + "Open the schedule to assign a replacement.", link: "/schedule",
  }, ctx.userId);
  await audit(env.DB, ctx, "shift.callout", "shift", shift.id);
  return json({ calledOut: true }, 201);
}

async function assignReplacement(request, env, ctx, absenceId) {
  requireRole(ctx, SUPERVISORS, "schedule.manage");
  const absence = await companyRow(env.DB, ctx, "absences", absenceId, "Call-out");
  const input = await readJson(request);
  const replacement = await member(env, ctx, input.userId);
  const shift = await one(env, shiftSelect + "WHERE s.id = ?", absence.shift_id);
  await env.DB.batch([
    stmt(env, "UPDATE absences SET replacement_user_id = ? WHERE id = ?", replacement.id, absence.id),
    stmt(env, "INSERT OR IGNORE INTO shift_people (shift_id, user_id) VALUES (?, ?)", shift.id, replacement.id),
    stmt(env, "DELETE FROM absences WHERE shift_id = ? AND user_id = ?", shift.id, replacement.id),
  ]);
  const unavailable = await one(env, "SELECT note FROM availability WHERE user_id = ? AND company_id = ? AND day = ? AND available = 0",
    replacement.id, ctx.companyId, shift.starts_at.slice(0, 10));
  await notify(env, ctx.companyId, [replacement.id], {
    kind: "shift.assigned", title: "You were added to a shift at " + shift.jobsite_name,
    body: "You are covering for someone who is out. Open JORDAN for the time and place.", link: "/schedule",
  }, ctx.userId);
  await audit(env.DB, ctx, "shift.replacement", "shift", shift.id);
  return json({ assigned: true, warning: unavailable ? replacement.name + " marked this day as unavailable." : null });
}

async function addToShift(request, env, ctx, shiftId) {
  requireRole(ctx, SUPERVISORS, "schedule.manage");
  const shift = await companyRow(env.DB, ctx, "shifts", shiftId, "Shift");
  const input = await readJson(request);
  const person = await member(env, ctx, input.userId);
  if (input.remove === true) {
    await run(env, "DELETE FROM shift_people WHERE shift_id = ? AND user_id = ?", shift.id, person.id);
  } else {
    await run(env, "INSERT OR IGNORE INTO shift_people (shift_id, user_id) VALUES (?, ?)", shift.id, person.id);
    await notify(env, ctx.companyId, [person.id], { kind: "shift.assigned", title: "Added to a shift", body: "Open JORDAN for the time and place.", link: "/schedule" }, ctx.userId);
  }
  return json({ ok: true });
}

async function listAvailability(url, env, ctx) {
  requireCompany(ctx);
  const from = url.searchParams.get("from") ? day(url.searchParams.get("from"), "From") : new Date().toISOString().slice(0, 10);
  const to = url.searchParams.get("to") ? day(url.searchParams.get("to"), "To") : new Date(Date.now() + 28 * 864e5).toISOString().slice(0, 10);
  const list = await rows(env,
    "SELECT a.user_id AS userId, u.name, a.day, a.available, a.note FROM availability a JOIN users u ON u.id = a.user_id " +
    "WHERE a.company_id = ? AND a.day >= ? AND a.day <= ?" + (isSupervisor(ctx) ? "" : " AND a.user_id = ?") + " ORDER BY a.day, u.name",
    ...[ctx.companyId, from, to, ...(isSupervisor(ctx) ? [] : [ctx.userId])]);
  return json({ availability: list.map((a) => ({ ...a, available: Boolean(a.available) })) });
}

async function saveAvailability(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  const d = day(input.day, "Day");
  if (input.clear === true) {
    await run(env, "DELETE FROM availability WHERE user_id = ? AND company_id = ? AND day = ?", ctx.userId, ctx.companyId, d);
  } else {
    await run(env, "INSERT INTO availability (user_id, company_id, day, available, note) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, company_id, day) DO UPDATE SET available = excluded.available, note = excluded.note",
      ctx.userId, ctx.companyId, d, input.available ? 1 : 0, text(input.note, 200));
  }
  return json({ saved: true });
}

async function listHandoffs(env, ctx, jobsiteId) {
  requireCompany(ctx);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const list = await rows(env,
    "SELECT h.id, h.note, h.open_items AS openItems, h.created_at AS createdAt, u.name AS authorName FROM handoffs h " +
    "LEFT JOIN users u ON u.id = h.author_user_id WHERE h.company_id = ? AND h.jobsite_id = ? ORDER BY h.created_at DESC LIMIT 30", ctx.companyId, site.id);
  return json({ handoffs: list });
}

async function createHandoff(request, env, ctx, jobsiteId) {
  requireRole(ctx, SUPERVISORS);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const input = await readJson(request);
  const handoffId = uuid();
  await run(env, "INSERT INTO handoffs (id, company_id, jobsite_id, author_user_id, note, open_items, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    handoffId, ctx.companyId, site.id, ctx.userId, text(input.note, 3000, { required: true, field: "Handoff note" }), text(input.openItems, 2000), now());
  // Tell the foremen of the next shift at this jobsite.
  const next = await rows(env, "SELECT DISTINCT c.foreman_user_id FROM shifts s JOIN crews c ON c.id = s.crew_id WHERE s.company_id = ? AND s.jobsite_id = ? AND s.status = 'scheduled' AND s.starts_at > ? AND s.starts_at < ?",
    ctx.companyId, site.id, now(), new Date(Date.now() + 36 * HOUR).toISOString());
  await notify(env, ctx.companyId, next.map((r) => r.foreman_user_id), {
    kind: "handoff.new", title: "Shift handoff for " + site.name, body: "Read the handoff before your shift starts.", link: "/sites/" + site.id + "/handoffs",
  }, ctx.userId);
  await audit(env.DB, ctx, "handoff.created", "jobsite", site.id);
  return json({ id: handoffId }, 201);
}

async function attendanceHistory(url, env, ctx) {
  requireCompany(ctx);
  const { from, to } = range(url, [-30, 0]);
  const userId = isSupervisor(ctx) && url.searchParams.get("userId") ? id(url.searchParams.get("userId"), "Worker") : (isSupervisor(ctx) ? null : ctx.userId);
  const list = await rows(env,
    "SELECT ch.id, ch.user_id AS userId, u.name, j.name AS jobsiteName, ch.method, ch.checked_in_at AS checkedInAt, ch.checked_out_at AS checkedOutAt, ch.inside_zone AS insideZone " +
    "FROM checkins ch JOIN users u ON u.id = ch.user_id JOIN jobsites j ON j.id = ch.jobsite_id WHERE ch.company_id = ? AND ch.checked_in_at >= ? AND ch.checked_in_at < ?" +
    (userId ? " AND ch.user_id = ?" : "") + " ORDER BY ch.checked_in_at DESC LIMIT 2000",
    ...[ctx.companyId, from, to, ...(userId ? [userId] : [])]);
  return list.map((r) => ({
    ...r, insideZone: r.insideZone === null ? null : Boolean(r.insideZone),
    hours: r.checkedOutAt ? Math.round((Date.parse(r.checkedOutAt) - Date.parse(r.checkedInAt)) / 36e3) / 100 : null,
  }));
}

// ---- Checklists and inspections ---------------------------------------------

const ITEM_TYPES = ["pfna", "yesno", "text"];
const CHECKLIST_KINDS = ["pre_shift", "opening", "traffic_control", "barrier", "ppe", "equipment", "end_shift", "custom"];
const FAIL_CATEGORY = {
  traffic_control: "Barrier or traffic-control failure", barrier: "Barrier or traffic-control failure", opening: "Barrier or traffic-control failure",
  ppe: "PPE", equipment: "Equipment or machinery",
};

function checklistItems(input) {
  if (!Array.isArray(input) || !input.length) fail(400, "Add at least one question.");
  if (input.length > 60) fail(400, "Use 60 questions or fewer.");
  const seen = new Set();
  return input.map((item, index) => {
    const itemId = typeof item.id === "string" && /^[a-z0-9_]{1,24}$/.test(item.id) ? item.id : "q" + (index + 1);
    if (seen.has(itemId)) fail(400, "Question ids must be unique.");
    const out = {
      id: itemId,
      text: text(item.text, 200, { required: true, field: "Question " + (index + 1) }),
      type: oneOf(item.type, ITEM_TYPES, "Question type", "pfna"),
      required: item.required !== false,
    };
    if (item.showIf) {
      if (!seen.has(item.showIf.id)) fail(400, "A condition can only depend on an earlier question.");
      out.showIf = { id: item.showIf.id, equals: text(String(item.showIf.equals ?? ""), 40, { required: true, field: "Condition" }) };
    }
    if (item.photoRequired) out.photoRequired = true;
    seen.add(itemId);
    return out;
  });
}

function presentTemplate(row) {
  return {
    id: row.id, familyId: row.family_id, version: row.version, name: row.name, kind: row.kind,
    items: parse(row.items, []), requiredDaily: Boolean(row.required_daily), requiresApproval: Boolean(row.requires_approval),
    active: Boolean(row.active), createdAt: row.created_at,
  };
}

async function ensureTemplates(env, ctx) {
  const existing = await one(env, "SELECT COUNT(*) AS count FROM checklist_templates WHERE company_id = ?", ctx.companyId);
  if (existing.count) return;
  const stamp = now();
  await env.DB.batch(STARTER_CHECKLISTS.map((t) => {
    const templateId = uuid();
    return stmt(env,
      "INSERT INTO checklist_templates (id, company_id, family_id, version, name, kind, items, required_daily, requires_approval, created_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?)",
      templateId, ctx.companyId, templateId, t.name, t.kind, JSON.stringify(t.items), t.requiredDaily ? 1 : 0, t.requiresApproval ? 1 : 0, stamp);
  }));
}

async function listTemplates(url, env, ctx) {
  requireCompany(ctx);
  await ensureTemplates(env, ctx);
  const family = url.searchParams.get("familyId");
  const list = family
    ? await rows(env, "SELECT * FROM checklist_templates WHERE company_id = ? AND family_id = ? ORDER BY version DESC", ctx.companyId, id(family, "Template"))
    : await rows(env, "SELECT * FROM checklist_templates WHERE company_id = ? AND active = 1 ORDER BY required_daily DESC, name", ctx.companyId);
  return json({ templates: list.map(presentTemplate), kinds: CHECKLIST_KINDS, starterNote: STARTER_NOTE });
}

async function getTemplate(env, ctx, templateId) {
  requireCompany(ctx);
  return json({ template: presentTemplate(await companyRow(env.DB, ctx, "checklist_templates", templateId, "Checklist")) });
}

async function saveTemplate(request, env, ctx, familyId) {
  requireRole(ctx, SUPERVISORS);
  const input = await readJson(request);
  const fields = {
    name: text(input.name, 100, { required: true, field: "Checklist name" }),
    kind: oneOf(input.kind, CHECKLIST_KINDS, "Kind", "custom"),
    items: checklistItems(input.items),
    requiredDaily: Boolean(input.requiredDaily),
    requiresApproval: Boolean(input.requiresApproval),
  };
  const templateId = uuid();
  let version = 1;
  const statements = [];
  if (familyId) {
    const current = await one(env, "SELECT MAX(version) AS version FROM checklist_templates WHERE company_id = ? AND family_id = ?", ctx.companyId, id(familyId, "Checklist"));
    if (!current?.version) fail(404, "Checklist not found.");
    version = current.version + 1;
    statements.push(stmt(env, "UPDATE checklist_templates SET active = 0 WHERE company_id = ? AND family_id = ?", ctx.companyId, familyId));
  }
  statements.push(stmt(env,
    "INSERT INTO checklist_templates (id, company_id, family_id, version, name, kind, items, required_daily, requires_approval, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    templateId, ctx.companyId, familyId ?? templateId, version, fields.name, fields.kind, JSON.stringify(fields.items),
    fields.requiredDaily ? 1 : 0, fields.requiresApproval ? 1 : 0, ctx.userId, now()));
  await env.DB.batch(statements);
  await audit(env.DB, ctx, "checklist.saved", "checklist_template", templateId);
  return getTemplate(env, ctx, templateId).then((r) => new Response(r.body, { status: 201, headers: r.headers }));
}

async function archiveTemplate(env, ctx, familyId) {
  requireRole(ctx, SUPERVISORS);
  const result = await run(env, "UPDATE checklist_templates SET active = 0 WHERE company_id = ? AND family_id = ?", ctx.companyId, id(familyId, "Checklist"));
  if (!result.meta.changes) fail(404, "Checklist not found.");
  await audit(env.DB, ctx, "checklist.archived", "checklist_template", familyId);
  return json({ archived: true });
}

function visibleItems(items, answers) {
  const visible = new Set();
  for (const item of items) {
    if (!item.showIf || (visible.has(item.showIf.id) && answers[item.showIf.id]?.answer === item.showIf.equals)) visible.add(item.id);
  }
  return items.filter((i) => visible.has(i.id));
}

async function submitRun(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  // The phone makes the id, so a checklist finished offline is stored once.
  const runId = id(input.id, "Checklist id");
  const existing = await one(env, "SELECT company_id FROM checklist_runs WHERE id = ?", runId);
  if (existing) {
    if (existing.company_id !== ctx.companyId) fail(409, "Checklist id already used.");
    return getRun(env, ctx, runId);
  }
  const template = await companyRow(env.DB, ctx, "checklist_templates", input.templateId, "Checklist");
  const site = await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite");
  const items = parse(template.items, []);
  const raw = input.answers && typeof input.answers === "object" ? input.answers : {};
  const answers = {};
  for (const item of items) {
    const a = raw[item.id];
    if (!a || a.answer === undefined || a.answer === null || a.answer === "") continue;
    const answer = item.type === "pfna" ? oneOf(a.answer, ["pass", "fail", "na"], item.text, undefined)
      : item.type === "yesno" ? oneOf(a.answer, ["yes", "no"], item.text, undefined)
        : text(String(a.answer), 1000);
    answers[item.id] = { answer, note: text(a.note, 500) };
  }
  const visible = visibleItems(items, answers);
  const missing = visible.find((i) => i.required && !answers[i.id]);
  if (missing) fail(400, "Answer: " + missing.text);
  for (const key of Object.keys(answers)) if (!visible.some((i) => i.id === key)) delete answers[key];
  const failed = visible.filter((i) => i.type === "pfna" && answers[i.id]?.answer === "fail");
  const signatureName = text(input.signatureName, 80, { required: true, field: "Signature" });
  const completedAt = isoTime(input.completedAt, "Completed time") ?? now();
  const stamp = now();
  const approval = template.requires_approval ? "pending" : "not_required";
  const statements = [stmt(env,
    "INSERT INTO checklist_runs (id, company_id, template_id, jobsite_id, user_id, answers, result, failed_count, signature_name, started_at, completed_at, received_at, approval) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    runId, ctx.companyId, template.id, site.id, ctx.userId, JSON.stringify(answers), failed.length ? "fail" : "pass", failed.length,
    signatureName, isoTime(input.startedAt, "Start time"), completedAt, stamp, approval)];

  // Each failed item becomes a corrective action that has to be fixed and verified.
  for (const item of failed) {
    const hazardId = uuid();
    const note = "Failed inspection (" + template.name + "): " + item.text + (answers[item.id].note ? ". " + answers[item.id].note : "");
    statements.push(stmt(env,
      "INSERT INTO hazards (id, company_id, jobsite_id, reporter_user_id, category, severity, note, status, reported_at, created_at, updated_at, source, source_id) VALUES (?, ?, ?, ?, ?, 'high', ?, 'open', ?, ?, ?, 'checklist', ?)",
      hazardId, ctx.companyId, site.id, ctx.userId, FAIL_CATEGORY[template.kind] ?? "Unsafe work practice", note.slice(0, 2000), completedAt, stamp, stamp, runId));
    statements.push(stmt(env, "INSERT INTO hazard_events (id, hazard_id, company_id, user_id, type, note, created_at) VALUES (?, ?, ?, ?, 'reported', ?, ?)",
      uuid(), hazardId, ctx.companyId, ctx.userId, "From a failed checklist item", stamp));
  }
  await env.DB.batch(statements);
  await audit(env.DB, ctx, "checklist.completed", "checklist_run", runId);

  const supervisors = await supervisorsOf(env.DB, ctx.companyId);
  if (failed.length) {
    await notify(env, ctx.companyId, supervisors, {
      kind: "inspection.failed", title: "Failed inspection at " + site.name + ": " + template.name,
      body: failed.length + " item" + (failed.length > 1 ? "s" : "") + " failed: " + failed.map((f) => f.text).join("; ").slice(0, 300) + ". Corrective actions were opened.",
      link: "/checklists/runs/" + runId,
    }, ctx.userId);
  }
  if (approval === "pending") {
    await notify(env, ctx.companyId, supervisors, {
      kind: "checklist.approval", title: "Approve: " + template.name + " at " + site.name,
      body: signatureName + " finished it and it needs a supervisor's approval.", link: "/checklists/runs/" + runId,
    }, ctx.userId);
  }
  return getRun(env, ctx, runId, 201);
}

async function getRun(env, ctx, runId, status = 200) {
  requireCompany(ctx);
  const r = await one(env,
    "SELECT r.*, t.name AS template_name, t.items, t.version, t.kind, j.name AS jobsite_name, u.name AS user_name, a.name AS approver_name FROM checklist_runs r " +
    "JOIN checklist_templates t ON t.id = r.template_id JOIN jobsites j ON j.id = r.jobsite_id LEFT JOIN users u ON u.id = r.user_id " +
    "LEFT JOIN users a ON a.id = r.approved_by WHERE r.id = ? AND r.company_id = ?", id(runId), ctx.companyId);
  if (!r) fail(404, "Checklist not found.");
  if (!isSupervisor(ctx) && r.user_id !== ctx.userId) fail(403, "Your role cannot see this checklist.");
  const actions = await rows(env, "SELECT id, category, status, note FROM hazards WHERE company_id = ? AND source = 'checklist' AND source_id = ?", ctx.companyId, r.id);
  return json({
    run: {
      id: r.id, templateId: r.template_id, templateName: r.template_name, templateVersion: r.version, kind: r.kind,
      jobsiteId: r.jobsite_id, jobsiteName: r.jobsite_name, userName: r.user_name ?? "Former member", mine: r.user_id === ctx.userId,
      items: parse(r.items, []), answers: parse(r.answers, {}), result: r.result, failedCount: r.failed_count,
      signatureName: r.signature_name, startedAt: r.started_at, completedAt: r.completed_at, receivedAt: r.received_at,
      approval: r.approval, approverName: r.approver_name, approvedAt: r.approved_at, approvalNote: r.approval_note,
    },
    actions,
  }, status);
}

async function listRuns(url, env, ctx) {
  requireCompany(ctx);
  const where = ["r.company_id = ?"];
  const values = [ctx.companyId];
  if (!isSupervisor(ctx)) { where.push("r.user_id = ?"); values.push(ctx.userId); }
  const jobsiteId = url.searchParams.get("jobsiteId");
  if (jobsiteId) { where.push("r.jobsite_id = ?"); values.push(id(jobsiteId, "Jobsite")); }
  if (url.searchParams.get("pending") === "1") where.push("r.approval = 'pending'");
  if (url.searchParams.get("failed") === "1") where.push("r.result = 'fail'");
  const list = await rows(env,
    "SELECT r.id, r.result, r.failed_count AS failedCount, r.completed_at AS completedAt, r.approval, r.signature_name AS signatureName, " +
    "t.name AS templateName, j.name AS jobsiteName, u.name AS userName FROM checklist_runs r JOIN checklist_templates t ON t.id = r.template_id " +
    "JOIN jobsites j ON j.id = r.jobsite_id LEFT JOIN users u ON u.id = r.user_id WHERE " + where.join(" AND ") + " ORDER BY r.completed_at DESC LIMIT 200", ...values);
  return json({ runs: list });
}

async function approveRun(request, env, ctx, runId) {
  requireRole(ctx, SUPERVISORS, "checklists.approve");
  const r = await companyRow(env.DB, ctx, "checklist_runs", runId, "Checklist");
  if (r.approval !== "pending") fail(409, "This checklist is not waiting for approval.");
  if (r.user_id === ctx.userId && ctx.role !== "admin") fail(403, "Someone other than the person who completed it must approve it.");
  const input = await readJson(request);
  const decision = oneOf(input.decision, ["approved", "rejected"], "Decision");
  const note = text(input.note, 500);
  if (decision === "rejected" && !note) fail(400, "Say why it is rejected.");
  await run(env, "UPDATE checklist_runs SET approval = ?, approved_by = ?, approved_at = ?, approval_note = ? WHERE id = ?", decision, ctx.userId, now(), note, r.id);
  await notify(env, ctx.companyId, [r.user_id], {
    kind: "checklist.decision", title: "Your checklist was " + decision, body: note || "Open JORDAN for details.", link: "/checklists/runs/" + r.id,
  }, ctx.userId);
  await audit(env.DB, ctx, "checklist." + decision, "checklist_run", r.id);
  return getRun(env, ctx, r.id);
}

// ---- Jobsite readiness ---------------------------------------------------------
// Readiness means the required checks were done and recorded. It is never
// presented as the site being safe.

async function readinessWindow(env, companyId, jobsiteId, at = Date.now()) {
  const stamp = new Date(at).toISOString();
  const shift = await one(env,
    "SELECT id, starts_at, ends_at FROM shifts WHERE company_id = ? AND jobsite_id = ? AND status = 'scheduled' AND starts_at <= ? AND ends_at >= ? ORDER BY starts_at LIMIT 1",
    companyId, jobsiteId, new Date(at + 2 * HOUR).toISOString(), stamp);
  const since = shift ? new Date(Date.parse(shift.starts_at) - 3 * HOUR).toISOString() : new Date(at - 16 * HOUR).toISOString();
  return { since, shift };
}

async function readinessState(env, ctx, site) {
  await ensureTemplates(env, ctx);
  const { since, shift } = await readinessWindow(env, ctx.companyId, site.id);
  const required = await rows(env, "SELECT * FROM checklist_templates WHERE company_id = ? AND active = 1 AND required_daily = 1 ORDER BY name", ctx.companyId);
  const recent = await rows(env,
    "SELECT r.id, r.result, r.approval, r.completed_at, t.family_id, u.name AS user_name FROM checklist_runs r JOIN checklist_templates t ON t.id = r.template_id " +
    "LEFT JOIN users u ON u.id = r.user_id WHERE r.company_id = ? AND r.jobsite_id = ? AND r.completed_at >= ? ORDER BY r.completed_at DESC", ctx.companyId, site.id, since);
  const checks = required.map((t) => {
    const latest = recent.find((r) => r.family_id === t.family_id);
    const status = !latest ? "missing" : latest.result === "fail" ? "failed" : latest.approval === "pending" ? "pending_approval" : latest.approval === "rejected" ? "rejected" : "done";
    return { templateId: t.id, name: t.name, status, runId: latest?.id ?? null, completedAt: latest?.completed_at ?? null, by: latest?.user_name ?? null };
  });
  const [stop, emergency, critical, approvalRow] = await Promise.all([
    one(env, "SELECT id, reason, raised_at AS raisedAt FROM stop_work WHERE company_id = ? AND jobsite_id = ? AND lifted_at IS NULL", ctx.companyId, site.id),
    one(env, "SELECT id FROM emergencies WHERE company_id = ? AND jobsite_id = ? AND closed_at IS NULL", ctx.companyId, site.id),
    one(env, "SELECT COUNT(*) AS count FROM hazards WHERE company_id = ? AND jobsite_id = ? AND severity = 'critical' AND status IN ('open', 'acknowledged', 'in_progress')", ctx.companyId, site.id),
    one(env, "SELECT r.approved_at AS approvedAt, r.note, r.overrides, u.name AS approvedBy FROM readiness r LEFT JOIN users u ON u.id = r.approved_by WHERE r.company_id = ? AND r.jobsite_id = ? AND r.approved_at >= ? ORDER BY r.approved_at DESC LIMIT 1",
      ctx.companyId, site.id, since),
  ]);
  const blockers = [
    ...checks.filter((c) => c.status !== "done").map((c) => c.name + ": " + c.status.replace("_", " ")),
    ...(stop ? ["Stop-work is in effect"] : []),
    ...(emergency ? ["An emergency is open"] : []),
    ...(critical.count ? [critical.count + " critical hazard" + (critical.count > 1 ? "s" : "") + " open"] : []),
  ];
  return {
    jobsiteId: site.id, since, shift: shift ? { id: shift.id, startsAt: shift.starts_at, endsAt: shift.ends_at } : null,
    checks, stopWork: stop ?? null, emergencyId: emergency?.id ?? null, criticalHazards: critical.count,
    checksComplete: checks.every((c) => c.status === "done"), blockers,
    approval: approvalRow ? { ...approvalRow, overrides: parse(approvalRow.overrides, []) } : null,
    reminder: "Readiness records that checks were done. It does not mean the work zone is safe.",
  };
}

async function getReadiness(env, ctx, jobsiteId) {
  requireCompany(ctx);
  return json(await readinessState(env, ctx, await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite")));
}

async function approveReadiness(request, env, ctx, jobsiteId) {
  requireRole(ctx, SUPERVISORS, "checklists.approve");
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const state = await readinessState(env, ctx, site);
  const input = await readJson(request);
  const note = text(input.note, 1000);
  if (state.stopWork) fail(409, "Lift the stop-work first.");
  if (state.emergencyId) fail(409, "Close the emergency first.");
  if (state.blockers.length && !note) fail(409, "Not ready: " + state.blockers.join("; ") + ". To approve anyway, write why.");
  await run(env, "INSERT INTO readiness (id, company_id, jobsite_id, approved_by, approved_at, note, overrides) VALUES (?, ?, ?, ?, ?, ?, ?)",
    uuid(), ctx.companyId, site.id, ctx.userId, now(), note, JSON.stringify(state.blockers));
  await audit(env.DB, ctx, "readiness.approved", "jobsite", site.id);
  return getReadiness(env, ctx, site.id);
}

// ---- Toolbox talks, briefings and training -------------------------------------

// Starter talks in English and Spanish. Each is added once; a company that
// deletes or archives one does not get it back.
async function ensureTalks(env, ctx) {
  const have = new Set((await rows(env, "SELECT topic FROM talks WHERE company_id = ? AND topic IS NOT NULL", ctx.companyId)).map((r) => r.topic));
  const anyTalks = (await one(env, "SELECT COUNT(*) AS count FROM talks WHERE company_id = ?", ctx.companyId)).count > 0;
  const missing = [
    ...(anyTalks ? [] : STARTER_TALKS.map((t) => ({ ...t, language: "en", note: STARTER_NOTE }))),
    ...STARTER_TALKS_ES.filter((t) => !have.has(t.topic)).map((t) => ({ ...t, language: "es", note: STARTER_NOTE_ES })),
  ];
  if (!missing.length) return;
  const stamp = now();
  await env.DB.batch(missing.map((t) => stmt(env,
    "INSERT INTO talks (id, company_id, title, body, language, topic, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    uuid(), ctx.companyId, t.title, t.body + "\n\n" + t.note, t.language, t.topic, stamp, stamp)));
}

async function listTalks(env, ctx) {
  requireCompany(ctx);
  await ensureTalks(env, ctx);
  const list = await rows(env, "SELECT id, title, body, language, topic, updated_at AS updatedAt, (quiz IS NOT NULL) AS hasQuiz FROM talks WHERE company_id = ? AND archived_at IS NULL ORDER BY title", ctx.companyId);
  return json({ talks: list });
}

async function saveTalk(request, env, ctx, talkId) {
  requireRole(ctx, SUPERVISORS, "briefings.run");
  const input = await readJson(request);
  const fields = [
    text(input.title, 120, { required: true, field: "Title" }),
    text(input.body, 8000, { required: true, field: "Talk" }),
    oneOf(input.language, ["en", "es"], "Language", "en"),
  ];
  const stamp = now();
  if (talkId) {
    await companyRow(env.DB, ctx, "talks", talkId, "Talk");
    if (input.archive === true) await run(env, "UPDATE talks SET archived_at = ? WHERE id = ?", stamp, talkId);
    else await run(env, "UPDATE talks SET title = ?, body = ?, language = ?, updated_at = ? WHERE id = ?", ...fields, stamp, talkId);
  } else {
    talkId = uuid();
    await run(env, "INSERT INTO talks (id, company_id, title, body, language, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      talkId, ctx.companyId, ...fields, ctx.userId, stamp, stamp);
  }
  await audit(env.DB, ctx, "talk.saved", "talk", talkId);
  return json({ id: talkId }, 201);
}

async function createBriefing(request, env, ctx) {
  requireRole(ctx, SUPERVISORS, "briefings.run");
  const input = await readJson(request);
  const site = await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite");
  const crewId = input.crewId ? (await companyRow(env.DB, ctx, "crews", input.crewId, "Crew")).id : null;
  const talk = input.talkId ? await companyRow(env.DB, ctx, "talks", input.talkId, "Talk") : null;
  const title = text(input.title, 120) ?? talk?.title ?? fail(400, "Give the briefing a title.");
  const body = text(input.body, 8000) ?? talk?.body ?? fail(400, "Write what the briefing covers.");
  // Site-specific: the open hazards at this jobsite are attached as they stand now.
  const hazards = input.includeSiteHazards === false ? [] : await rows(env,
    "SELECT category, severity, substr(note, 1, 160) AS note FROM hazards WHERE company_id = ? AND jobsite_id = ? AND status IN ('open', 'acknowledged', 'in_progress') ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END LIMIT 10",
    ctx.companyId, site.id);
  const audience = [...await audienceFor(env.DB, ctx, { crew_id: crewId, jobsite_id: site.id })].filter((u) => u !== ctx.userId);
  const briefingId = uuid();
  await run(env, "INSERT INTO briefings (id, company_id, jobsite_id, crew_id, talk_id, title, body, site_hazards, audience, given_by, given_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    briefingId, ctx.companyId, site.id, crewId, talk?.id ?? null, title, body, JSON.stringify(hazards), JSON.stringify(audience), ctx.userId, now());
  await notify(env, ctx.companyId, audience, {
    kind: "briefing.sign", title: "Sign today's briefing: " + title.slice(0, 80), body: "Read it and sign that you attended.", link: "/briefings/" + briefingId,
  }, ctx.userId);
  await audit(env.DB, ctx, "briefing.given", "briefing", briefingId);
  return getBriefing(env, ctx, briefingId, 201);
}

async function getBriefing(env, ctx, briefingId, status = 200) {
  requireCompany(ctx);
  const b = await one(env, "SELECT b.*, j.name AS jobsite_name, u.name AS given_by_name, c.name AS crew_name FROM briefings b JOIN jobsites j ON j.id = b.jobsite_id " +
    "LEFT JOIN users u ON u.id = b.given_by LEFT JOIN crews c ON c.id = b.crew_id WHERE b.id = ? AND b.company_id = ?", id(briefingId), ctx.companyId);
  if (!b) fail(404, "Briefing not found.");
  const audience = parse(b.audience, []);
  const signoffs = await rows(env, "SELECT user_id AS userId, signature_name AS signatureName, signed_at AS signedAt FROM briefing_signoffs WHERE briefing_id = ?", b.id);
  const nameMap = await names(env, [...audience, ...signoffs.map((s) => s.userId)]);
  const out = {
    id: b.id, jobsiteId: b.jobsite_id, jobsiteName: b.jobsite_name, crewName: b.crew_name, title: b.title, body: b.body,
    siteHazards: parse(b.site_hazards, []), givenBy: b.given_by_name ?? "Former member", givenAt: b.given_at,
    mySignoff: signoffs.find((s) => s.userId === ctx.userId) ?? null, expected: audience.includes(ctx.userId),
    counts: { expected: audience.length, signed: signoffs.filter((s) => audience.includes(s.userId)).length },
  };
  if (isSupervisor(ctx)) {
    out.attendance = [...new Set([...audience, ...signoffs.map((s) => s.userId)])].map((userId) => {
      const s = signoffs.find((x) => x.userId === userId);
      return { userId, name: nameMap.get(userId) ?? "Former member", signedAt: s?.signedAt ?? null, signatureName: s?.signatureName ?? null };
    }).sort((a, c) => (a.signedAt ? 1 : 0) - (c.signedAt ? 1 : 0) || a.name.localeCompare(c.name));
  }
  return json({ briefing: out }, status);
}

async function listBriefings(url, env, ctx) {
  requireCompany(ctx);
  const where = ["b.company_id = ?"];
  const values = [ctx.companyId];
  const jobsiteId = url.searchParams.get("jobsiteId");
  if (jobsiteId) { where.push("b.jobsite_id = ?"); values.push(id(jobsiteId, "Jobsite")); }
  if (!isSupervisor(ctx)) { where.push("(b.audience LIKE ? OR EXISTS (SELECT 1 FROM briefing_signoffs s WHERE s.briefing_id = b.id AND s.user_id = ?))"); values.push('%"' + ctx.userId + '"%', ctx.userId); }
  const list = await rows(env,
    "SELECT b.id, b.title, b.given_at AS givenAt, b.audience, j.name AS jobsiteName, u.name AS givenBy, " +
    "(SELECT COUNT(*) FROM briefing_signoffs s WHERE s.briefing_id = b.id) AS signed, " +
    "(SELECT signed_at FROM briefing_signoffs s WHERE s.briefing_id = b.id AND s.user_id = ?) AS mySignedAt " +
    "FROM briefings b JOIN jobsites j ON j.id = b.jobsite_id LEFT JOIN users u ON u.id = b.given_by WHERE " + where.join(" AND ") + " ORDER BY b.given_at DESC LIMIT 100",
    ctx.userId, ...values);
  return json({ briefings: list.map(({ audience, ...b }) => ({ ...b, expected: parse(audience, []).length, needsMySignature: parse(audience, []).includes(ctx.userId) && !b.mySignedAt })) });
}

async function signBriefing(request, env, ctx, briefingId) {
  requireCompany(ctx);
  const b = await companyRow(env.DB, ctx, "briefings", briefingId, "Briefing");
  const input = await readJson(request);
  const signature = text(input.signatureName, 80, { required: true, field: "Signature" });
  await run(env, "INSERT OR IGNORE INTO briefing_signoffs (briefing_id, user_id, signature_name, signed_at) VALUES (?, ?, ?, ?)",
    b.id, ctx.userId, signature, isoTime(input.signedAt, "Signed time") ?? now());
  return getBriefing(env, ctx, b.id);
}

async function assignTraining(request, env, ctx) {
  requireRole(ctx, SUPERVISORS, "training.manage");
  const input = await readJson(request);
  const talk = await companyRow(env.DB, ctx, "talks", input.talkId, "Talk");
  const dueAt = isoTime(input.dueAt, "Due date");
  let userIds = [];
  if (input.role) {
    const role = oneOf(input.role, ROLES, "Role");
    userIds = (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role = ?", ctx.companyId, role)).map((r) => r.user_id);
    if (input.rule === true) await run(env, "INSERT OR IGNORE INTO training_rules (company_id, role, talk_id) VALUES (?, ?, ?)", ctx.companyId, role, talk.id);
  } else if (Array.isArray(input.userIds)) {
    for (const u of input.userIds.slice(0, 500)) userIds.push((await member(env, ctx, u)).id);
  } else fail(400, "Pick people or a role.");
  const stamp = now();
  if (userIds.length) {
    await env.DB.batch(userIds.map((u) => stmt(env,
      "INSERT INTO training_assignments (id, company_id, user_id, talk_id, due_at, assigned_by, assigned_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, talk_id) DO UPDATE SET due_at = excluded.due_at",
      uuid(), ctx.companyId, u, talk.id, dueAt, ctx.userId, stamp)));
  }
  await notify(env, ctx.companyId, userIds, { kind: "training.assigned", title: "Training assigned: " + talk.title, body: "Read it in JORDAN and sign when done.", link: "/training" }, ctx.userId);
  await audit(env.DB, ctx, "training.assigned", "talk", talk.id);
  return json({ assigned: userIds.length }, 201);
}

async function applyTrainingRules(env, ctx) {
  // Role-based requirements: anyone in a role gets that role's training.
  const missing = await rows(env,
    "SELECT r.talk_id FROM training_rules r WHERE r.company_id = ? AND r.role = ? AND NOT EXISTS " +
    "(SELECT 1 FROM training_assignments a WHERE a.user_id = ? AND a.talk_id = r.talk_id)", ctx.companyId, ctx.role, ctx.userId);
  if (!missing.length) return;
  const stamp = now();
  await env.DB.batch(missing.map((r) => stmt(env,
    "INSERT OR IGNORE INTO training_assignments (id, company_id, user_id, talk_id, assigned_at) VALUES (?, ?, ?, ?, ?)", uuid(), ctx.companyId, ctx.userId, r.talk_id, stamp)));
}

async function myTraining(env, ctx) {
  requireCompany(ctx);
  await applyTrainingRules(env, ctx);
  const list = await rows(env,
    "SELECT a.id, a.talk_id AS talkId, t.title, t.body, a.due_at AS dueAt, a.completed_at AS completedAt, a.signature_name AS signatureName, (t.quiz IS NOT NULL) AS hasQuiz FROM training_assignments a " +
    "JOIN talks t ON t.id = a.talk_id WHERE a.company_id = ? AND a.user_id = ? ORDER BY a.completed_at IS NOT NULL, a.due_at", ctx.companyId, ctx.userId);
  const certs = await rows(env, "SELECT id, name, issuer, number, issued_on AS issuedOn, expires_on AS expiresOn, verified_at AS verifiedAt FROM certifications WHERE company_id = ? AND user_id = ? ORDER BY expires_on IS NULL, expires_on",
    ctx.companyId, ctx.userId);
  return json({ assignments: list, certifications: certs });
}

async function completeTraining(request, env, ctx, assignmentId) {
  requireCompany(ctx);
  const a = await companyRow(env.DB, ctx, "training_assignments", assignmentId, "Training");
  if (a.user_id !== ctx.userId) fail(403, "This training is assigned to someone else.");
  const input = await readJson(request);
  // When the talk has a knowledge check, completion needs a passing attempt.
  const talk = await one(env, "SELECT quiz FROM talks WHERE id = ?", a.talk_id);
  if (parse(talk?.quiz, []).length) {
    const passed = await one(env, "SELECT 1 FROM quiz_attempts WHERE company_id = ? AND user_id = ? AND talk_id = ? AND passed = 1", ctx.companyId, ctx.userId, a.talk_id);
    if (!passed) fail(409, "Pass the short knowledge check first.");
  }
  await run(env, "UPDATE training_assignments SET completed_at = COALESCE(completed_at, ?), signature_name = COALESCE(signature_name, ?) WHERE id = ?",
    now(), text(input.signatureName, 80, { required: true, field: "Signature" }), a.id);
  return myTraining(env, ctx);
}

async function trainingOverview(env, ctx) {
  requireRole(ctx, SUPERVISORS, "training.manage");
  const assignments = await rows(env,
    "SELECT a.id, u.name, a.user_id AS userId, t.title, a.due_at AS dueAt, a.completed_at AS completedAt FROM training_assignments a " +
    "JOIN users u ON u.id = a.user_id JOIN talks t ON t.id = a.talk_id WHERE a.company_id = ? ORDER BY a.completed_at IS NOT NULL, a.due_at, u.name LIMIT 2000", ctx.companyId);
  const certs = await rows(env,
    "SELECT c.id, c.user_id AS userId, u.name AS holder, c.name, c.issuer, c.number, c.issued_on AS issuedOn, c.expires_on AS expiresOn, c.verified_at AS verifiedAt " +
    "FROM certifications c JOIN users u ON u.id = c.user_id WHERE c.company_id = ? ORDER BY c.expires_on IS NULL, c.expires_on", ctx.companyId);
  const rules = await rows(env, "SELECT r.role, r.talk_id AS talkId, t.title FROM training_rules r JOIN talks t ON t.id = r.talk_id WHERE r.company_id = ?", ctx.companyId);
  const today = new Date().toISOString().slice(0, 10);
  return json({
    assignments, certifications: certs, rules,
    counts: {
      assigned: assignments.length, completed: assignments.filter((a) => a.completedAt).length,
      overdue: assignments.filter((a) => !a.completedAt && a.dueAt && a.dueAt < now()).length,
      certsExpired: certs.filter((c) => c.expiresOn && c.expiresOn < today).length,
      certsExpiringSoon: certs.filter((c) => c.expiresOn && c.expiresOn >= today && c.expiresOn <= new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)).length,
    },
  });
}

async function saveCertification(request, env, ctx, certId) {
  requireCompany(ctx);
  const input = await readJson(request);
  if (certId) {
    const cert = await companyRow(env.DB, ctx, "certifications", certId, "Certification");
    if (input.verify === true) {
      requireRole(ctx, SUPERVISORS);
      await run(env, "UPDATE certifications SET verified_by = ?, verified_at = ? WHERE id = ?", ctx.userId, now(), cert.id);
      await audit(env.DB, ctx, "cert.verified", "certification", cert.id);
      return json({ id: cert.id });
    }
    if (input.remove === true) {
      if (cert.user_id !== ctx.userId) requireRole(ctx, SUPERVISORS);
      await run(env, "DELETE FROM certifications WHERE id = ?", cert.id);
      return json({ deleted: true });
    }
    fail(400, "Unknown change.");
  }
  const userId = input.userId && input.userId !== ctx.userId ? (requireRole(ctx, SUPERVISORS), (await member(env, ctx, input.userId)).id) : ctx.userId;
  const newId = uuid();
  await run(env, "INSERT INTO certifications (id, company_id, user_id, name, issuer, number, issued_on, expires_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    newId, ctx.companyId, userId, text(input.name, 120, { required: true, field: "Certification" }), text(input.issuer, 120), text(input.number, 60),
    input.issuedOn ? day(input.issuedOn, "Issued") : null, input.expiresOn ? day(input.expiresOn, "Expires") : null, now());
  await audit(env.DB, ctx, "cert.added", "certification", newId);
  return json({ id: newId }, 201);
}

// ---- Incidents and investigations -------------------------------------------------

const INCIDENT_TYPES = {
  injury: "Worker injury", vehicle_intrusion: "Vehicle intrusion", property_damage: "Property or equipment damage",
  near_miss: "Serious near miss", crash: "Crash in or near the work zone", environmental: "Environmental release", other: "Other",
};
const FACTORS = [
  "Driver behavior", "Speed", "Traffic-control setup", "Barrier or device failure", "Visibility or lighting", "Weather",
  "Equipment", "Communication", "Training", "Fatigue", "Procedure not followed", "Procedure missing", "Staffing", "Other",
];
const INCIDENT_FLOW = { investigating: ["reported"], review: ["investigating"], closed: ["review"], reopen: ["closed", "review"] };

// Injury reports are restricted: only admins, the investigator and the
// reporter can open them. Injury details are visible to admins and the
// investigator only.
export function canSeeIncident(row, ctx) {
  if (ctx.role === "admin" || row.investigator_user_id === ctx.userId || row.reported_by === ctx.userId) return true;
  return !row.restricted && ctx.role === "foreman";
}

async function incidentEvent(env, ctx, incidentId, type, note) {
  return stmt(env, "INSERT INTO incident_events (id, incident_id, company_id, user_id, type, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    uuid(), incidentId, ctx.companyId, ctx.userId, type, note ?? null, now());
}

async function createIncident(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  const site = await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite");
  const type = oneOf(input.type, Object.keys(INCIDENT_TYPES), "Incident type");
  const emergencyId = input.emergencyId ? (await companyRow(env.DB, ctx, "emergencies", input.emergencyId, "Emergency")).id : null;
  const hazardId = input.hazardId ? (await companyRow(env.DB, ctx, "hazards", input.hazardId, "Report")).id : null;
  const incidentId = uuid();
  const stamp = now();
  const occurredAt = isoTime(input.occurredAt, "When it happened") ?? stamp;
  // Five years from the end of the year it happened, matching OSHA's injury-log retention.
  const retain = (new Date(occurredAt).getUTCFullYear() + 6) + "-01-01";
  await env.DB.batch([
    stmt(env,
      "INSERT INTO incidents (id, company_id, jobsite_id, type, severity, occurred_at, summary, description, restricted, reported_by, emergency_id, hazard_id, retain_until, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      incidentId, ctx.companyId, site.id, type, oneOf(input.severity, SEVERITIES, "Severity", "medium"), occurredAt,
      text(input.summary, 200, { required: true, field: "Summary" }), text(input.description, 5000),
      type === "injury" || input.restricted === true ? 1 : 0, ctx.userId, emergencyId, hazardId, retain, stamp, stamp),
    await incidentEvent(env, ctx, incidentId, "reported"),
    ...(emergencyId ? [stmt(env, "UPDATE emergencies SET incident_id = ? WHERE id = ?", incidentId, emergencyId)] : []),
  ]);
  const admins = (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role = 'admin'", ctx.companyId)).map((r) => r.user_id);
  await notify(env, ctx.companyId, type === "injury" ? admins : await supervisorsOf(env.DB, ctx.companyId), {
    kind: "incident.reported", title: INCIDENT_TYPES[type] + " reported at " + site.name, body: "Open JORDAN to start the investigation.", link: "/incidents/" + incidentId,
  }, ctx.userId);
  await audit(env.DB, ctx, "incident.reported", "incident", incidentId);
  // Restricted records (always injuries) never leave JORDAN through webhooks.
  if (!(type === "injury" || input.restricted === true)) await enqueueEvent(env, ctx.companyId, "incident.reported", { id: incidentId, jobsiteId: site.id, type });
  return getIncident(env, ctx, incidentId, 201);
}

async function getIncident(env, ctx, incidentId, status = 200) {
  requireCompany(ctx);
  const row = await one(env,
    "SELECT i.*, j.name AS jobsite_name, r.name AS reporter_name, v.name AS investigator_name, a.name AS approver_name FROM incidents i " +
    "JOIN jobsites j ON j.id = i.jobsite_id LEFT JOIN users r ON r.id = i.reported_by LEFT JOIN users v ON v.id = i.investigator_user_id " +
    "LEFT JOIN users a ON a.id = i.approved_by WHERE i.id = ? AND i.company_id = ?", id(incidentId), ctx.companyId);
  if (!row || !canSeeIncident(row, ctx)) fail(404, "Incident not found.");
  const medical = ctx.role === "admin" || row.investigator_user_id === ctx.userId;
  const people = await rows(env, "SELECT id, role, user_id AS userId, name, statement, injury, created_at AS createdAt FROM incident_people WHERE incident_id = ? ORDER BY created_at", row.id);
  const events = await rows(env, "SELECT e.type, e.note, e.created_at AS createdAt, u.name AS userName FROM incident_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.incident_id = ? ORDER BY e.created_at", row.id);
  const actions = await rows(env,
    "SELECT h.id, h.category, h.status, h.note, h.due_at AS dueAt, u.name AS assignedName FROM hazards h LEFT JOIN users u ON u.id = h.assigned_user_id WHERE h.company_id = ? AND h.source = 'incident' AND h.source_id = ?",
    ctx.companyId, row.id);
  return json({
    incident: {
      id: row.id, jobsiteId: row.jobsite_id, jobsiteName: row.jobsite_name, type: row.type, typeLabel: INCIDENT_TYPES[row.type],
      severity: row.severity, occurredAt: row.occurred_at, summary: row.summary, description: row.description,
      restricted: Boolean(row.restricted), status: row.status, reporterName: row.reporter_name ?? "Former member",
      investigatorUserId: row.investigator_user_id, investigatorName: row.investigator_name,
      rootCause: row.root_cause, whyChain: parse(row.why_chain, []), contributingFactors: parse(row.contributing_factors, []),
      lessons: row.lessons, recordable: row.recordable, approvedBy: row.approver_name, approvedAt: row.approved_at,
      emergencyId: row.emergency_id, hazardId: row.hazard_id, retainUntil: row.retain_until, legalHold: Boolean(row.legal_hold),
      createdAt: row.created_at, updatedAt: row.updated_at,
      canInvestigate: ctx.role === "admin" || row.investigator_user_id === ctx.userId,
      canApprove: ctx.role === "admin" && row.status === "review",
    },
    people: people.map((p) => ({ ...p, injury: medical ? p.injury : p.injury ? "Restricted" : null })),
    events, actions, factors: FACTORS, types: INCIDENT_TYPES,
  }, status);
}

async function listIncidents(url, env, ctx) {
  requireCompany(ctx);
  const list = await rows(env,
    "SELECT i.*, j.name AS jobsite_name FROM incidents i JOIN jobsites j ON j.id = i.jobsite_id WHERE i.company_id = ? ORDER BY i.occurred_at DESC LIMIT 500", ctx.companyId);
  const status = url.searchParams.get("status");
  return json({
    incidents: list.filter((r) => canSeeIncident(r, ctx)).filter((r) => !status || (status === "open" ? r.status !== "closed" : r.status === status)).map((r) => ({
      id: r.id, type: r.type, typeLabel: INCIDENT_TYPES[r.type], severity: r.severity, summary: r.summary, status: r.status,
      occurredAt: r.occurred_at, jobsiteName: r.jobsite_name, restricted: Boolean(r.restricted), mine: r.reported_by === ctx.userId,
    })),
    types: INCIDENT_TYPES,
  });
}

async function updateIncident(request, env, ctx, incidentId) {
  requireCompany(ctx);
  const row = await companyRow(env.DB, ctx, "incidents", incidentId, "Incident");
  if (!canSeeIncident(row, ctx)) fail(404, "Incident not found.");
  const input = await readJson(request);
  const action = input.action;
  const investigator = ctx.role === "admin" || row.investigator_user_id === ctx.userId;
  const statements = [];
  const stamp = now();
  let notifyIds = [];
  let notice = null;

  if (action === "assign") {
    requireRole(ctx, SUPERVISORS);
    const person = await member(env, ctx, input.userId, "Investigator");
    if (person.role === "worker") fail(400, "Pick a foreman or admin to investigate.");
    statements.push(stmt(env, "UPDATE incidents SET investigator_user_id = ?, status = CASE status WHEN 'reported' THEN 'investigating' ELSE status END, updated_at = ? WHERE id = ?", person.id, stamp, row.id));
    statements.push(await incidentEvent(env, ctx, row.id, "assigned", person.name));
    notifyIds = [person.id];
    notice = { kind: "incident.assigned", title: "You are investigating: " + row.summary.slice(0, 80), body: "Open JORDAN to record the investigation." };
  } else if (action === "analysis") {
    if (!investigator) fail(403, "Only the investigator or an admin can do that.");
    if (row.status === "closed") fail(409, "Reopen the incident to change it.");
    const factors = Array.isArray(input.contributingFactors) ? input.contributingFactors.filter((f) => FACTORS.includes(f)) : [];
    const whys = Array.isArray(input.whyChain) ? input.whyChain.slice(0, 5).map((w, i) => text(String(w ?? ""), 300, { field: "Why " + (i + 1) })).filter(Boolean) : [];
    statements.push(stmt(env, "UPDATE incidents SET description = ?, root_cause = ?, why_chain = ?, contributing_factors = ?, lessons = ?, recordable = ?, updated_at = ? WHERE id = ?",
      text(input.description, 5000) ?? row.description, text(input.rootCause, 2000), JSON.stringify(whys), JSON.stringify(factors), text(input.lessons, 3000),
      input.recordable ? oneOf(input.recordable, ["yes", "no", "unsure"], "Recordable") : row.recordable, stamp, row.id));
    statements.push(await incidentEvent(env, ctx, row.id, "analysis_updated"));
  } else if (action === "person") {
    if (!investigator && !isSupervisor(ctx)) fail(403, "Your role cannot do that.");
    const role = oneOf(input.role, ["involved", "injured", "witness"], "Role");
    const userId = input.userId ? (await member(env, ctx, input.userId)).id : null;
    const name = userId ? (await names(env, [userId])).get(userId) : text(input.name, 80, { required: true, field: "Name" });
    statements.push(stmt(env, "INSERT INTO incident_people (id, incident_id, company_id, role, user_id, name, statement, injury, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      uuid(), row.id, ctx.companyId, role, userId, name, text(input.statement, 5000), investigator ? text(input.injury, 1000) : null, ctx.userId, stamp));
    statements.push(await incidentEvent(env, ctx, row.id, role === "witness" ? "witness_statement" : "person_added", name));
  } else if (action === "action") {
    if (!investigator) fail(403, "Only the investigator or an admin can do that.");
    const hazardId = uuid();
    const assignee = input.assigneeId ? (await member(env, ctx, input.assigneeId, "Owner")).id : null;
    statements.push(stmt(env,
      "INSERT INTO hazards (id, company_id, jobsite_id, reporter_user_id, category, severity, note, status, assigned_user_id, due_at, reported_at, created_at, updated_at, source, source_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, 'incident', ?)",
      hazardId, ctx.companyId, row.jobsite_id, ctx.userId, oneOf(input.category, HAZARD_CATEGORIES, "Category", "Unsafe work practice"),
      oneOf(input.severity, SEVERITIES, "Severity", "high"), "Corrective action from incident: " + text(input.note, 1500, { required: true, field: "Action" }),
      assignee, isoTime(input.dueAt, "Deadline"), stamp, stamp, stamp, row.id));
    statements.push(stmt(env, "INSERT INTO hazard_events (id, hazard_id, company_id, user_id, type, note, created_at) VALUES (?, ?, ?, ?, 'reported', 'From an incident investigation', ?)", uuid(), hazardId, ctx.companyId, ctx.userId, stamp));
    statements.push(await incidentEvent(env, ctx, row.id, "action_created", input.note));
    if (assignee) {
      notifyIds = [assignee];
      notice = { kind: "action.assigned", title: "Corrective action assigned to you", body: String(input.note).slice(0, 200), link: "/hazards/" + hazardId };
    }
  } else if (action === "submit") {
    if (!investigator) fail(403, "Only the investigator or an admin can do that.");
    if (row.status !== "investigating") fail(409, "Start the investigation first.");
    if (!row.root_cause) fail(400, "Record the root cause before sending it for review.");
    statements.push(stmt(env, "UPDATE incidents SET status = 'review', updated_at = ? WHERE id = ?", stamp, row.id));
    statements.push(await incidentEvent(env, ctx, row.id, "submitted"));
    notifyIds = (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role = 'admin'", ctx.companyId)).map((r) => r.user_id);
    notice = { kind: "incident.review", title: "Review investigation: " + row.summary.slice(0, 80), body: "An investigation is ready for management review." };
  } else if (action === "approve") {
    requireRole(ctx, ["admin"]);
    if (row.status !== "review") fail(409, "This incident is not waiting for review.");
    statements.push(stmt(env, "UPDATE incidents SET status = 'closed', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?", ctx.userId, stamp, stamp, row.id));
    statements.push(await incidentEvent(env, ctx, row.id, "approved", text(input.note, 1000)));
  } else if (action === "reopen") {
    requireRole(ctx, ["admin"]);
    if (!INCIDENT_FLOW.reopen.includes(row.status)) fail(409, "This incident is not closed or in review.");
    const note = text(input.note, 1000, { required: true, field: "Reason" });
    statements.push(stmt(env, "UPDATE incidents SET status = 'investigating', approved_by = NULL, approved_at = NULL, updated_at = ? WHERE id = ?", stamp, row.id));
    statements.push(await incidentEvent(env, ctx, row.id, "reopened", note));
  } else if (action === "legal_hold") {
    requireRole(ctx, ["admin"]);
    statements.push(stmt(env, "UPDATE incidents SET legal_hold = ?, updated_at = ? WHERE id = ?", input.hold ? 1 : 0, stamp, row.id));
    statements.push(await incidentEvent(env, ctx, row.id, input.hold ? "legal_hold_on" : "legal_hold_off"));
  } else if (action === "comment") {
    statements.push(await incidentEvent(env, ctx, row.id, "comment", text(input.note, 2000, { required: true, field: "Comment" })));
  } else fail(400, "Unknown action.");

  await env.DB.batch(statements);
  await audit(env.DB, ctx, "incident." + action, "incident", row.id);
  if (notice) await notify(env, ctx.companyId, notifyIds, { link: "/incidents/" + row.id, ...notice }, ctx.userId);
  return getIncident(env, ctx, row.id);
}

// ---- Stop-work ------------------------------------------------------------------------
// Anyone can stop work. Only a supervisor can lift it, with a note.

async function raiseStopWork(request, env, ctx) {
  requireCompany(ctx);
  const input = await readJson(request);
  const site = await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite");
  const active = await one(env, "SELECT id FROM stop_work WHERE company_id = ? AND jobsite_id = ? AND lifted_at IS NULL", ctx.companyId, site.id);
  if (active) return getStopWork(env, ctx, active.id);
  const reason = text(input.reason, 1000, { required: true, field: "Reason" });
  const { alertId } = await createAlert(env, ctx, {
    jobsiteId: site.id, crewId: null, severity: "warning", title: "STOP WORK at " + site.name.slice(0, 60),
    body: reason + " Stop what you are doing and wait for your supervisor.", drill: false, minutes: 12 * 60,
  });
  const stopId = uuid();
  await run(env, "INSERT INTO stop_work (id, company_id, jobsite_id, reason, weather, raised_by, raised_at, alert_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    stopId, ctx.companyId, site.id, reason, input.weather ? 1 : 0, ctx.userId, now(), alertId);
  await notify(env, ctx.companyId, await supervisorsOf(env.DB, ctx.companyId), {
    kind: "stopwork.raised", title: "Stop-work at " + site.name, body: reason.slice(0, 300), link: "/stop-work/" + stopId,
  }, ctx.userId);
  await audit(env.DB, ctx, "stopwork.raised", "stop_work", stopId);
  await enqueueEvent(env, ctx.companyId, "stopwork.raised", { id: stopId, jobsiteId: site.id });
  return getStopWork(env, ctx, stopId, 201);
}

async function getStopWork(env, ctx, stopId, status = 200) {
  requireCompany(ctx);
  const s = await one(env,
    "SELECT s.*, j.name AS jobsite_name, r.name AS raised_by_name, l.name AS lifted_by_name FROM stop_work s JOIN jobsites j ON j.id = s.jobsite_id " +
    "LEFT JOIN users r ON r.id = s.raised_by LEFT JOIN users l ON l.id = s.lifted_by WHERE s.id = ? AND s.company_id = ?", id(stopId), ctx.companyId);
  if (!s) fail(404, "Stop-work not found.");
  return json({
    stopWork: {
      id: s.id, jobsiteId: s.jobsite_id, jobsiteName: s.jobsite_name, reason: s.reason, weather: Boolean(s.weather),
      raisedBy: s.raised_by_name ?? "Former member", raisedAt: s.raised_at, alertId: s.alert_id,
      liftedBy: s.lifted_by_name, liftedAt: s.lifted_at, liftNote: s.lift_note, active: !s.lifted_at,
    },
  }, status);
}

async function listStopWork(url, env, ctx) {
  requireCompany(ctx);
  const jobsiteId = url.searchParams.get("jobsiteId");
  const list = await rows(env,
    "SELECT s.id, s.jobsite_id AS jobsiteId, j.name AS jobsiteName, s.reason, s.weather, s.raised_at AS raisedAt, s.lifted_at AS liftedAt, u.name AS raisedBy " +
    "FROM stop_work s JOIN jobsites j ON j.id = s.jobsite_id LEFT JOIN users u ON u.id = s.raised_by WHERE s.company_id = ?" + (jobsiteId ? " AND s.jobsite_id = ?" : "") +
    " ORDER BY s.lifted_at IS NOT NULL, s.raised_at DESC LIMIT 100", ...[ctx.companyId, ...(jobsiteId ? [id(jobsiteId, "Jobsite")] : [])]);
  return json({ stopWork: list.map((s) => ({ ...s, weather: Boolean(s.weather), active: !s.liftedAt })) });
}

async function liftStopWork(request, env, ctx, stopId) {
  requireRole(ctx, SUPERVISORS);
  const s = await companyRow(env.DB, ctx, "stop_work", stopId, "Stop-work");
  if (s.lifted_at) fail(409, "This stop-work was already lifted.");
  const input = await readJson(request);
  const note = text(input.note, 1000, { required: true, field: "What was checked or fixed" });
  const stamp = now();
  await env.DB.batch([
    stmt(env, "UPDATE stop_work SET lifted_by = ?, lifted_at = ?, lift_note = ? WHERE id = ?", ctx.userId, stamp, note, s.id),
    stmt(env, "UPDATE alerts SET ended_at = ?, end_reason = 'all_clear' WHERE id = ? AND ended_at IS NULL", stamp, s.alert_id),
  ]);
  const site = await one(env, "SELECT name FROM jobsites WHERE id = ?", s.jobsite_id);
  await createAlert(env, ctx, { jobsiteId: s.jobsite_id, crewId: null, severity: "info", title: "Stop-work lifted at " + site.name.slice(0, 50), body: note, drill: false, minutes: 60 });
  await notify(env, ctx.companyId, [s.raised_by], { kind: "stopwork.lifted", title: "The stop-work you raised was lifted", body: note.slice(0, 300), link: "/stop-work/" + s.id }, ctx.userId);
  await audit(env.DB, ctx, "stopwork.lifted", "stop_work", s.id);
  return getStopWork(env, ctx, s.id);
}

// ---- Emergency command and timeline ------------------------------------------------------

async function takeCommand(env, ctx, emergencyId) {
  requireRole(ctx, SUPERVISORS);
  const e = await companyRow(env.DB, ctx, "emergencies", emergencyId, "Emergency");
  if (e.closed_at) fail(409, "This emergency is closed.");
  await run(env, "UPDATE emergencies SET commander_user_id = ? WHERE id = ?", ctx.userId, e.id);
  await audit(env.DB, ctx, "emergency.command", "emergency", e.id);
  await notify(env, ctx.companyId, await supervisorsOf(env.DB, ctx.companyId), {
    kind: "emergency.command", title: ctx.name + " is in charge of the emergency", body: "Route updates and questions to them.", link: "/emergency/" + e.id,
  }, ctx.userId);
  return json({ commanderUserId: ctx.userId, commanderName: ctx.name });
}

async function emergencyTimeline(env, ctx, emergencyId) {
  requireCompany(ctx);
  const e = await companyRow(env.DB, ctx, "emergencies", emergencyId, "Emergency");
  const words = {
    "emergency.declared": "Emergency declared", "emergency.command": "Took command", "emergency.closed": "Emergency closed",
  };
  const [auditRows, answers, acks, alert] = await Promise.all([
    rows(env, "SELECT a.action, a.created_at AS at, u.name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.company_id = ? AND a.entity = 'emergency' AND a.entity_id = ?", ctx.companyId, e.id),
    rows(env, "SELECT r.status, r.updated_at AS at, u.name FROM roll_call r JOIN users u ON u.id = r.user_id WHERE r.emergency_id = ?", e.id),
    e.alert_id ? rows(env, "SELECT r.acknowledged_at AS at, u.name FROM alert_receipts r JOIN users u ON u.id = r.user_id WHERE r.alert_id = ? AND r.acknowledged_at IS NOT NULL", e.alert_id) : [],
    e.alert_id ? one(env, "SELECT created_at, escalated_at FROM alerts WHERE id = ?", e.alert_id) : null,
  ]);
  const events = [
    ...auditRows.map((a) => ({ at: a.at, who: a.name ?? "Former member", what: words[a.action] ?? a.action })),
    ...(alert ? [{ at: alert.created_at, who: "JORDAN", what: "Emergency alert sent" }] : []),
    ...(alert?.escalated_at ? [{ at: alert.escalated_at, who: "JORDAN", what: "Escalated to supervisors: some people had not answered" }] : []),
    ...acks.map((a) => ({ at: a.at, who: a.name, what: "Acknowledged the alert" })),
    ...answers.map((a) => ({ at: a.at, who: a.name, what: a.status === "safe" ? "Reported OK" : "Asked for help" })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return json({ events, note: "Roll-call entries show each person's latest answer." });
}

async function escalateHazard(request, env, ctx, hazardId) {
  requireRole(ctx, SUPERVISORS, "hazards.manage");
  const h = await companyRow(env.DB, ctx, "hazards", hazardId, "Report");
  const input = await readJson(request);
  const note = text(input.note, 1000, { required: true, field: "Why it needs safety management" });
  await run(env, "INSERT INTO hazard_events (id, hazard_id, company_id, user_id, type, note, created_at) VALUES (?, ?, ?, ?, 'escalate', ?, ?)", uuid(), h.id, ctx.companyId, ctx.userId, note, now());
  const admins = (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role = 'admin'", ctx.companyId)).map((r) => r.user_id);
  await notify(env, ctx.companyId, admins, { kind: "hazard.escalated", title: "Escalated: " + h.category, body: note.slice(0, 300), link: "/hazards/" + h.id }, ctx.userId);
  await audit(env.DB, ctx, "hazard.escalated", "hazard", h.id);
  return json({ escalated: true });
}

// ---- Announcements, bulletins and documents --------------------------------------------------

async function createAnnouncement(request, env, ctx) {
  requireRole(ctx, SUPERVISORS, "announcements.send");
  const input = await readJson(request);
  const site = input.jobsiteId ? await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite") : null;
  const audience = site
    ? [...await audienceFor(env.DB, ctx, { crew_id: null, jobsite_id: site.id })]
    : (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active'", ctx.companyId)).map((r) => r.user_id);
  const kind = oneOf(input.kind, ["announcement", "bulletin"], "Kind", "announcement");
  const announcementId = uuid();
  const title = text(input.title, 120, { required: true, field: "Title" });
  const requiresAck = Boolean(input.requiresAck);
  await run(env, "INSERT INTO announcements (id, company_id, jobsite_id, kind, title, body, requires_ack, audience, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    announcementId, ctx.companyId, site?.id ?? null, kind, title, text(input.body, 5000, { required: true, field: "Message" }), requiresAck ? 1 : 0,
    JSON.stringify(audience.filter((u) => u !== ctx.userId)), ctx.userId, now());
  await notify(env, ctx.companyId, audience, {
    kind: requiresAck ? "ack.announcement" : "announcement.new", title: (kind === "bulletin" ? "Safety bulletin: " : "") + title,
    body: requiresAck ? "Read it and confirm in JORDAN." : "Open JORDAN to read it.", link: "/announcements/" + announcementId,
  }, ctx.userId);
  await audit(env.DB, ctx, "announcement.sent", "announcement", announcementId);
  return json({ id: announcementId }, 201);
}

async function listAnnouncements(env, ctx) {
  requireCompany(ctx);
  const list = await rows(env,
    "SELECT a.*, j.name AS jobsite_name, u.name AS author, (SELECT acknowledged_at FROM announcement_acks k WHERE k.announcement_id = a.id AND k.user_id = ?) AS my_ack, " +
    "(SELECT COUNT(*) FROM announcement_acks k WHERE k.announcement_id = a.id) AS ack_count FROM announcements a LEFT JOIN jobsites j ON j.id = a.jobsite_id " +
    "LEFT JOIN users u ON u.id = a.created_by WHERE a.company_id = ? AND (a.hidden_at IS NULL OR ? = 1) ORDER BY a.created_at DESC LIMIT 100", ctx.userId, ctx.companyId, ctx.role === "admin" ? 1 : 0);
  return json({
    announcements: list.filter((a) => isSupervisor(ctx) || a.created_by === ctx.userId || parse(a.audience, []).includes(ctx.userId)).map((a) => ({
      id: a.id, kind: a.kind, title: a.title, body: a.body, jobsiteName: a.jobsite_name, author: a.author ?? "Former member", createdAt: a.created_at,
      requiresAck: Boolean(a.requires_ack), acknowledgedAt: a.my_ack, needsMyAck: Boolean(a.requires_ack) && !a.my_ack && parse(a.audience, []).includes(ctx.userId),
      ...(isSupervisor(ctx) ? { counts: { audience: parse(a.audience, []).length, acknowledged: a.ack_count } } : {}),
    })),
  });
}

async function ackAnnouncement(env, ctx, announcementId) {
  requireCompany(ctx);
  const a = await companyRow(env.DB, ctx, "announcements", announcementId, "Announcement");
  await run(env, "INSERT OR IGNORE INTO announcement_acks (announcement_id, user_id, acknowledged_at) VALUES (?, ?, ?)", a.id, ctx.userId, now());
  return json({ acknowledged: true });
}

async function announcementReceipts(env, ctx, announcementId) {
  requireRole(ctx, SUPERVISORS, "announcements.send");
  const a = await companyRow(env.DB, ctx, "announcements", announcementId, "Announcement");
  const audience = parse(a.audience, []);
  const acks = await rows(env, "SELECT user_id, acknowledged_at FROM announcement_acks WHERE announcement_id = ?", a.id);
  const nameMap = await names(env, audience);
  return json({ people: audience.map((u) => ({ userId: u, name: nameMap.get(u) ?? "Former member", acknowledgedAt: acks.find((k) => k.user_id === u)?.acknowledged_at ?? null })) });
}

const DOC_KINDS = { site_safety_plan: "Site safety plan", emergency_action_plan: "Emergency action plan", traffic_control_plan: "Traffic-control plan", policy: "Company safety policy", sds: "Safety data sheet", other: "Other" };

async function listDocuments(url, env, ctx) {
  requireCompany(ctx);
  const jobsiteId = url.searchParams.get("jobsiteId");
  const family = url.searchParams.get("familyId");
  const list = family
    ? await rows(env, "SELECT d.*, u.name AS author FROM documents d LEFT JOIN users u ON u.id = d.created_by WHERE d.company_id = ? AND d.family_id = ? ORDER BY d.version DESC", ctx.companyId, id(family, "Document"))
    : await rows(env,
      "SELECT d.*, u.name AS author, j.name AS jobsite_name, (SELECT acknowledged_at FROM document_acks k WHERE k.document_id = d.id AND k.user_id = ?) AS my_ack FROM documents d " +
      "LEFT JOIN users u ON u.id = d.created_by LEFT JOIN jobsites j ON j.id = d.jobsite_id WHERE d.company_id = ? AND d.active = 1" + (jobsiteId ? " AND (d.jobsite_id = ? OR d.jobsite_id IS NULL)" : "") +
      " ORDER BY d.kind, d.title", ...[ctx.userId, ctx.companyId, ...(jobsiteId ? [id(jobsiteId, "Jobsite")] : [])]);
  return json({
    documents: list.map((d) => ({
      id: d.id, familyId: d.family_id, version: d.version, kind: d.kind, kindLabel: DOC_KINDS[d.kind], title: d.title, body: d.body, link: d.link,
      jobsiteId: d.jobsite_id, jobsiteName: d.jobsite_name ?? null, requiresAck: Boolean(d.requires_ack), acknowledgedAt: d.my_ack ?? null,
      author: d.author ?? "Former member", createdAt: d.created_at, active: Boolean(d.active),
    })),
    kinds: DOC_KINDS,
  });
}

async function saveDocument(request, env, ctx, familyId) {
  requireRole(ctx, SUPERVISORS, "documents.manage");
  const input = await readJson(request);
  const link = text(input.link, 500);
  if (link && !/^https:\/\/[^\s]+$/.test(link)) fail(400, "Links must start with https://");
  const body = text(input.body, 20000);
  if (!body && !link) fail(400, "Add the document text or a link to it.");
  const jobsiteId = input.jobsiteId ? (await companyRow(env.DB, ctx, "jobsites", input.jobsiteId, "Jobsite")).id : null;
  const docId = uuid();
  let version = 1;
  const statements = [];
  if (familyId) {
    const current = await one(env, "SELECT MAX(version) AS version FROM documents WHERE company_id = ? AND family_id = ?", ctx.companyId, id(familyId, "Document"));
    if (!current?.version) fail(404, "Document not found.");
    version = current.version + 1;
    statements.push(stmt(env, "UPDATE documents SET active = 0 WHERE company_id = ? AND family_id = ?", ctx.companyId, familyId));
  }
  const title = text(input.title, 150, { required: true, field: "Title" });
  const requiresAck = Boolean(input.requiresAck);
  statements.push(stmt(env, "INSERT INTO documents (id, company_id, family_id, version, jobsite_id, kind, title, body, link, requires_ack, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    docId, ctx.companyId, familyId ?? docId, version, jobsiteId, oneOf(input.kind, Object.keys(DOC_KINDS), "Kind", "other"), title, body, link, requiresAck ? 1 : 0, ctx.userId, now()));
  if (input.archive === true && familyId) statements.splice(1);
  await env.DB.batch(statements);
  if (requiresAck && input.archive !== true) {
    const audience = jobsiteId ? [...await audienceFor(env.DB, ctx, { crew_id: null, jobsite_id: jobsiteId })]
      : (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active'", ctx.companyId)).map((r) => r.user_id);
    await notify(env, ctx.companyId, audience, { kind: "ack.document", title: "Read and confirm: " + title, body: "A safety document needs your acknowledgment.", link: "/documents" }, ctx.userId);
  }
  await audit(env.DB, ctx, input.archive ? "document.archived" : "document.saved", "document", familyId ?? docId);
  return json({ id: docId, version }, 201);
}

async function ackDocument(env, ctx, documentId) {
  requireCompany(ctx);
  const d = await companyRow(env.DB, ctx, "documents", documentId, "Document");
  await run(env, "INSERT OR IGNORE INTO document_acks (document_id, user_id, acknowledged_at) VALUES (?, ?, ?)", d.id, ctx.userId, now());
  return json({ acknowledged: true });
}

// ---- Work-zone map features, jobsite templates and history ---------------------------------

const FEATURE_KINDS = { zone: 3, restricted: 3, buffer: 3, staging: 3, access_route: 2, device: 1 };

export function pointInPolygon(lat, lng, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [yi, xi] = polygon[i];
    const [yj, xj] = polygon[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// True or false when the jobsite has a drawn work zone, null when it has none.
export async function insideZone(db, companyId, jobsiteId, lat, lng) {
  const { results } = await db.prepare("SELECT points FROM map_features WHERE company_id = ? AND jobsite_id = ? AND kind = 'zone'").bind(companyId, jobsiteId).all();
  if (!results.length) return null;
  return results.some((r) => pointInPolygon(lat, lng, parse(r.points, [])));
}

async function listFeatures(env, ctx, jobsiteId) {
  requireCompany(ctx);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const list = await rows(env, "SELECT id, kind, label, points FROM map_features WHERE company_id = ? AND jobsite_id = ? ORDER BY created_at", ctx.companyId, site.id);
  return json({ features: list.map((f) => ({ ...f, points: parse(f.points, []) })) });
}

async function saveFeature(request, env, ctx, jobsiteId) {
  requireRole(ctx, SUPERVISORS, "zones.edit");
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const input = await readJson(request);
  const kind = oneOf(input.kind, Object.keys(FEATURE_KINDS), "Kind");
  if (!Array.isArray(input.points) || input.points.length < FEATURE_KINDS[kind] || input.points.length > 200) fail(400, "Draw at least " + FEATURE_KINDS[kind] + " point" + (FEATURE_KINDS[kind] > 1 ? "s" : "") + ".");
  const points = input.points.map((p) => {
    const [lat, lng] = point({ latitude: p?.[0], longitude: p?.[1] });
    if (lat === null) fail(400, "Each point needs a latitude and longitude.");
    return [Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6];
  });
  const featureId = uuid();
  await run(env, "INSERT INTO map_features (id, company_id, jobsite_id, kind, label, points, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    featureId, ctx.companyId, site.id, kind, text(input.label, 80), JSON.stringify(kind === "device" ? points.slice(0, 1) : points), ctx.userId, now());
  await audit(env.DB, ctx, "map.feature_added", "jobsite", site.id);
  return listFeatures(env, ctx, site.id);
}

async function deleteFeature(env, ctx, jobsiteId, featureId) {
  requireRole(ctx, SUPERVISORS, "zones.edit");
  await run(env, "DELETE FROM map_features WHERE id = ? AND company_id = ? AND jobsite_id = ?", id(featureId), ctx.companyId, id(jobsiteId));
  return listFeatures(env, ctx, jobsiteId);
}

async function duplicateJobsite(request, env, ctx, jobsiteId) {
  requireRole(ctx, SUPERVISORS);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const input = await readJson(request);
  const copyId = uuid();
  const stamp = now();
  const columns = ["address", "latitude", "longitude", "operating_hours", "roadway", "lane_closures", "assembly_point", "assembly_latitude", "assembly_longitude", "emergency_contacts", "safety_notes"];
  await env.DB.batch([
    stmt(env, `INSERT INTO jobsites (id, company_id, name, status, ${columns.join(", ")}, created_by, created_at, updated_at) SELECT ?, company_id, ?, 'planned', ${columns.join(", ")}, ?, ?, ? FROM jobsites WHERE id = ?`,
      copyId, text(input.name, 100) ?? ("Copy of " + site.name).slice(0, 100), ctx.userId, stamp, stamp, site.id),
  ]);
  const features = await rows(env, "SELECT kind, label, points FROM map_features WHERE jobsite_id = ? AND company_id = ? AND kind != 'device'", site.id, ctx.companyId);
  if (features.length) {
    await env.DB.batch(features.map((f) => stmt(env, "INSERT INTO map_features (id, company_id, jobsite_id, kind, label, points, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      uuid(), ctx.companyId, copyId, f.kind, f.label, f.points, ctx.userId, stamp)));
  }
  await audit(env.DB, ctx, "jobsite.duplicated", "jobsite", copyId);
  return json({ jobsite: presentJobsite(await one(env, "SELECT * FROM jobsites WHERE id = ?", copyId)) }, 201);
}

async function jobsiteHistory(env, ctx, jobsiteId) {
  requireRole(ctx, SUPERVISORS, "reports.view");
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  const q = (sql) => rows(env, sql, ctx.companyId, site.id);
  const [hazards, incidents, briefings, checklists, stops, emergencies, handoffs] = await Promise.all([
    q("SELECT 'hazard' AS kind, id, category AS title, created_at AS at FROM hazards WHERE company_id = ? AND jobsite_id = ? ORDER BY created_at DESC LIMIT 50"),
    q("SELECT 'incident' AS kind, id, summary AS title, occurred_at AS at, restricted, reported_by, investigator_user_id FROM incidents WHERE company_id = ? AND jobsite_id = ? ORDER BY occurred_at DESC LIMIT 50"),
    q("SELECT 'briefing' AS kind, id, title, given_at AS at FROM briefings WHERE company_id = ? AND jobsite_id = ? ORDER BY given_at DESC LIMIT 50"),
    q("SELECT 'checklist' AS kind, r.id, t.name || CASE r.result WHEN 'fail' THEN ' (failed)' ELSE '' END AS title, r.completed_at AS at FROM checklist_runs r JOIN checklist_templates t ON t.id = r.template_id WHERE r.company_id = ? AND r.jobsite_id = ? ORDER BY r.completed_at DESC LIMIT 50"),
    q("SELECT 'stop_work' AS kind, id, reason AS title, raised_at AS at FROM stop_work WHERE company_id = ? AND jobsite_id = ? ORDER BY raised_at DESC LIMIT 50"),
    q("SELECT 'emergency' AS kind, id, type AS title, declared_at AS at FROM emergencies WHERE company_id = ? AND jobsite_id = ? ORDER BY declared_at DESC LIMIT 50"),
    q("SELECT 'handoff' AS kind, id, substr(note, 1, 80) AS title, created_at AS at FROM handoffs WHERE company_id = ? AND jobsite_id = ? ORDER BY created_at DESC LIMIT 50"),
  ]);
  const visibleIncidents = incidents.filter((i) => ctx.role === "admin" || !i.restricted || i.reported_by === ctx.userId || i.investigator_user_id === ctx.userId)
    .map(({ kind, id: incidentId, title, at }) => ({ kind, id: incidentId, title, at }));
  const events = [...hazards, ...visibleIncidents, ...briefings, ...checklists, ...stops, ...emergencies.map((e) => ({ ...e, title: EMERGENCY_TYPES[e.title] ?? e.title })), ...handoffs]
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 150);
  return json({ jobsite: presentJobsite(site), events });
}

// ---- Analytics -------------------------------------------------------------------------------
// Numbers and reasons, never a safety score. Every figure is a count of
// what was recorded in JORDAN, which is not the same as what happened.

function median(values) {
  const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

function weekStart(iso, tzOffset) {
  const local = new Date(Date.parse(iso) - tzOffset * 6e4);
  local.setUTCDate(local.getUTCDate() - ((local.getUTCDay() + 6) % 7));
  return local.toISOString().slice(0, 10);
}

async function analytics(url, env, ctx) {
  requireRole(ctx, SUPERVISORS, "reports.view");
  const { from, to } = range(url, [-90, 0]);
  const tz = Math.max(-840, Math.min(840, Number(url.searchParams.get("tz")) || 0));
  const jobsiteId = url.searchParams.get("jobsiteId") ? id(url.searchParams.get("jobsiteId"), "Jobsite") : null;
  // A region, office or division narrows to its jobsites (and those of units under it).
  const orgUnitId = url.searchParams.get("orgUnitId") ? id(url.searchParams.get("orgUnitId"), "Region") : null;
  let siteIds = jobsiteId ? [jobsiteId] : null;
  if (orgUnitId && !jobsiteId) {
    const units = await rows(env, "SELECT id, parent_id FROM org_units WHERE company_id = ?", ctx.companyId);
    const keep = new Set([orgUnitId]);
    for (let grew = true; grew;) { grew = false; for (const u of units) if (u.parent_id && keep.has(u.parent_id) && !keep.has(u.id)) { keep.add(u.id); grew = true; } }
    siteIds = (await rows(env, `SELECT id FROM jobsites WHERE company_id = ? AND org_unit_id IN (${[...keep].map(() => "?").join(",")})`, ctx.companyId, ...keep)).map((r) => r.id);
    if (!siteIds.length) siteIds = ["none"];
  }
  const siteFilter = siteIds ? ` AND jobsite_id IN (${siteIds.map(() => "?").join(",")})` : "";
  const v = (...extra) => [ctx.companyId, from, to, ...(siteIds ?? []), ...extra];

  const hazards = await rows(env, "SELECT id, jobsite_id, category, severity, near_miss, latitude, longitude, note, status, due_at, reported_at, source FROM hazards WHERE company_id = ? AND reported_at >= ? AND reported_at < ?" + siteFilter, ...v());
  const resolvedEvents = hazards.length
    ? await rows(env, `SELECT hazard_id, MIN(created_at) AS at FROM hazard_events WHERE type = 'resolve' AND company_id = ? AND hazard_id IN (SELECT id FROM hazards WHERE company_id = ? AND reported_at >= ? AND reported_at < ?${siteFilter}) GROUP BY hazard_id`,
      ctx.companyId, ...v())
    : [];
  const alertRows = await rows(env,
    "SELECT a.id, a.severity, a.created_at, r.user_id, r.seen_at, r.acknowledged_at FROM alerts a LEFT JOIN alert_receipts r ON r.alert_id = a.id WHERE a.company_id = ? AND a.created_at >= ? AND a.created_at < ? AND a.drill = 0" + siteFilter.replace("jobsite_id", "a.jobsite_id"), ...v());
  const runs = await rows(env, "SELECT r.result, r.jobsite_id, r.completed_at, t.required_daily FROM checklist_runs r JOIN checklist_templates t ON t.id = r.template_id WHERE r.company_id = ? AND r.completed_at >= ? AND r.completed_at < ?" + siteFilter.replace("jobsite_id", "r.jobsite_id"), ...v());
  const shiftRows = await rows(env, "SELECT id, jobsite_id, starts_at, ends_at FROM shifts WHERE company_id = ? AND starts_at >= ? AND starts_at < ? AND status = 'scheduled' AND starts_at < ?" + siteFilter, ...v(now()));
  const incidentRows = await rows(env, "SELECT type, severity, occurred_at FROM incidents WHERE company_id = ? AND occurred_at >= ? AND occurred_at < ?" + siteFilter, ...v());
  const training = await one(env, "SELECT COUNT(*) AS assigned, SUM(completed_at IS NOT NULL) AS completed FROM training_assignments WHERE company_id = ?", ctx.companyId);
  const hours = await one(env, "SELECT SUM((julianday(COALESCE(checked_out_at, ?)) - julianday(checked_in_at)) * 24) AS hours FROM checkins WHERE company_id = ? AND checked_in_at >= ? AND checked_in_at < ?" + siteFilter,
    now(), ctx.companyId, from, to, ...(siteIds ?? []));
  const sites = await rows(env, "SELECT id, name FROM jobsites WHERE company_id = ?", ctx.companyId);

  const count = (list, key) => Object.entries(list.reduce((m, r) => ((m[key(r)] = (m[key(r)] ?? 0) + 1), m), {})).map(([k, n]) => ({ key: k, count: n })).sort((a, b) => b.count - a.count);
  const resolvedAt = new Map(resolvedEvents.map((e) => [e.hazard_id, e.at]));
  const resolutionHours = hazards.filter((h) => resolvedAt.has(h.id)).map((h) => (Date.parse(resolvedAt.get(h.id)) - Date.parse(h.reported_at)) / HOUR);
  const withDeadline = hazards.filter((h) => h.due_at);
  const onTime = withDeadline.filter((h) => resolvedAt.has(h.id) && resolvedAt.get(h.id) <= h.due_at);
  const receiptRows = alertRows.filter((r) => r.user_id);
  const ackSeconds = receiptRows.filter((r) => r.acknowledged_at).map((r) => (Date.parse(r.acknowledged_at) - Date.parse(r.created_at)) / 1000);
  const coveredShifts = shiftRows.filter((s) => runs.some((r) => r.required_daily && r.jobsite_id === s.jobsite_id && r.completed_at >= new Date(Date.parse(s.starts_at) - 3 * HOUR).toISOString() && r.completed_at <= s.ends_at));
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  for (const h of hazards) byHour[new Date(Date.parse(h.reported_at) - tz * 6e4).getUTCHours()].count += 1;
  const weeks = {};
  for (const h of hazards) {
    const w = weekStart(h.reported_at, tz);
    weeks[w] ??= { week: w, hazards: 0, nearMisses: 0, intrusions: 0 };
    weeks[w].hazards += 1;
    if (h.near_miss) weeks[w].nearMisses += 1;
    if (h.category === "Vehicle intrusion") weeks[w].intrusions += 1;
  }
  const exposureHours = Math.round(hours?.hours ?? 0);

  // Reasons to look at a jobsite, each one explained. Not a rating.
  const attention = [];
  for (const site of sites.filter((s) => !jobsiteId || s.id === jobsiteId)) {
    const here = hazards.filter((h) => h.jobsite_id === site.id);
    const reasons = [];
    const intrusions = here.filter((h) => h.category === "Vehicle intrusion" && Date.parse(h.reported_at) > Date.now() - 14 * 864e5).length;
    if (intrusions >= 2) reasons.push(intrusions + " vehicle intrusions reported in the last 14 days");
    const overdue = here.filter((h) => h.due_at && h.due_at < now() && !["resolved", "verified"].includes(h.status)).length;
    if (overdue) reasons.push(overdue + " corrective action" + (overdue > 1 ? "s" : "") + " past deadline");
    const siteShifts = shiftRows.filter((s) => s.jobsite_id === site.id);
    const missed = siteShifts.filter((s) => !coveredShifts.includes(s)).length;
    if (siteShifts.length && missed / siteShifts.length >= 0.2) reasons.push("Pre-shift checklist missing on " + missed + " of " + siteShifts.length + " shifts");
    const critical = here.filter((h) => h.severity === "critical" && !["resolved", "verified"].includes(h.status)).length;
    if (critical) reasons.push(critical + " critical hazard" + (critical > 1 ? "s" : "") + " still open");
    if (reasons.length) attention.push({ jobsiteId: site.id, jobsiteName: site.name, reasons });
  }

  return json({
    from, to, jobsiteId,
    caveat: "These figures count what people recorded in JORDAN. Fewer reports can mean fewer problems or less reporting.",
    hazards: {
      total: hazards.length, nearMisses: hazards.filter((h) => h.near_miss).length,
      byCategory: count(hazards, (h) => h.category), bySeverity: count(hazards, (h) => h.severity),
      byJobsite: count(hazards, (h) => sites.find((s) => s.id === h.jobsite_id)?.name ?? "Unknown"),
      byWeek: Object.values(weeks).sort((a, b) => a.week.localeCompare(b.week)), byHour,
      points: hazards.filter((h) => h.latitude !== null).slice(0, 1000).map((h) => ({ latitude: h.latitude, longitude: h.longitude, severity: h.severity, category: h.category })),
    },
    resolution: { resolved: resolutionHours.length, medianHours: median(resolutionHours) },
    correctiveActions: {
      withDeadline: withDeadline.length, onTime: onTime.length,
      completionRate: withDeadline.length ? Math.round((withDeadline.filter((h) => resolvedAt.has(h.id)).length / withDeadline.length) * 100) : null,
    },
    alerts: {
      sent: new Set(alertRows.map((r) => r.id)).size, receipts: receiptRows.length,
      acknowledged: ackSeconds.length, medianAckSeconds: median(ackSeconds),
      ackRate: receiptRows.length ? Math.round((ackSeconds.length / receiptRows.length) * 100) : null,
      deliveredToPhone: receiptRows.filter((r) => r.seen_at).length,
    },
    checklists: {
      runs: runs.length, failed: runs.filter((r) => r.result === "fail").length,
      shifts: shiftRows.length, shiftsWithPreShift: coveredShifts.length,
      completionRate: shiftRows.length ? Math.round((coveredShifts.length / shiftRows.length) * 100) : null,
    },
    training: { assigned: training.assigned, completed: training.completed ?? 0, completionRate: training.assigned ? Math.round(((training.completed ?? 0) / training.assigned) * 100) : null },
    incidents: { total: incidentRows.length, byType: count(incidentRows, (i) => i.type) },
    exposure: {
      hoursOnSite: exposureHours,
      hazardsPer1000Hours: exposureHours >= 200 ? Math.round((hazards.length / exposureHours) * 10000) / 10 : null,
      // The standard rate: incidents per 200,000 hours (100 people working a year).
      incidentsPer200kHours: exposureHours >= 2000 ? Math.round((incidentRows.length / exposureHours) * 200000 * 10) / 10 : null,
      note: exposureHours >= 200 ? "Hours come from check-ins and check-outs." : "Not enough checked-in hours for a fair rate.",
    },
    dataCompleteness: hazards.length ? {
      withLocation: Math.round((hazards.filter((h) => h.latitude !== null).length / hazards.length) * 100),
      withSpecificCategory: Math.round((hazards.filter((h) => h.category !== "Other").length / hazards.length) * 100),
      withDetailedNote: Math.round((hazards.filter((h) => (h.note ?? "").length >= 30).length / hazards.length) * 100),
    } : null,
    attention,
  });
}

// ---- Exports, audit log and company data ---------------------------------------------------

async function exportCsv(url, env, ctx, kind) {
  requireRole(ctx, SUPERVISORS, "reports.export");
  const { from, to } = range(url, [-90, 1]);
  const stamp = new Date().toISOString().slice(0, 10);
  await audit(env.DB, ctx, "export." + kind, "company", ctx.companyId);
  if (kind === "hazards") {
    const list = await rows(env,
      "SELECT h.*, j.name AS jobsite, r.name AS reporter, a.name AS owner FROM hazards h JOIN jobsites j ON j.id = h.jobsite_id LEFT JOIN users r ON r.id = h.reporter_user_id " +
      "LEFT JOIN users a ON a.id = h.assigned_user_id WHERE h.company_id = ? AND h.reported_at >= ? AND h.reported_at < ? ORDER BY h.reported_at", ctx.companyId, from, to);
    return csv("jordan-hazards-" + stamp + ".csv", [["Reported at (UTC)", "reported_at"], ["Jobsite", "jobsite"], ["Category", "category"], ["Severity", "severity"],
      ["Near miss", (r) => (r.near_miss ? "yes" : "no")], ["Status", "status"], ["Description", "note"], ["Reporter", (r) => (r.confidential ? "Confidential" : r.reporter ?? "")],
      ["Owner", "owner"], ["Deadline", "due_at"], ["Latitude", "latitude"], ["Longitude", "longitude"], ["Source", (r) => r.source ?? "report"]], list);
  }
  if (kind === "attendance") {
    const list = await attendanceHistory(url, env, ctx);
    return csv("jordan-attendance-" + stamp + ".csv", [["Name", "name"], ["Jobsite", "jobsiteName"], ["Checked in (UTC)", "checkedInAt"], ["Checked out (UTC)", "checkedOutAt"],
      ["Hours", "hours"], ["Method", "method"], ["Inside drawn work zone", (r) => (r.insideZone === null ? "" : r.insideZone ? "yes" : "no")]], list);
  }
  if (kind === "checklists") {
    const list = await rows(env,
      "SELECT r.*, t.name AS template, t.version, j.name AS jobsite, u.name AS person, a.name AS approver FROM checklist_runs r JOIN checklist_templates t ON t.id = r.template_id " +
      "JOIN jobsites j ON j.id = r.jobsite_id LEFT JOIN users u ON u.id = r.user_id LEFT JOIN users a ON a.id = r.approved_by WHERE r.company_id = ? AND r.completed_at >= ? AND r.completed_at < ? ORDER BY r.completed_at", ctx.companyId, from, to);
    return csv("jordan-checklists-" + stamp + ".csv", [["Completed (UTC)", "completed_at"], ["Checklist", "template"], ["Version", "version"], ["Jobsite", "jobsite"], ["Completed by", "person"],
      ["Signature", "signature_name"], ["Result", "result"], ["Failed items", "failed_count"], ["Approval", "approval"], ["Approved by", "approver"], ["Answers", "answers"]], list);
  }
  if (kind === "training") {
    const list = await rows(env,
      "SELECT u.name, t.title, a.assigned_at, a.due_at, a.completed_at, a.signature_name FROM training_assignments a JOIN users u ON u.id = a.user_id JOIN talks t ON t.id = a.talk_id WHERE a.company_id = ? ORDER BY u.name", ctx.companyId);
    const certs = await rows(env, "SELECT u.name, c.name AS cert, c.issuer, c.number, c.issued_on, c.expires_on, c.verified_at FROM certifications c JOIN users u ON u.id = c.user_id WHERE c.company_id = ? ORDER BY u.name", ctx.companyId);
    const merged = [...list.map((r) => ({ ...r, type: "Training" })), ...certs.map((c) => ({ name: c.name, title: c.cert + (c.issuer ? " (" + c.issuer + ")" : ""), type: "Certification", assigned_at: c.issued_on, due_at: c.expires_on, completed_at: c.verified_at, signature_name: c.number }))];
    return csv("jordan-training-" + stamp + ".csv", [["Name", "name"], ["Type", "type"], ["Title", "title"], ["Assigned or issued", "assigned_at"], ["Due or expires", "due_at"],
      ["Completed or verified", "completed_at"], ["Signature or number", "signature_name"]], merged);
  }
  if (kind === "incidents") {
    const list = (await rows(env, "SELECT i.*, j.name AS jobsite FROM incidents i JOIN jobsites j ON j.id = i.jobsite_id WHERE i.company_id = ? AND i.occurred_at >= ? AND i.occurred_at < ? ORDER BY i.occurred_at", ctx.companyId, from, to))
      .filter((r) => canSeeIncident(r, ctx));
    return csv("jordan-incidents-" + stamp + ".csv", [["Occurred (UTC)", "occurred_at"], ["Jobsite", "jobsite"], ["Type", (r) => INCIDENT_TYPES[r.type]], ["Severity", "severity"],
      ["Summary", "summary"], ["Status", "status"], ["Possibly recordable", "recordable"], ["Root cause", "root_cause"], ["Contributing factors", (r) => parse(r.contributing_factors, []).join("; ")],
      ["Restricted", (r) => (r.restricted ? "yes" : "no")]], list);
  }
  if (kind === "alerts") {
    const list = await rows(env,
      "SELECT a.created_at, j.name AS jobsite, a.severity, a.title, a.drill, a.ended_at, a.end_reason, COUNT(r.user_id) AS sent_to, SUM(r.seen_at IS NOT NULL) AS seen, SUM(r.acknowledged_at IS NOT NULL) AS acknowledged " +
      "FROM alerts a JOIN jobsites j ON j.id = a.jobsite_id LEFT JOIN alert_receipts r ON r.alert_id = a.id WHERE a.company_id = ? AND a.created_at >= ? AND a.created_at < ? GROUP BY a.id ORDER BY a.created_at", ctx.companyId, from, to);
    return csv("jordan-alerts-" + stamp + ".csv", [["Sent (UTC)", "created_at"], ["Jobsite", "jobsite"], ["Severity", "severity"], ["Title", "title"], ["Drill", (r) => (r.drill ? "yes" : "no")],
      ["Sent to", "sent_to"], ["Reached phone", "seen"], ["Acknowledged", "acknowledged"], ["Ended", "ended_at"], ["Ended as", "end_reason"]], list);
  }
  fail(404, "Unknown export.");
}

async function auditLog(url, env, ctx) {
  requireRole(ctx, ["admin"]);
  const before = isoTime(url.searchParams.get("before"), "Before") ?? new Date(Date.now() + 1000).toISOString();
  const list = await rows(env,
    "SELECT a.id, a.action, a.entity, a.entity_id AS entityId, a.created_at AS createdAt, u.name AS userName FROM audit_log a LEFT JOIN users u ON u.id = a.user_id " +
    "WHERE a.company_id = ? AND a.created_at < ? ORDER BY a.created_at DESC LIMIT 200", ctx.companyId, before);
  return json({ entries: list, next: list.length === 200 ? list[list.length - 1].createdAt : null });
}

async function companyExport(env, ctx) {
  requireRole(ctx, ["admin"]);
  const c = ctx.companyId;
  const tables = {
    company: ["SELECT id, name, created_at, settings FROM companies WHERE id = ?", c],
    members: ["SELECT u.id, u.name, u.email, u.phone, m.role, m.status, m.created_at FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ?", c],
    jobsites: ["SELECT * FROM jobsites WHERE company_id = ?", c],
    map_features: ["SELECT * FROM map_features WHERE company_id = ?", c],
    crews: ["SELECT * FROM crews WHERE company_id = ?", c],
    crew_members: ["SELECT cm.* FROM crew_members cm JOIN crews cr ON cr.id = cm.crew_id WHERE cr.company_id = ?", c],
    shifts: ["SELECT * FROM shifts WHERE company_id = ?", c],
    checkins: ["SELECT * FROM checkins WHERE company_id = ?", c],
    hazards: ["SELECT * FROM hazards WHERE company_id = ?", c],
    hazard_events: ["SELECT * FROM hazard_events WHERE company_id = ?", c],
    alerts: ["SELECT * FROM alerts WHERE company_id = ?", c],
    alert_receipts: ["SELECT r.* FROM alert_receipts r JOIN alerts a ON a.id = r.alert_id WHERE a.company_id = ?", c],
    emergencies: ["SELECT * FROM emergencies WHERE company_id = ?", c],
    roll_call: ["SELECT r.* FROM roll_call r JOIN emergencies e ON e.id = r.emergency_id WHERE e.company_id = ?", c],
    checklist_templates: ["SELECT * FROM checklist_templates WHERE company_id = ?", c],
    checklist_runs: ["SELECT * FROM checklist_runs WHERE company_id = ?", c],
    readiness: ["SELECT * FROM readiness WHERE company_id = ?", c],
    talks: ["SELECT * FROM talks WHERE company_id = ?", c],
    briefings: ["SELECT * FROM briefings WHERE company_id = ?", c],
    briefing_signoffs: ["SELECT s.* FROM briefing_signoffs s JOIN briefings b ON b.id = s.briefing_id WHERE b.company_id = ?", c],
    training_assignments: ["SELECT * FROM training_assignments WHERE company_id = ?", c],
    certifications: ["SELECT * FROM certifications WHERE company_id = ?", c],
    incidents: ["SELECT * FROM incidents WHERE company_id = ?", c],
    incident_people: ["SELECT * FROM incident_people WHERE company_id = ?", c],
    incident_events: ["SELECT * FROM incident_events WHERE company_id = ?", c],
    stop_work: ["SELECT * FROM stop_work WHERE company_id = ?", c],
    announcements: ["SELECT * FROM announcements WHERE company_id = ?", c],
    documents: ["SELECT * FROM documents WHERE company_id = ?", c],
    handoffs: ["SELECT * FROM handoffs WHERE company_id = ?", c],
    audit_log: ["SELECT * FROM audit_log WHERE company_id = ?", c],
  };
  const out = { exportedAt: now(), format: "JORDAN company export v1" };
  for (const [name, [sql, ...values]] of Object.entries(tables)) out[name] = await rows(env, sql, ...values);
  await audit(env.DB, ctx, "company.exported", "company", c);
  return new Response(JSON.stringify(out, null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="jordan-company-export-${out.exportedAt.slice(0, 10)}.json"`, "Cache-Control": "no-store" },
  });
}

// ---- Weather (US National Weather Service, no key needed) ----------------------------------

const NWS = "https://api.weather.gov";
const NWS_HEADERS = { "User-Agent": "JORDAN work-zone safety app (https://app.projectjordanthomas.com)", Accept: "application/geo+json" };

export function heatIndexF(t, rh) {
  if (t < 80) return Math.round(0.5 * (t + 61 + (t - 68) * 1.2 + rh * 0.094));
  let hi = -42.379 + 2.04901523 * t + 10.14333127 * rh - 0.22475541 * t * rh - 6.83783e-3 * t * t - 5.481717e-2 * rh * rh + 1.22874e-3 * t * t * rh + 8.5282e-4 * t * rh * rh - 1.99e-6 * t * t * rh * rh;
  if (rh < 13 && t <= 112) hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
  else if (rh > 85 && t <= 87) hi += ((rh - 85) / 10) * ((87 - t) / 5);
  return Math.round(hi);
}

export function windChillF(t, mph) {
  if (t > 50 || mph <= 3) return t;
  return Math.round(35.74 + 0.6215 * t - 35.75 * mph ** 0.16 + 0.4275 * t * mph ** 0.16);
}

function mph(text) {
  const numbers = String(text ?? "").match(/\d+/g);
  return numbers ? Math.max(...numbers.map(Number)) : 0;
}

export function weatherIndicators(hours, settings) {
  const out = [];
  const add = (kind, level, at, message) => { if (!out.some((o) => o.kind === kind)) out.push({ kind, level, at, message }); };
  for (const h of hours) {
    if (h.heatIndexF >= settings.heatDangerF) add("heat", "danger", h.startTime, "Heat index near " + h.heatIndexF + "°F. Follow your heat plan: water, rest and shade, and watch each other.");
    else if (h.heatIndexF >= settings.heatCautionF) add("heat", "caution", h.startTime, "Heat index near " + h.heatIndexF + "°F. Drink water often and take shade breaks.");
    if (h.windChillF <= settings.coldF) add("cold", "caution", h.startTime, "Wind chill near " + h.windChillF + "°F. Layer up and warm up on breaks.");
    if (h.windMph >= settings.windMph) add("wind", "caution", h.startTime, "Wind up to " + h.windMph + " mph. Secure signs and devices, and check that they stay put.");
    if (/fog|smoke|haze|blowing|dust/i.test(h.shortForecast)) add("visibility", "caution", h.startTime, h.shortForecast + " expected. Drivers will see the work zone later than usual.");
    if (/thunder/i.test(h.shortForecast)) add("lightning", "caution", h.startTime, "Thunderstorms possible. JORDAN cannot see lightning strikes; follow your company's lightning plan.");
  }
  return out;
}

async function fetchWeather(env, lat, lng) {
  const get = env.WEATHER_FETCH ?? fetch;
  const request = async (target) => {
    let response;
    try { response = await get(target, { headers: NWS_HEADERS }); }
    catch { throw new Error("The weather service could not be reached. Check conditions yourself and follow your site plan."); }
    if (response.status === 404) throw new Error("Weather is only available for US locations.");
    if (!response.ok) throw new Error("The weather service answered " + response.status + ".");
    return response.json();
  };
  const where = lat.toFixed(4) + "," + lng.toFixed(4);
  const pointInfo = await request(`${NWS}/points/${where}`);
  const forecastUrl = pointInfo?.properties?.forecastHourly;
  if (!forecastUrl || !forecastUrl.startsWith(NWS + "/")) throw new Error("The weather service gave no forecast for this place.");
  const [forecast, alerts] = await Promise.all([request(forecastUrl), request(`${NWS}/alerts/active?point=${where}`)]);
  const hours = (forecast?.properties?.periods ?? []).slice(0, 12).map((p) => {
    const t = p.temperatureUnit === "C" ? Math.round(p.temperature * 9 / 5 + 32) : p.temperature;
    const rh = p.relativeHumidity?.value ?? 50;
    const wind = mph(p.windSpeed);
    return {
      startTime: p.startTime, temperatureF: t, humidity: rh, windMph: wind, windDirection: p.windDirection ?? null,
      precipitationChance: p.probabilityOfPrecipitation?.value ?? null, shortForecast: String(p.shortForecast ?? "").slice(0, 80),
      heatIndexF: heatIndexF(t, rh), windChillF: windChillF(t, wind),
    };
  });
  return {
    hours,
    alerts: (alerts?.features ?? []).map((f) => f.properties).slice(0, 10).map((a) => ({
      id: String(a.id ?? a["@id"] ?? a.headline).slice(0, 200), event: String(a.event ?? "Weather alert").slice(0, 100), severity: a.severity ?? null,
      headline: String(a.headline ?? "").slice(0, 300), startsAt: a.onset ?? a.effective ?? null, endsAt: a.ends ?? a.expires ?? null,
    })),
    source: "US National Weather Service (weather.gov)",
  };
}

async function refreshWeather(env, site, force = false) {
  const cached = await one(env, "SELECT * FROM weather WHERE jobsite_id = ?", site.id);
  if (!force && cached?.data && Date.now() - Date.parse(cached.fetched_at) < 15 * 6e4) return cached;
  if (!force && cached?.error_at && Date.now() - Date.parse(cached.error_at) < 5 * 6e4) return cached;
  try {
    const data = await fetchWeather(env, site.latitude, site.longitude);
    await run(env, "INSERT INTO weather (jobsite_id, fetched_at, data) VALUES (?, ?, ?) ON CONFLICT (jobsite_id) DO UPDATE SET fetched_at = excluded.fetched_at, data = excluded.data, error = NULL, error_at = NULL",
      site.id, now(), JSON.stringify(data));
  } catch (error) {
    await run(env, "INSERT INTO weather (jobsite_id, fetched_at, error, error_at) VALUES (?, ?, ?, ?) ON CONFLICT (jobsite_id) DO UPDATE SET error = excluded.error, error_at = excluded.error_at",
      site.id, cached?.fetched_at ?? new Date(0).toISOString(), String(error.message).slice(0, 200), now());
  }
  return one(env, "SELECT * FROM weather WHERE jobsite_id = ?", site.id);
}

function presentWeather(row, settings) {
  const data = parse(row?.data, null);
  const ageMinutes = row?.data ? Math.round((Date.now() - Date.parse(row.fetched_at)) / 6e4) : null;
  return {
    available: Boolean(data), fetchedAt: row?.data ? row.fetched_at : null, ageMinutes,
    outage: Boolean(row?.error) && (!data || ageMinutes > 30), error: row?.error ?? null,
    stale: ageMinutes !== null && ageMinutes > 60,
    hours: data?.hours ?? [], alerts: data?.alerts ?? [], indicators: data ? weatherIndicators(data.hours, settings) : [],
    source: data?.source ?? "US National Weather Service (weather.gov)",
    limits: "Forecasts and warnings come from the National Weather Service for the jobsite pin. JORDAN does not detect lightning and cannot see conditions on your site.",
  };
}

async function getWeather(url, env, ctx, jobsiteId) {
  requireCompany(ctx);
  const site = await companyRow(env.DB, ctx, "jobsites", jobsiteId, "Jobsite");
  if (site.latitude === null) return json({ weather: { available: false, error: "Add a map pin to this jobsite to see its weather." }, events: [] });
  const row = await refreshWeather(env, site, url.searchParams.get("refresh") === "1" && isSupervisor(ctx));
  const events = await rows(env, "SELECT event, severity, headline, starts_at AS startsAt, ends_at AS endsAt, created_at AS createdAt FROM weather_events WHERE company_id = ? AND jobsite_id = ? ORDER BY created_at DESC LIMIT 30",
    ctx.companyId, site.id);
  return json({ weather: presentWeather(row, await settingsFor(env, ctx.companyId)), events });
}

// ---- Feedback ---------------------------------------------------------------------------------

async function sendFeedback(request, env, ctx) {
  const input = await readJson(request);
  const feedbackId = uuid();
  const diagnostics = input.includeDiagnostics === true && input.diagnostics && typeof input.diagnostics === "object"
    ? JSON.stringify(input.diagnostics).slice(0, 4000) : null;
  await run(env, "INSERT INTO feedback (id, company_id, user_id, kind, body, diagnostics, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    feedbackId, ctx.companyId, ctx.userId, oneOf(input.kind, ["bug", "idea", "pilot", "other"], "Kind", "other"), text(input.body, 4000, { required: true, field: "Message" }), diagnostics, now());
  return json({ id: feedbackId, received: true }, 201);
}

async function listFeedback(env, ctx) {
  requireRole(ctx, ["admin"]);
  const list = await rows(env, "SELECT f.id, f.kind, f.body, f.status, f.created_at AS createdAt, u.name AS userName FROM feedback f LEFT JOIN users u ON u.id = f.user_id WHERE f.company_id = ? ORDER BY f.created_at DESC LIMIT 200", ctx.companyId);
  return json({ feedback: list });
}

// ---- Home screen additions ---------------------------------------------------------------------

export async function workdayHome(env, ctx, siteId, checkin) {
  const stamp = now();
  const soon = new Date(Date.now() + 24 * HOUR).toISOString();
  const shiftList = await rows(env, shiftSelect + "WHERE s.company_id = ? AND s.status = 'scheduled' AND s.ends_at > ? AND s.starts_at < ? ORDER BY s.starts_at LIMIT 200",
    ctx.companyId, stamp, soon);
  const presented = await presentShifts(env, ctx, shiftList);
  const myShift = presented.find((s) => s.mine && !s.myCallout) ?? null;
  const siteShift = siteId ? presented.find((s) => s.jobsiteId === siteId) ?? null : null;

  const [announcements, briefings, documents, training, changed] = await Promise.all([
    rows(env, "SELECT a.id, a.audience FROM announcements a WHERE a.company_id = ? AND a.requires_ack = 1 AND a.created_at > ? AND NOT EXISTS (SELECT 1 FROM announcement_acks k WHERE k.announcement_id = a.id AND k.user_id = ?)",
      ctx.companyId, new Date(Date.now() - 30 * 864e5).toISOString(), ctx.userId),
    rows(env, "SELECT b.id, b.title FROM briefings b WHERE b.company_id = ? AND b.given_at > ? AND b.audience LIKE ? AND NOT EXISTS (SELECT 1 FROM briefing_signoffs s WHERE s.briefing_id = b.id AND s.user_id = ?) ORDER BY b.given_at DESC",
      ctx.companyId, new Date(Date.now() - 2 * 864e5).toISOString(), '%"' + ctx.userId + '"%', ctx.userId),
    rows(env, "SELECT d.id FROM documents d WHERE d.company_id = ? AND d.active = 1 AND d.requires_ack = 1 AND NOT EXISTS (SELECT 1 FROM document_acks k WHERE k.document_id = d.id AND k.user_id = ?)" +
      (siteId ? " AND (d.jobsite_id IS NULL OR d.jobsite_id = ?)" : " AND d.jobsite_id IS NULL"), ...[ctx.companyId, ctx.userId, ...(siteId ? [siteId] : [])]),
    one(env, "SELECT COUNT(*) AS count FROM training_assignments WHERE company_id = ? AND user_id = ? AND completed_at IS NULL", ctx.companyId, ctx.userId),
    presented.filter((s) => s.needsAck).length,
  ]);

  let readiness = null;
  let stopWork = null;
  let weather = null;
  if (siteId) {
    const site = await one(env, "SELECT * FROM jobsites WHERE id = ? AND company_id = ?", siteId, ctx.companyId);
    stopWork = await one(env, "SELECT id, reason, raised_at AS raisedAt FROM stop_work WHERE company_id = ? AND jobsite_id = ? AND lifted_at IS NULL", ctx.companyId, siteId);
    if (isSupervisor(ctx)) {
      const state = await readinessState(env, ctx, site);
      readiness = { checksComplete: state.checksComplete, blockers: state.blockers, approval: state.approval, missing: state.checks.filter((c) => c.status !== "done").length };
    }
    const cached = await one(env, "SELECT * FROM weather WHERE jobsite_id = ?", siteId);
    if (cached) {
      const w = presentWeather(cached, await settingsFor(env, ctx.companyId));
      weather = { indicators: w.indicators, alerts: w.alerts, now: w.hours[0] ?? null, fetchedAt: w.fetchedAt, outage: w.outage, stale: w.stale };
    }
  }

  // End-of-shift summary once someone has checked out today.
  let endOfShift = null;
  if (!checkin) {
    const since = new Date(Date.now() - 16 * HOUR).toISOString();
    const today = await rows(env, "SELECT checked_in_at, checked_out_at FROM checkins WHERE company_id = ? AND user_id = ? AND checked_in_at >= ? AND checked_out_at IS NOT NULL", ctx.companyId, ctx.userId, since);
    if (today.length) {
      const [reports, signed, checks] = await Promise.all([
        one(env, "SELECT COUNT(*) AS count FROM hazards WHERE company_id = ? AND reporter_user_id = ? AND created_at >= ?", ctx.companyId, ctx.userId, since),
        one(env, "SELECT COUNT(*) AS count FROM briefing_signoffs s JOIN briefings b ON b.id = s.briefing_id WHERE b.company_id = ? AND s.user_id = ? AND s.signed_at >= ?", ctx.companyId, ctx.userId, since),
        one(env, "SELECT COUNT(*) AS count FROM checklist_runs WHERE company_id = ? AND user_id = ? AND completed_at >= ?", ctx.companyId, ctx.userId, since),
      ]);
      endOfShift = {
        hours: Math.round(today.reduce((n, c) => n + (Date.parse(c.checked_out_at) - Date.parse(c.checked_in_at)), 0) / 36e3) / 100,
        reports: reports.count, briefingsSigned: signed.count, checklists: checks.count,
      };
    }
  }

  return {
    myShift, siteShift,
    toAcknowledge: {
      shifts: changed, announcements: announcements.filter((a) => parse(a.audience, []).includes(ctx.userId)).length,
      briefings: briefings.length, documents: documents.length, training: training.count,
    },
    briefingToSign: briefings[0] ?? null,
    readiness, stopWork: stopWork ?? null, weather, endOfShift,
  };
}

// ---- Scheduled automations ------------------------------------------------------------------------

export async function runWorkdayAutomations(env, at = new Date()) {
  const t = at.getTime();
  const iso = (ms) => new Date(ms).toISOString();
  const summary = { missingCheckins: 0, endOfShift: 0, checklistReminders: 0, certs: 0, trainingOverdue: 0, digests: 0, weatherWarnings: 0, locationsCleared: 0 };
  const settingsCache = new Map();
  const settings = async (companyId) => {
    if (!settingsCache.has(companyId)) settingsCache.set(companyId, await settingsFor(env, companyId));
    return settingsCache.get(companyId);
  };
  const foremenFor = async (shift) => (shift.foreman_user_id ? [shift.foreman_user_id] : await supervisorsOf(env.DB, shift.company_id));

  // Missing check-ins after a shift starts.
  const started = await rows(env, shiftSelect + "WHERE s.status = 'scheduled' AND s.missing_notified_at IS NULL AND s.starts_at <= ? AND s.starts_at >= ?", iso(t - 5 * 6e4), iso(t - 6 * HOUR));
  for (const shift of started) {
    const wait = (await settings(shift.company_id)).missingCheckinMinutes;
    if (Date.parse(shift.starts_at) > t - wait * 6e4) continue;
    await run(env, "UPDATE shifts SET missing_notified_at = ? WHERE id = ?", iso(t), shift.id);
    const people = (await shiftPeople(env, [shift])).get(shift.id).working;
    if (!people.length) continue;
    const arrived = new Set((await rows(env, `SELECT user_id FROM checkins WHERE company_id = ? AND jobsite_id = ? AND checked_in_at >= ? AND user_id IN (${marks(people)})`,
      shift.company_id, shift.jobsite_id, iso(Date.parse(shift.starts_at) - 3 * HOUR), ...people)).map((r) => r.user_id));
    const missing = people.filter((u) => !arrived.has(u));
    if (!missing.length) continue;
    summary.missingCheckins += 1;
    const nameMap = await names(env, missing);
    await notify(env, shift.company_id, await foremenFor(shift), {
      kind: "checkin.missing", title: missing.length + " not checked in at " + shift.jobsite_name,
      body: "Shift started " + wait + " minutes ago. Not checked in: " + missing.map((u) => nameMap.get(u)).join(", ").slice(0, 300) + ". Reach them by phone or radio.",
      link: "/sites/" + shift.jobsite_id + "/roster",
    });
  }

  // End-of-shift accountability: who is still checked in 30 minutes after the end.
  const ended = await rows(env, shiftSelect + "WHERE s.status = 'scheduled' AND s.end_notified_at IS NULL AND s.ends_at <= ? AND s.ends_at >= ?", iso(t - 30 * 6e4), iso(t - 6 * HOUR));
  for (const shift of ended) {
    await run(env, "UPDATE shifts SET end_notified_at = ? WHERE id = ?", iso(t), shift.id);
    const people = (await shiftPeople(env, [shift])).get(shift.id).working;
    if (!people.length) continue;
    const still = (await rows(env, `SELECT user_id FROM checkins WHERE company_id = ? AND jobsite_id = ? AND checked_out_at IS NULL AND user_id IN (${marks(people)})`,
      shift.company_id, shift.jobsite_id, ...people)).map((r) => r.user_id);
    if (!still.length) continue;
    summary.endOfShift += 1;
    const nameMap = await names(env, still);
    await notify(env, shift.company_id, await foremenFor(shift), {
      kind: "shift.unaccounted", title: still.length + " still checked in at " + shift.jobsite_name,
      body: "The shift ended 30 minutes ago. Still checked in: " + still.map((u) => nameMap.get(u)).join(", ").slice(0, 300) + ". Confirm everyone is off the site.",
      link: "/sites/" + shift.jobsite_id + "/roster",
    });
    await notify(env, shift.company_id, still, { kind: "reminder.checkout", title: "Check out of " + shift.jobsite_name, body: "Your shift ended. Check out in JORDAN so your foreman knows you are off the site.", link: "/home" });
  }

  // Required checklists not done within the hour before a shift.
  const upcoming = await rows(env, shiftSelect + "WHERE s.status = 'scheduled' AND s.starts_at > ? AND s.starts_at <= ?", iso(t), iso(t + HOUR));
  for (const shift of upcoming) {
    if (!(await mark(env, "ready:" + shift.id))) continue;
    const required = await rows(env, "SELECT family_id, name FROM checklist_templates WHERE company_id = ? AND active = 1 AND required_daily = 1", shift.company_id);
    if (!required.length) continue;
    const done = new Set((await rows(env, "SELECT t.family_id FROM checklist_runs r JOIN checklist_templates t ON t.id = r.template_id WHERE r.company_id = ? AND r.jobsite_id = ? AND r.completed_at >= ?",
      shift.company_id, shift.jobsite_id, iso(Date.parse(shift.starts_at) - 3 * HOUR))).map((r) => r.family_id));
    const missing = required.filter((r) => !done.has(r.family_id));
    if (!missing.length) continue;
    summary.checklistReminders += 1;
    await notify(env, shift.company_id, await foremenFor(shift), {
      kind: "reminder.checklist", title: "Checklists due at " + shift.jobsite_name,
      body: "Not done yet for the next shift: " + missing.map((m) => m.name).join(", ") + ".", link: "/sites/" + shift.jobsite_id + "/readiness",
    });
  }

  // Certifications expiring in 30 days, and expired.
  const today = iso(t).slice(0, 10);
  const in30 = iso(t + 30 * 864e5).slice(0, 10);
  const certs = await rows(env, "SELECT c.id, c.company_id, c.user_id, c.name, c.expires_on, u.name AS holder FROM certifications c JOIN users u ON u.id = c.user_id WHERE c.expires_on IS NOT NULL AND c.expires_on <= ?", in30);
  for (const c of certs) {
    const expired = c.expires_on < today;
    if (!(await mark(env, "cert:" + c.id + ":" + c.expires_on + ":" + (expired ? "expired" : "soon")))) continue;
    summary.certs += 1;
    await notify(env, c.company_id, [c.user_id, ...(await supervisorsOf(env.DB, c.company_id))], {
      kind: "cert.expiring", title: c.holder + ": " + c.name + (expired ? " has expired" : " expires " + c.expires_on),
      body: expired ? "Renew it before this work is assigned again." : "Plan the renewal now.", link: "/training",
    });
  }

  // Overdue training, once per assignment.
  const overdue = await rows(env, "SELECT a.id, a.company_id, a.user_id, a.assigned_by, t.title FROM training_assignments a JOIN talks t ON t.id = a.talk_id WHERE a.completed_at IS NULL AND a.due_at IS NOT NULL AND a.due_at < ?", iso(t));
  for (const a of overdue) {
    if (!(await mark(env, "training:" + a.id))) continue;
    summary.trainingOverdue += 1;
    await notify(env, a.company_id, [a.user_id, a.assigned_by], { kind: "training.overdue", title: "Training overdue: " + a.title, body: "This training passed its due date.", link: "/training" });
  }

  // Weekly summary for admins, Monday after 12:00 UTC.
  if (at.getUTCDay() === 1 && at.getUTCHours() >= 12) {
    const week = iso(t).slice(0, 10);
    const companies = await rows(env, "SELECT id, settings FROM companies");
    for (const c of companies) {
      if (!companySettings(c.settings).weeklySummary || !(await mark(env, "digest:" + c.id + ":" + week))) continue;
      const since = iso(t - 7 * 864e5);
      const [h, i, o, r] = await Promise.all([
        one(env, "SELECT COUNT(*) AS n, SUM(near_miss) AS near FROM hazards WHERE company_id = ? AND created_at >= ?", c.id, since),
        one(env, "SELECT COUNT(*) AS n FROM incidents WHERE company_id = ? AND created_at >= ?", c.id, since),
        one(env, "SELECT COUNT(*) AS n FROM hazards WHERE company_id = ? AND due_at < ? AND status IN ('open', 'acknowledged', 'in_progress')", c.id, iso(t)),
        one(env, "SELECT COUNT(*) AS n, SUM(result = 'fail') AS failed FROM checklist_runs WHERE company_id = ? AND completed_at >= ?", c.id, since),
      ]);
      const admins = (await rows(env, "SELECT user_id FROM memberships WHERE company_id = ? AND status = 'active' AND role = 'admin'", c.id)).map((x) => x.user_id);
      summary.digests += 1;
      await notify(env, c.id, admins, {
        kind: "digest.weekly", title: "JORDAN weekly summary",
        body: `Last 7 days: ${h.n} hazard reports (${h.near ?? 0} near misses), ${i.n} incidents, ${r.n} checklists (${r.failed ?? 0} failed). ${o.n} corrective actions are past deadline.`,
        link: "/insights",
      });
      // By email too, when email is set up.
      if (messagingStatus(env).email) {
        for (const admin of await rows(env, "SELECT u.email, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? AND m.status = 'active' AND m.role = 'admin'", c.id)) {
          await sendEmail(env, { to: admin.email, subject: "JORDAN weekly summary: " + c.name,
            text: `Hi ${admin.name},\n\nLast 7 days at ${c.name}: ${h.n} hazard reports (${h.near ?? 0} near misses), ${i.n} incidents, ${r.n} checklists (${r.failed ?? 0} failed). ${o.n} corrective actions are past deadline.\n\nOpen Insights: ${appOrigin(env)}/#/insights\n\nYou get this because weekly summaries are on in Company settings.` });
        }
      }
    }
  }

  // Location retention: clear check-in and roll-call coordinates after the company's limit.
  for (const c of await rows(env, "SELECT id, settings FROM companies")) {
    const days = companySettings(c.settings).locationRetentionDays;
    const cutoff = iso(t - days * 864e5);
    const cleared = await run(env, "UPDATE checkins SET latitude = NULL, longitude = NULL, accuracy = NULL WHERE company_id = ? AND checked_in_at < ? AND latitude IS NOT NULL", c.id, cutoff);
    await run(env, "UPDATE roll_call SET latitude = NULL, longitude = NULL, accuracy = NULL WHERE latitude IS NOT NULL AND updated_at < ? AND emergency_id IN (SELECT id FROM emergencies WHERE company_id = ? AND closed_at IS NOT NULL)", cutoff, c.id);
    summary.locationsCleared += cleared.meta.changes;
  }

  // Weather: refresh jobsites people are working at, and pass on severe warnings.
  if (env.WEATHER !== "off") {
    const busy = await rows(env,
      "SELECT DISTINCT j.* FROM jobsites j WHERE j.status = 'active' AND j.latitude IS NOT NULL AND (" +
      "EXISTS (SELECT 1 FROM checkins c WHERE c.jobsite_id = j.id AND c.checked_out_at IS NULL) OR " +
      "EXISTS (SELECT 1 FROM shifts s WHERE s.jobsite_id = j.id AND s.status = 'scheduled' AND s.starts_at < ? AND s.ends_at > ?)) LIMIT 25",
      iso(t + 12 * HOUR), iso(t));
    for (const site of busy) {
      const row = await refreshWeather(env, site);
      const data = parse(row?.data, null);
      for (const alert of data?.alerts ?? []) {
        if (!["Severe", "Extreme"].includes(alert.severity)) continue;
        const inserted = await run(env, "INSERT OR IGNORE INTO weather_events (id, company_id, jobsite_id, source_id, event, severity, headline, starts_at, ends_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          uuid(), site.company_id, site.id, alert.id, alert.event, alert.severity, alert.headline, alert.startsAt, alert.endsAt, iso(t));
        if (!inserted.meta.changes) continue;
        summary.weatherWarnings += 1;
        const fakeCtx = { companyId: site.company_id, userId: null };
        const audience = [...await audienceFor(env.DB, fakeCtx, { crew_id: null, jobsite_id: site.id }), ...await supervisorsOf(env.DB, site.company_id)];
        await notify(env, site.company_id, audience, {
          kind: "weather.warning", title: alert.event + " for " + site.name, body: (alert.headline || "Check the weather screen.") + " Supervisors decide whether work stops.",
          link: "/sites/" + site.id + "/weather",
        });
      }
    }
  }
  return summary;
}

// ---- Router -------------------------------------------------------------------------------------

export async function handleWorkday(request, env, url, ctx, path, method) {
  let m;
  const r = (pattern) => (m = path.match(pattern));
  const get = method === "GET";
  const post = method === "POST";
  const put = method === "PUT";

  if (path === "/company/settings" && get) { requireCompany(ctx); const settings = await settingsFor(env, ctx.companyId); return json({ settings, jurisdiction: jurisdictionInfo(settings.jurisdiction), states: US_STATES }); }
  if (path === "/company/settings" && put) return saveSettings(request, env, ctx);
  if (path === "/company/invitations" && get) return listInvitations(env, ctx);
  if (path === "/company/invitations" && post) return createInvitations(request, env, ctx);
  if (r(/^\/company\/invitations\/([^/]+)$/) && method === "DELETE") return deleteInvitation(env, ctx, m[1]);
  if (path === "/company/audit" && get) return auditLog(url, env, ctx);
  if (path === "/company/export" && get) return companyExport(env, ctx);
  if (path === "/me/notification-settings" && get) return getPrefs(env, ctx);
  if (path === "/me/notification-settings" && put) return savePrefs(request, env, ctx);
  if (path === "/me/availability" && put) return saveAvailability(request, env, ctx);
  if (path === "/availability" && get) return listAvailability(url, env, ctx);
  if (path === "/me/attendance" && get) return json({ attendance: await attendanceHistory(url, env, { ...ctx, role: "worker" }) });

  if (path === "/shifts" && get) return listShifts(url, env, ctx);
  if (path === "/shifts" && post) return createShifts(request, env, ctx);
  if (path === "/shifts/copy" && post) return copyShifts(request, env, ctx);
  if (r(/^\/shifts\/([^/]+)$/) && put) return updateShift(request, env, ctx, m[1]);
  if (r(/^\/shifts\/([^/]+)\/cancel$/) && post) return cancelShift(env, ctx, m[1]);
  if (r(/^\/shifts\/([^/]+)\/ack$/) && post) return ackShift(env, ctx, m[1]);
  if (r(/^\/shifts\/([^/]+)\/callout$/) && post) return reportCallout(request, env, ctx, m[1]);
  if (r(/^\/shifts\/([^/]+)\/people$/) && post) return addToShift(request, env, ctx, m[1]);
  if (r(/^\/callouts\/([^/]+)\/replace$/) && post) return assignReplacement(request, env, ctx, m[1]);

  if (path === "/checklists/templates" && get) return listTemplates(url, env, ctx);
  if (path === "/checklists/templates" && post) return saveTemplate(request, env, ctx);
  if (r(/^\/checklists\/templates\/([^/]+)$/)) {
    if (get) return getTemplate(env, ctx, m[1]);
    if (put) return saveTemplate(request, env, ctx, m[1]);
  }
  if (r(/^\/checklists\/families\/([^/]+)\/archive$/) && post) return archiveTemplate(env, ctx, m[1]);
  if (path === "/checklists/runs" && get) return listRuns(url, env, ctx);
  if (path === "/checklists/runs" && post) return submitRun(request, env, ctx);
  if (r(/^\/checklists\/runs\/([^/]+)$/) && get) return getRun(env, ctx, m[1]);
  if (r(/^\/checklists\/runs\/([^/]+)\/approval$/) && post) return approveRun(request, env, ctx, m[1]);

  if (r(/^\/jobsites\/([^/]+)\/readiness$/)) {
    if (get) return getReadiness(env, ctx, m[1]);
    if (post) return approveReadiness(request, env, ctx, m[1]);
  }
  if (r(/^\/jobsites\/([^/]+)\/features$/)) {
    if (get) return listFeatures(env, ctx, m[1]);
    if (post) return saveFeature(request, env, ctx, m[1]);
  }
  if (r(/^\/jobsites\/([^/]+)\/features\/([^/]+)$/) && method === "DELETE") return deleteFeature(env, ctx, m[1], m[2]);
  if (r(/^\/jobsites\/([^/]+)\/duplicate$/) && post) return duplicateJobsite(request, env, ctx, m[1]);
  if (r(/^\/jobsites\/([^/]+)\/history$/) && get) return jobsiteHistory(env, ctx, m[1]);
  if (r(/^\/jobsites\/([^/]+)\/handoffs$/)) {
    if (get) return listHandoffs(env, ctx, m[1]);
    if (post) return createHandoff(request, env, ctx, m[1]);
  }
  if (r(/^\/jobsites\/([^/]+)\/weather$/) && get) return getWeather(url, env, ctx, m[1]);

  if (path === "/talks" && get) return listTalks(env, ctx);
  if (path === "/talks" && post) return saveTalk(request, env, ctx);
  if (r(/^\/talks\/([^/]+)$/) && put) return saveTalk(request, env, ctx, m[1]);
  if (path === "/briefings" && get) return listBriefings(url, env, ctx);
  if (path === "/briefings" && post) return createBriefing(request, env, ctx);
  if (r(/^\/briefings\/([^/]+)$/) && get) return getBriefing(env, ctx, m[1]);
  if (r(/^\/briefings\/([^/]+)\/sign$/) && post) return signBriefing(request, env, ctx, m[1]);
  if (path === "/training" && get) return myTraining(env, ctx);
  if (path === "/training/overview" && get) return trainingOverview(env, ctx);
  if (path === "/training/assign" && post) return assignTraining(request, env, ctx);
  if (r(/^\/training\/([^/]+)\/complete$/) && post) return completeTraining(request, env, ctx, m[1]);
  if (path === "/certifications" && post) return saveCertification(request, env, ctx);
  if (r(/^\/certifications\/([^/]+)$/) && post) return saveCertification(request, env, ctx, m[1]);

  if (path === "/incidents" && get) return listIncidents(url, env, ctx);
  if (path === "/incidents" && post) return createIncident(request, env, ctx);
  if (r(/^\/incidents\/([^/]+)$/)) {
    if (get) return getIncident(env, ctx, m[1]);
    if (post) return updateIncident(request, env, ctx, m[1]);
  }

  if (path === "/stop-work" && get) return listStopWork(url, env, ctx);
  if (path === "/stop-work" && post) return raiseStopWork(request, env, ctx);
  if (r(/^\/stop-work\/([^/]+)$/) && get) return getStopWork(env, ctx, m[1]);
  if (r(/^\/stop-work\/([^/]+)\/lift$/) && post) return liftStopWork(request, env, ctx, m[1]);

  if (r(/^\/emergencies\/([^/]+)\/command$/) && post) return takeCommand(env, ctx, m[1]);
  if (r(/^\/emergencies\/([^/]+)\/timeline$/) && get) return emergencyTimeline(env, ctx, m[1]);
  if (r(/^\/hazards\/([^/]+)\/escalate$/) && post) return escalateHazard(request, env, ctx, m[1]);

  if (path === "/announcements" && get) return listAnnouncements(env, ctx);
  if (path === "/announcements" && post) return createAnnouncement(request, env, ctx);
  if (r(/^\/announcements\/([^/]+)\/ack$/) && post) return ackAnnouncement(env, ctx, m[1]);
  if (r(/^\/announcements\/([^/]+)\/receipts$/) && get) return announcementReceipts(env, ctx, m[1]);
  if (path === "/documents" && get) return listDocuments(url, env, ctx);
  if (path === "/documents" && post) return saveDocument(request, env, ctx);
  if (r(/^\/documents\/([^/]+)$/) && put) return saveDocument(request, env, ctx, m[1]);
  if (r(/^\/documents\/([^/]+)\/ack$/) && post) return ackDocument(env, ctx, m[1]);

  if (path === "/analytics" && get) return analytics(url, env, ctx);
  if (r(/^\/exports\/(hazards|attendance|checklists|training|incidents|alerts)\.csv$/) && get) return exportCsv(url, env, ctx, m[1]);
  if (path === "/feedback" && post) return sendFeedback(request, env, ctx);
  if (path === "/feedback" && get) return listFeedback(env, ctx);
  return null;
}
