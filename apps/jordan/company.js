// JORDAN app, company platform screens.
//
// Two-step sign-in, company setup and structure, contractors and custom
// roles, QR check-in, emergency contacts by shift, location sharing while
// on shift, knowledge checks, corrective-action dependencies, search,
// moderation, integrations, support and the service status page.
// Same rules as everywhere else: no "you are safe" status, and nothing here
// replaces traffic control, barriers or site procedures.

import { api } from "./api.js";
import { h, field, input, select, check, row, badge, empty, message, toast, submitter, when, ago, qrSvg, currentPosition } from "./ui.js";
import { t, getLanguage } from "./i18n.js";

let on, go, render, paint, screen, state, isSupervisor, jobsiteOptions;

const hint = (text) => h("p", { class: "muted" }, text);
const section = (title, ...children) => [h("h2", {}, title), ...children];
const errorBox = () => h("div", { "aria-live": "polite" });
const isAdmin = () => state.me?.role === "admin";
const act = (status, fn) => async () => {
  status.replaceChildren();
  try { await fn(); } catch (error) { status.replaceChildren(message("error", error.message)); }
};
const minutesToTime = (m) => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
const timeToMinutes = (v) => { const [a, b] = String(v || "0:0").split(":").map(Number); return a * 60 + (b || 0); };
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const UNIT_KINDS = [["region", "Region"], ["office", "Office"], ["division", "Division"], ["department", "Department"]];
const WORKER_TYPES = [["employee", "Employee"], ["contractor", "Contractor"], ["temporary", "Temporary"], ["seasonal", "Seasonal"]];
const REASONS = [["harassment", "Harassment or threats"], ["personal_information", "Personal information"], ["false", "False or misleading"], ["offensive", "Offensive language"], ["other", "Something else"]];
const DIRECTIONS = [["", "Not set"], ["northbound", "Northbound"], ["southbound", "Southbound"], ["eastbound", "Eastbound"], ["westbound", "Westbound"], ["inner_loop", "Inner loop"], ["outer_loop", "Outer loop"], ["both", "Both directions"]];

export function registerCompany(app) {
  ({ on, go, render, paint, screen, state, isSupervisor, jobsiteOptions } = app);

  on(/^\/signin\/code$/, signInCode);
  on(/^\/status$/, statusScreen);
  on(/^\/me\/security$/, securityScreen);
  on(/^\/company\/setup$/, setupScreen);
  on(/^\/company\/profile$/, profileScreen);
  on(/^\/company\/structure$/, structureScreen);
  on(/^\/company\/contractors$/, contractorsScreen);
  on(/^\/company\/roles$/, rolesScreen);
  on(/^\/company\/roles\/(new|[a-f0-9-]{36})$/, roleScreen);
  on(/^\/company\/people$/, peopleScreen);
  on(/^\/company\/people\/([a-f0-9-]{36})$/, personScreen);
  on(/^\/company\/contacts$/, contactsScreen);
  on(/^\/company\/health$/, healthScreen);
  on(/^\/company\/support-access$/, supportAccessScreen);
  on(/^\/check-in$/, codeCheckIn);
  on(/^\/sites\/([a-f0-9-]{36})\/qr$/, siteQr);
  on(/^\/sites\/([a-f0-9-]{36})\/roadway$/, roadwayScreen);
  on(/^\/sites\/([a-f0-9-]{36})\/zone-activity$/, zoneActivityScreen);
  on(/^\/talks\/([a-f0-9-]{36})\/quiz$/, takeQuiz);
  on(/^\/talks\/([a-f0-9-]{36})\/quiz\/edit$/, editQuiz);
  on(/^\/report-content$/, reportContentScreen);
  on(/^\/search$/, searchScreen);
  on(/^\/moderation$/, moderationScreen);
  on(/^\/integrations$/, integrationsScreen);
  on(/^\/integrations\/webhooks\/([a-f0-9-]{36})$/, webhookScreen);
  on(/^\/support$/, supportScreen);
  on(/^\/support\/([a-f0-9-]{36})$/, ticketScreen);
  on(/^\/platform$/, platformScreen);
  on(/^\/platform\/companies\/([a-f0-9-]{36})$/, platformCompany);
  on(/^\/platform\/tickets\/([a-f0-9-]{36})$/, platformTicket);
}

// ---- Sign-in second step ----------------------------------------------------------

// Called by the sign-in form. Returns true when a code is still needed.
export function needsSecondStep(result) {
  if (!result?.mfaRequired) return false;
  try { sessionStorage.setItem("jordan.mfaChallenge", result.challenge); } catch {}
  go("/signin/code");
  return true;
}

function signInCode() {
  let challenge = null;
  try { challenge = sessionStorage.getItem("jordan.mfaChallenge"); } catch {}
  if (!challenge) return go("/signin");
  const form = h("form", { class: "plate" },
    field(t("Code from your authenticator app"), input("code", { required: true, inputmode: "numeric", autocomplete: "one-time-code", maxlength: 12, autofocus: true }),
      t("Lost your phone? Enter one of your recovery codes instead.")),
    h("button", { class: "btn block big", type: "submit" }, t("Continue")));
  submitter(form, async (d) => {
    const result = await api.post("/auth/mfa", { challenge, code: d.code });
    try { sessionStorage.removeItem("jordan.mfaChallenge"); } catch {}
    const { session } = await import("./api.js");
    session.set(result.token);
    state.me = null;
    go("/home");
  });
  paint(screen({ title: t("Two-step sign-in"), back: "/signin", tabs: false }, form));
}

// ---- Security -------------------------------------------------------------------------

async function securityScreen(params) {
  const s = await api.get("/me/security");
  const status = errorBox();
  const parts = [];
  const lock = window.JORDAN_LOCK;
  if (s.mfaEnabled) {
    parts.push(h("div", { class: "guide" }, h("p", { class: "sign-title" }, t("Two-step sign-in is on")),
      h("p", { class: "muted", style: "margin:0" }, t("On since {time}. {n} recovery codes left.", { time: when(s.mfaEnabledAt), n: s.recoveryCodesLeft }))));
    const regen = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("New recovery codes")),
      field(t("Code from your authenticator app"), input("code", { required: true, inputmode: "numeric", autocomplete: "one-time-code" })),
      h("button", { class: "btn plain", type: "submit" }, t("Make new codes")));
    submitter(regen, async (d) => showCodes((await api.post("/me/mfa/recovery-codes", d)).recoveryCodes));
    const off = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("Turn off two-step sign-in")),
      field(t("Password"), input("password", { type: "password", required: true, autocomplete: "current-password" })),
      field(t("Code from your authenticator app"), input("code", { required: true, inputmode: "numeric", autocomplete: "one-time-code" })),
      h("button", { class: "btn ghost", type: "submit", style: "color:var(--plate-ink)" }, t("Turn off")));
    submitter(off, async (d) => { await api.post("/me/mfa/disable", d); toast(t("Two-step sign-in is off.")); render(); });
    parts.push(regen, off);
  } else {
    const start = h("button", { class: "btn block", type: "button", onClick: act(status, async () => {
      const setup = await api.post("/me/mfa/setup");
      const confirm = h("form", { class: "plate" },
        h("p", { class: "sign-title" }, t("1. Add JORDAN to your authenticator app")),
        hint(t("Scan this with Google Authenticator, Microsoft Authenticator, 1Password or a similar app.")),
        h("div", { class: "qr" }, qrSvg(setup.otpauthUrl)),
        hint(t("Can't scan? Type this key instead:")), h("p", { class: "code-text" }, setup.secret.replace(/(.{4})/g, "$1 ").trim()),
        h("p", { class: "sign-title" }, t("2. Enter the 6-digit code it shows")),
        field(t("Code"), input("code", { required: true, inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6 })),
        h("button", { class: "btn block", type: "submit" }, t("Turn on")));
      submitter(confirm, async (d) => showCodes((await api.post("/me/mfa/enable", d)).recoveryCodes, true));
      start.replaceWith(confirm);
    }) }, t("Set up two-step sign-in"));
    parts.push(h("div", { class: "plate" }, h("p", { class: "sign-title" }, t("Two-step sign-in is off")),
      hint(t("With it on, signing in needs your password and a code from an app on your phone. Admins should turn it on.")), start));
  }
  if (lock?.available) {
    parts.push(...section(t("App lock"), h("div", { class: "plate" },
      hint(t("Ask for Face ID, fingerprint or your phone passcode when JORDAN opens. Emergency alerts still show on the lock screen if push is on.")),
      check("lock", t("Lock JORDAN with {kind}", { kind: lock.kind || t("biometrics") }), lock.enabled()),
    )));
    parts.at(-1).querySelector("input").addEventListener("change", async (e) => {
      try { await lock.setEnabled(e.target.checked); toast(e.target.checked ? t("App lock is on.") : t("App lock is off.")); } catch (error) { e.target.checked = !e.target.checked; status.replaceChildren(message("error", error.message)); }
    });
  }
  if (!s.encrypted) parts.push(hint(t("Note for setup: the service does not have an encryption key for authenticator secrets yet.")));
  paint(screen({ title: t("Security"), back: "/me" }, status, parts));

  function showCodes(codes, fresh = false) {
    paint(screen({ title: t("Recovery codes"), back: "/me/security" },
      h("div", { class: "warning-sign" }, h("p", { class: "sign-title" }, t("Save these now")),
        h("p", { style: "margin:0" }, t("Each code works once if you lose your phone. JORDAN shows them only this time."))),
      h("ol", { class: "plate code-list" }, codes.map((c) => h("li", { class: "code-text" }, c.slice(0, 5) + "-" + c.slice(5)))),
      h("button", { class: "btn plain block", type: "button", onClick: async () => { try { await navigator.clipboard.writeText(codes.join("\n")); toast(t("Copied.")); } catch { toast(t("Copy did not work. Write them down.")); } } }, t("Copy codes")),
      h("a", { class: "btn block", href: "#/me/security", style: "margin-top:10px" }, fresh ? t("I saved them") : t("Done"))));
  }
}

// ---- Company setup and profile -----------------------------------------------------------

async function setupScreen() {
  if (!isAdmin()) return go("/work");
  const { steps, completedAt } = await api.get("/company/setup");
  const done = steps.filter((s) => s.done).length;
  const status = errorBox();
  paint(screen({ title: t("Set up your company"), back: "/work", lead: t("{a} of {b} done. You can come back to this any time.", { a: done, b: steps.length }) },
    h("div", { class: "list" }, steps.map((s, i) => row({
      title: (i + 1) + ". " + t(s.label), detail: s.done ? t("Done") : t("Not done yet"), href: "#" + s.link,
      icon: s.done ? { class: "status", text: "✓" } : { class: "sev-warning", text: String(i + 1) },
    }))),
    status,
    completedAt ? hint(t("Setup finished {time}.", { time: when(completedAt) }))
      : h("button", { class: "btn block", type: "button", style: "margin-top:14px", onClick: act(status, async () => { await api.post("/company/setup/complete"); toast(t("Setup marked finished.")); go("/work"); }) }, t("Finish setup")),
    hint(t("Setting up JORDAN does not replace your traffic control plans, barriers or emergency procedures."))));
}

async function profileScreen() {
  if (!isAdmin()) return go("/work");
  const { profile: p } = await api.get("/company/profile");
  let logo = p.logo ?? null;
  const preview = h("div", { class: "logo-preview" }, logo ? h("img", { src: logo, alt: t("Company logo"), height: 48 }) : null);
  const file = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp" });
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    if (!f) return;
    if (f.size > 40000) { toast(t("Use an image under 40 KB.")); file.value = ""; return; }
    logo = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(f); });
    preview.replaceChildren(h("img", { src: logo, alt: t("Company logo"), height: 48 }));
  });
  const form = h("form", { class: "plate" },
    field(t("Company name"), input("name", { required: true, maxlength: 120, value: p.name })),
    field(t("Legal name"), input("legalName", { maxlength: 160, value: p.legalName ?? "" })),
    h("div", { class: "grid-2" }, field(t("Main phone"), input("phone", { type: "tel", maxlength: 40, value: p.phone ?? "" })), field(t("Website"), input("website", { type: "url", maxlength: 200, value: p.website ?? "", placeholder: "https://" }))),
    field(t("Office address"), h("textarea", { name: "address", maxlength: 300 }, p.address ?? "")),
    field(t("Brand color"), input("brandColor", { type: "color", value: p.brandColor || "#0b56c4" }), t("Used on your company's printouts. Safety colors in the app do not change.")),
    field(t("Logo"), file, t("PNG, JPEG or WebP, under 40 KB.")), preview,
    logo ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: () => { logo = null; preview.replaceChildren(); } }, t("Remove logo")) : null,
    h("button", { class: "btn block", type: "submit" }, t("Save")));
  submitter(form, async (d) => { await api.put("/company/profile", { ...d, logo }); toast(t("Saved.")); go("/company/setup"); });
  paint(screen({ title: t("Company details"), back: "/company/setup" }, form));
}

// ---- Regions, offices, departments -----------------------------------------------------------

async function structureScreen() {
  if (!isSupervisor()) return go("/work");
  const { units } = await api.get("/org-units");
  const status = errorBox();
  const byParent = (parentId) => units.filter((u) => (u.parentId ?? null) === parentId);
  const tree = (parentId, depth) => byParent(parentId).flatMap((u) => [
    h("div", { class: "row no-icon", style: "padding-left:" + (14 + depth * 18) + "px" },
      h("span", {}, h("strong", {}, u.name), h("small", {}, t(UNIT_KINDS.find((k) => k[0] === u.kind)?.[1] ?? u.kind) + (u.jobsites != null ? " · " + t("{n} jobsites", { n: u.jobsites }) : ""))),
      isAdmin() ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { await api.del("/org-units/" + u.id); render(); }) }, t("Remove")) : h("span")),
    ...tree(u.id, depth + 1),
  ]);
  const form = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("Add")),
    h("div", { class: "grid-2" }, field(t("Kind"), select("kind", UNIT_KINDS.map(([k, l]) => [k, t(l)]), "region")), field(t("Name"), input("name", { required: true, maxlength: 100 }))),
    field(t("Inside"), select("parentId", [["", t("Top level")], ...units.map((u) => [u.id, u.name])], "")),
    h("button", { class: "btn plain", type: "submit" }, t("Add")));
  submitter(form, async (d) => { await api.post("/org-units", d); render(); });
  paint(screen({ title: t("Regions and departments"), back: "/work", lead: t("Group jobsites and people so Insights and Safety operations can be filtered by region.") },
    units.length ? h("div", { class: "list" }, tree(null, 0)) : empty(t("Nothing added yet.")), status,
    isAdmin() ? form : null,
    hint(t("Put a jobsite in a region from the jobsite's Roadway details. Put a person in a department from People."))));
}

// ---- Contractors ----------------------------------------------------------------------------

async function contractorsScreen() {
  if (!isSupervisor()) return go("/work");
  const { contractors } = await api.get("/contractors");
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const status = errorBox();
  const form = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("Add a contractor")),
    field(t("Company name"), input("name", { required: true, maxlength: 120 })),
    h("div", { class: "grid-2" }, field(t("Contact"), input("contactName", { maxlength: 80 })), field(t("Phone"), input("contactPhone", { type: "tel", maxlength: 40 }))),
    field(t("Email"), input("contactEmail", { type: "email", maxlength: 254 })),
    field(t("Insurance expires"), input("insuranceExpiresOn", { type: "date" }), t("Admins hear 30 days before it expires.")),
    field(t("Notes"), h("textarea", { name: "notes", maxlength: 1000 })),
    h("button", { class: "btn plain", type: "submit" }, t("Add")));
  submitter(form, async (d) => { await api.post("/contractors", d); toast(t("Added.")); render(); });
  paint(screen({ title: t("Contractors and subcontractors"), back: "/work" },
    contractors.length ? h("div", { class: "list" }, contractors.map((c) => row({
      title: c.name,
      detail: [c.contactName, c.contactPhone, t("{n} people", { n: c.people }), c.insuranceExpiresOn ? t("Insurance to {d}", { d: c.insuranceExpiresOn }) : null, c.active ? null : t("Inactive")].filter(Boolean).join(" · "),
      icon: c.insuranceExpiresOn && c.insuranceExpiresOn < today ? { class: "sev-critical", text: t("Expired") } : c.insuranceExpiresOn && c.insuranceExpiresOn < soon ? { class: "sev-warning", text: t("Soon") } : null,
      badge: isAdmin() ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { await api.put("/contractors/" + c.id, { ...c, active: !c.active }); render(); }) }, c.active ? t("Mark inactive") : t("Mark active")) : null,
    }))) : empty(t("No contractors yet.")),
    status, isAdmin() ? form : null,
    hint(t("Link people to a contractor from People. Their reports and check-ins then show which company they work for."))));
}

// ---- Custom roles -----------------------------------------------------------------------------

async function rolesScreen() {
  if (!isSupervisor()) return go("/work");
  const { roles } = await api.get("/custom-roles");
  paint(screen({ title: t("Roles and permissions"), back: "/work", lead: t("Every person has a base role: worker, foreman or admin. A custom role adds a few named permissions on top, like sending alerts.") },
    isAdmin() ? h("a", { class: "btn block", href: "#/company/roles/new", style: "margin-bottom:14px" }, t("New role")) : null,
    roles.length ? h("div", { class: "list" }, roles.map((r) => row({ title: r.name, detail: t(r.baseRole) + " · " + t("{n} permissions", { n: r.permissions.length }) + " · " + t("{n} people", { n: r.people }), href: isAdmin() ? "#/company/roles/" + r.id : null }))) : empty(t("No custom roles. Base roles work on their own.")),
    hint(t("Safety actions everyone has, like reporting hazards, stopping work and answering roll call, can never be taken away."))));
}

async function roleScreen(roleId) {
  if (!isAdmin()) return go("/company/roles");
  const { roles, permissions } = await api.get("/custom-roles");
  const r = roleId === "new" ? { name: "", baseRole: "worker", permissions: [] } : roles.find((x) => x.id === roleId);
  if (!r) return go("/company/roles");
  const status = errorBox();
  const form = h("form", { class: "plate" },
    field(t("Name"), input("name", { required: true, maxlength: 60, value: r.name, placeholder: t("Example: Flagger lead") })),
    field(t("Base role"), select("baseRole", [["worker", t("worker")], ["foreman", t("foreman")], ["admin", t("admin")]], r.baseRole)),
    h("p", { class: "sign-title" }, t("Extra permissions")),
    h("div", { class: "stack" }, Object.entries(permissions).map(([key, label]) => check("perm:" + key, t(label), r.permissions.includes(key)))),
    h("button", { class: "btn block", type: "submit" }, t("Save role")),
    roleId !== "new" ? h("button", { class: "btn ghost block", type: "button", style: "margin-top:10px;color:var(--plate-ink)", onClick: act(status, async () => { await api.del("/custom-roles/" + roleId); go("/company/roles"); }) }, t("Delete role")) : null,
    status);
  submitter(form, async (d) => {
    const body = { name: d.name, baseRole: d.baseRole, permissions: Object.keys(d).filter((k) => k.startsWith("perm:") && d[k]).map((k) => k.slice(5)) };
    roleId === "new" ? await api.post("/custom-roles", body) : await api.put("/custom-roles/" + roleId, body);
    toast(t("Saved.")); go("/company/roles");
  });
  paint(screen({ title: roleId === "new" ? t("New role") : r.name, back: "/company/roles" }, form));
}

// ---- People: department, contractor, role, temporary access -----------------------------------------

async function peopleScreen() {
  if (!isSupervisor()) return go("/work");
  const { people } = await api.get("/company/directory");
  paint(screen({ title: t("People"), back: "/work", lead: t("Department, contractor, role and how long access lasts.") },
    h("div", { class: "list" }, people.map((p) => row({
      title: p.name,
      detail: [t(p.role), p.customRoleName, p.orgUnitName, p.contractorName, p.workerType !== "employee" ? t(WORKER_TYPES.find((w) => w[0] === p.workerType)?.[1] ?? p.workerType) : null,
        p.accessUntil ? (p.accessEnded ? t("Access ended {time}", { time: when(p.accessUntil) }) : t("Access until {time}", { time: when(p.accessUntil) })) : null, p.status !== "active" ? t("Deactivated") : null].filter(Boolean).join(" · "),
      href: isAdmin() ? "#/company/people/" + p.userId : null,
      icon: p.accessEnded ? { class: "sev-warning", text: t("Ended") } : null,
    })))));
}

async function personScreen(userId) {
  if (!isAdmin()) return go("/company/people");
  const [{ people }, { units }, { contractors }, { roles }] = await Promise.all([api.get("/company/directory"), api.get("/org-units"), api.get("/contractors"), api.get("/custom-roles")]);
  const p = people.find((x) => x.userId === userId);
  if (!p) return go("/company/people");
  const until = p.accessUntil ? p.accessUntil.slice(0, 10) : "";
  const form = h("form", { class: "plate" },
    field(t("Department or region"), select("orgUnitId", [["", t("None")], ...units.map((u) => [u.id, u.name])], p.orgUnitId ?? "")),
    field(t("Works for"), select("contractorId", [["", t("Our company")], ...contractors.filter((c) => c.active || c.id === p.contractorId).map((c) => [c.id, c.name])], p.contractorId ?? "")),
    field(t("Custom role"), select("customRoleId", [["", t("None (base role only)")], ...roles.map((r) => [r.id, r.name + " (" + t(r.baseRole) + ")"])], p.customRoleId ?? "")),
    field(t("Worker type"), select("workerType", WORKER_TYPES.map(([k, l]) => [k, t(l)]), p.workerType)),
    field(t("Access ends"), input("accessUntil", { type: "date", value: until }), t("Required for temporary and seasonal workers. Access stops automatically; their records stay.")),
    h("button", { class: "btn block", type: "submit" }, t("Save")));
  submitter(form, async (d) => {
    await api.put("/company/members/" + userId + "/details", { ...d, accessUntil: d.accessUntil ? new Date(d.accessUntil + "T23:59:00").toISOString() : null });
    toast(t("Saved.")); go("/company/people");
  });
  paint(screen({ title: p.name, back: "/company/people", lead: t(p.role) }, form));
}

// ---- Emergency contacts ------------------------------------------------------------------------

async function contactsScreen(params) {
  const site = params.get("site") || "";
  const [{ contacts, timeZone }, sites] = await Promise.all([api.get("/emergency-contacts" + (site ? "?jobsiteId=" + site : "")), jobsiteOptions()]);
  const status = errorBox();
  const list = contacts.length ? h("div", { class: "list" }, contacts.map((c) => {
    const hours = c.startMinute === 0 && c.endMinute === 1440 ? t("Any time") : minutesToTime(c.startMinute) + "–" + minutesToTime(c.endMinute);
    const days = c.days.length === 7 ? t("Every day") : c.days.map((d) => t(DAY_NAMES[d])).join(", ");
    return h("div", { class: "row no-icon" },
      h("span", {}, h("strong", {}, c.name + (c.onDutyNow ? " · " + t("On duty now") : "")),
        h("small", {}, [c.role, c.jobsiteName ?? t("All jobsites"), days + " " + hours].filter(Boolean).join(" · "))),
      h("span", { class: "row-actions" },
        h("a", { class: "btn small", href: "tel:" + c.phone.replace(/[^\d+]/g, "") }, t("Call")),
        isSupervisor() ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { await api.del("/emergency-contacts/" + c.id); render(); }) }, t("Remove")) : null));
  })) : empty(t("No emergency contacts yet."));
  let form = null;
  if (isSupervisor()) {
    form = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("Add a contact")),
      h("div", { class: "grid-2" }, field(t("Name"), input("name", { required: true, maxlength: 80 })), field(t("Role"), input("role", { maxlength: 80, placeholder: t("Example: Night superintendent") }))),
      field(t("Phone"), input("phone", { type: "tel", required: true, maxlength: 40 })),
      field(t("Jobsite"), select("jobsiteId", [["", t("All jobsites")], ...sites.map((s) => [s.id, s.name])], site)),
      h("fieldset", { class: "days" }, h("legend", {}, t("Days")), DAY_NAMES.map((d, i) => check("day" + i, t(d), true))),
      h("div", { class: "grid-2" }, field(t("From"), input("start", { type: "time", value: "00:00" })), field(t("To"), input("end", { type: "time", value: "00:00" }), t("Same time means all day. A later start than end covers overnight."))),
      field(t("Order"), select("priority", [1, 2, 3, 4, 5].map((n) => [String(n), String(n)]), "1"), t("1 is called first.")),
      h("button", { class: "btn plain", type: "submit" }, t("Add")));
    submitter(form, async (d) => {
      const start = timeToMinutes(d.start), end = timeToMinutes(d.end);
      await api.post("/emergency-contacts", {
        name: d.name, role: d.role, phone: d.phone, jobsiteId: d.jobsiteId || null, priority: Number(d.priority),
        days: DAY_NAMES.map((_, i) => (d["day" + i] ? i : null)).filter((x) => x !== null),
        startMinute: start === end ? 0 : start, endMinute: start === end ? 1440 : end,
      });
      toast(t("Added.")); render();
    });
  }
  paint(screen({ title: t("Emergency contacts"), back: site ? "/sites/" + site : "/work", lead: t("Whoever is on duty now is listed first. Times use the company time zone ({tz}).", { tz: timeZone }) },
    h("div", { class: "stop-sign" }, h("p", { class: "sign-title" }, t("Life-threatening emergency")), h("p", { style: "margin:0" }, t("Call 911 first. Then call your supervisor."))),
    list, status, form));
}

// ---- QR check-in -------------------------------------------------------------------------

async function siteQr(siteId) {
  if (!isSupervisor()) return go("/sites/" + siteId);
  const status = errorBox();
  const draw = (r) => {
    const link = window.JORDAN.publicUrl("/apps/jordan/").href + "#/check-in?code=" + r.code;
    paint(screen({ title: t("Check-in code"), back: "/sites/" + siteId, lead: r.jobsiteName },
      h("div", { class: "plate qr-plate" }, h("div", { class: "qr" }, qrSvg(link)), h("p", { class: "code-text" }, r.code),
        hint(t("Post this at the jobsite entrance. Crew scan it with the JORDAN app or their camera to check in here. Only people in your company can use it."))),
      h("div", { class: "row-actions" },
        h("button", { class: "btn", type: "button", onClick: () => window.print() }, t("Print")),
        h("button", { class: "btn ghost", type: "button", onClick: act(status, async () => draw(await api.post("/jobsites/" + siteId + "/checkin-code"))) }, t("Replace code"))),
      hint(t("Replace the code if a printout goes missing. The old one stops working right away.")), status));
  };
  draw(await api.get("/jobsites/" + siteId + "/checkin-code"));
}

async function codeCheckIn(params) {
  const status = errorBox();
  const doCheckIn = async (code) => {
    const share = document.getElementById("qr-share")?.checked;
    const location = share ? await currentPosition() : null;
    await api.post("/check-in/code", { code, ...(location || {}) });
    toast(t("Checked in."));
    go("/home");
  };
  const code = (params.get("code") || "").toUpperCase();
  if (code) {
    return paint(screen({ title: t("Check in"), back: "/home" },
      h("div", { class: "plate" }, h("p", { class: "sign-title" }, t("Check in at this jobsite?")), h("p", { class: "code-text" }, code),
        h("label", { class: "check" }, h("input", { type: "checkbox", id: "qr-share" }), h("span", {}, t("Add my location to this check-in (once, not tracked)"))),
        h("button", { class: "btn block big", type: "button", onClick: act(status, () => doCheckIn(code)) }, t("Check in")), status)));
  }
  const video = h("video", { playsinline: true, muted: true, class: "scanner", hidden: true });
  let stream = null;
  const stop = () => { stream?.getTracks().forEach((x) => x.stop()); stream = null; };
  window.addEventListener("hashchange", stop, { once: true });
  const scan = h("button", { class: "btn block big", type: "button", onClick: act(status, async () => {
    if (!("BarcodeDetector" in window)) throw new Error(t("This phone can't scan inside JORDAN. Use the camera app, or type the code below."));
    const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    video.srcObject = stream; video.hidden = false; await video.play();
    const tick = async () => {
      if (!stream) return;
      const found = (await detector.detect(video).catch(() => []))[0]?.rawValue;
      const match = found && /code=(JS[0-9A-F]{20})/i.exec(found);
      if (match) { stop(); return go("/check-in?code=" + match[1].toUpperCase()); }
      requestAnimationFrame(tick);
    };
    tick();
  }) }, t("Scan the jobsite code"));
  const form = h("form", { class: "plate" },
    field(t("Or type the code"), input("code", { required: true, maxlength: 24, autocapitalize: "characters", placeholder: "JS…" })),
    h("button", { class: "btn plain", type: "submit" }, t("Continue")));
  submitter(form, async (d) => go("/check-in?code=" + d.code.replace(/\s/g, "").toUpperCase()));
  paint(screen({ title: t("Check in with a code"), back: "/home" }, scan, video, status, form));
}

// ---- Location sharing while on shift --------------------------------------------------------------

let watchId = null;
let lastSent = 0;
function stopWatching() {
  if (watchId !== null) navigator.geolocation?.clearWatch(watchId);
  watchId = null;
}

async function sendPosition(position, on) {
  const now = Date.now();
  if (!on && now - lastSent < 60000) return null;
  lastSent = now;
  const r = await api.post("/me/location", { ...(on ? { on: true } : {}), latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy });
  if (r.inRestrictedArea) toast(t("You are inside a restricted area: {label}. Your foreman was told.", { label: r.restrictedLabel ?? "" }));
  return r;
}

function startWatching() {
  if (watchId !== null || !navigator.geolocation) return;
  watchId = navigator.geolocation.watchPosition((p) => sendPosition(p, false).catch((e) => { if (e.status === 409) stopWatching(); }), () => {}, { enableHighAccuracy: true, maximumAge: 30000 });
}

// Shown on Today while checked in. Off by default; never on after check-out.
export function locationSharingControl(home) {
  if (!home?.checkin) { stopWatching(); return null; }
  let sharing = false;
  try { sharing = sessionStorage.getItem("jordan.sharing") === home.checkin.id; } catch {}
  if (sharing) startWatching();
  const status = errorBox();
  const box = h("label", { class: "check" }, h("input", { type: "checkbox", checked: sharing }), h("span", {}, t("Share my location with my foreman until I check out")));
  box.querySelector("input").addEventListener("change", async (e) => {
    status.replaceChildren();
    try {
      if (e.target.checked) {
        const p = await currentPosition();
        await api.post("/me/location", { on: true, ...(p || {}) });
        try { sessionStorage.setItem("jordan.sharing", home.checkin.id); } catch {}
        startWatching();
      } else {
        await api.post("/me/location", { on: false });
        try { sessionStorage.removeItem("jordan.sharing"); } catch {}
        stopWatching();
      }
    } catch (error) { e.target.checked = !e.target.checked; status.replaceChildren(message("error", error.message)); }
  });
  return h("div", { class: "stack" }, box, hint(t("Used to warn about restricted areas and to find you in an emergency. Updates while JORDAN is open. Stops when you check out.")), status);
}

// Save battery: no location updates while JORDAN is in the background.
document.addEventListener("visibilitychange", () => {
  let sharing = false;
  try { sharing = Boolean(sessionStorage.getItem("jordan.sharing")); } catch {}
  if (document.hidden) stopWatching();
  else if (sharing) startWatching();
});

export function stopLocationSharing() {
  stopWatching();
  try { sessionStorage.removeItem("jordan.sharing"); } catch {}
}

async function zoneActivityScreen(siteId) {
  if (!isSupervisor()) return go("/sites/" + siteId);
  const a = await api.get("/jobsites/" + siteId + "/zone-activity");
  const label = { entered: "Entered the work zone", left: "Left the work zone", entered_restricted: "Entered a restricted area", left_restricted: "Left a restricted area" };
  paint(screen({ title: t("Zone activity"), back: "/sites/" + siteId, lead: t(a.note) },
    ...section(t("Sharing now"), a.sharing.length ? h("div", { class: "list" }, a.sharing.map((s) => row({
      title: s.name, detail: [s.inRestrictedArea ? t("In a restricted area") : s.insideZone === true ? t("Inside the work zone") : s.insideZone === false ? t("Outside the work zone") : t("No zone drawn"), s.lastAt ? t("Updated {time}", { time: ago(s.lastAt) }) : null].filter(Boolean).join(" · "),
      icon: s.inRestrictedArea ? { class: "sev-critical", text: "!" } : null,
    }))) : empty(t("Nobody is sharing their location here."))),
    ...section(t("Recent"), a.events.length ? h("ol", { class: "timeline" }, a.events.map((e) => h("li", {}, h("strong", {}, t(label[e.kind] ?? e.kind)), " · ", e.name, e.label ? " · " + e.label : "", " · ", when(e.createdAt)))) : empty(t("Nothing yet.")))));
}

// ---- Roadway details --------------------------------------------------------------------------------

async function roadwayScreen(siteId) {
  if (!isSupervisor()) return go("/sites/" + siteId);
  const [{ roadway: r }, { units }] = await Promise.all([api.get("/jobsites/" + siteId + "/roadway"), api.get("/org-units")]);
  const num = (name, label, props = {}) => field(label, input(name, { type: "number", inputmode: "decimal", step: "any", value: r[name] ?? "", ...props }));
  const form = h("form", { class: "plate" },
    h("div", { class: "grid-2" }, field(t("Route"), input("routeName", { maxlength: 80, value: r.routeName ?? "", placeholder: t("Example: I-71") })), field(t("Direction"), select("direction", DIRECTIONS.map(([k, l]) => [k, t(l)]), r.direction ?? ""))),
    h("div", { class: "grid-2" }, num("startMilepost", t("Start mile marker"), { min: 0 }), num("endMilepost", t("End mile marker"), { min: 0 })),
    h("div", { class: "grid-2" }, num("lanesTotal", t("Total lanes"), { min: 1, max: 20, step: 1 }), num("lanesClosed", t("Lanes closed"), { min: 0, max: 20, step: 1 })),
    num("speedLimitMph", t("Work-zone speed limit (mph)"), { min: 5, max: 85, step: 1 }),
    field(t("Region"), select("orgUnitId", [["", t("None")], ...units.map((u) => [u.id, u.name])], r.orgUnitId ?? "")),
    check("publishFeed", t("Publish this work zone in our public work-zone data feed"), r.publishFeed),
    hint(t("The feed follows the national WZDx format, so navigation apps and state DOTs can read it. It shares the route, mile markers, lanes and the drawn zone, never people.")),
    h("button", { class: "btn block", type: "submit" }, t("Save")));
  submitter(form, async (d) => {
    const n = (v) => (v === "" ? null : Number(v));
    await api.put("/jobsites/" + siteId + "/roadway", { ...d, startMilepost: n(d.startMilepost), endMilepost: n(d.endMilepost), lanesTotal: n(d.lanesTotal), lanesClosed: n(d.lanesClosed), speedLimitMph: n(d.speedLimitMph), direction: d.direction || null });
    toast(t("Saved.")); go("/sites/" + siteId);
  });
  paint(screen({ title: t("Roadway details"), back: "/sites/" + siteId, lead: r.lengthMiles != null ? t("{n} miles", { n: r.lengthMiles.toFixed(1) }) : null }, form));
}

// Extra rows for the jobsite screen.
export function siteRows(site) {
  const sup = isSupervisor();
  return [
    row({ title: t("Emergency contacts"), detail: t("Who to call, by shift"), href: "#/company/contacts?site=" + site.id }),
    sup ? row({ title: t("Check-in code"), detail: t("Print a QR code for the entrance"), href: "#/sites/" + site.id + "/qr" }) : null,
    sup ? row({ title: t("Roadway details"), detail: t("Route, mile markers, lanes, speed, public feed"), href: "#/sites/" + site.id + "/roadway" }) : null,
    sup ? row({ title: t("Zone activity"), detail: t("Who is sharing location, restricted-area entries"), href: "#/sites/" + site.id + "/zone-activity" }) : null,
  ];
}

// ---- Knowledge checks --------------------------------------------------------------------------------

async function takeQuiz(talkId, params) {
  const q = await api.get("/talks/" + talkId + "/quiz");
  const back = params.get("assignment") ? "/training" : "/talks/" + talkId;
  if (!q.questions.length) return paint(screen({ title: q.title, back }, empty(t("This talk has no knowledge check."))));
  const form = h("form", { class: "stack" },
    q.questions.map((x, i) => h("fieldset", { class: "plate" }, h("legend", { class: "sign-title" }, (i + 1) + ". " + x.question),
      x.options.map((o, j) => h("label", { class: "check" }, h("input", { type: "radio", name: "q" + i, value: String(j), required: true }), h("span", {}, o))))),
    h("button", { class: "btn block big", type: "submit" }, t("Check my answers")));
  submitter(form, async (d) => {
    const r = await api.post("/talks/" + talkId + "/quiz/attempts", { answers: q.questions.map((_, i) => Number(d["q" + i])), assignmentId: params.get("assignment") || undefined });
    paint(screen({ title: r.passed ? t("Passed") : t("Not yet"), back },
      h("div", { class: r.passed ? "guide" : "warning-sign" }, h("p", { class: "sign-title" }, t("{a} of {b} right ({p}%)", { a: r.score, b: r.total, p: r.percent })),
        h("p", { style: "margin:0" }, r.passed ? t("You can now mark the training complete.") : t("You need {p}% to pass. Read the talk again and try once more.", { p: r.passPercent }))),
      h("div", { class: "list" }, r.review.map((x) => row({ title: x.question, detail: x.correct ? t("Right") : t("Right answer: {a}", { a: x.rightAnswer }), icon: x.correct ? { class: "status", text: "✓" } : { class: "sev-warning", text: "✗" } }))),
      h("a", { class: "btn block", href: "#" + (r.passed ? back : "/talks/" + talkId + "/quiz" + (params.get("assignment") ? "?assignment=" + params.get("assignment") : "")), style: "margin-top:14px" }, r.passed ? t("Back") : t("Try again"))));
  });
  paint(screen({ title: t("Knowledge check"), back, lead: q.title + " · " + t("Pass mark {p}%", { p: q.passPercent }) }, form));
}

async function editQuiz(talkId) {
  if (!isSupervisor()) return go("/talks/" + talkId);
  const q = await api.get("/talks/" + talkId + "/quiz");
  const list = h("div", { class: "stack" });
  const addQuestion = (x = { question: "", options: ["", ""], answer: 0 }) => {
    const i = list.children.length;
    const options = h("div", { class: "stack" });
    const addOption = (value, j, correct) => options.append(h("div", { class: "quiz-option" },
      h("input", { type: "radio", name: "a" + i, value: String(j), checked: correct, "aria-label": t("Right answer") }),
      input("o" + i + "_" + j, { value, maxlength: 160, placeholder: t("Answer {n}", { n: j + 1 }) })));
    x.options.forEach((o, j) => addOption(o, j, x.answer === j));
    list.append(h("fieldset", { class: "plate" }, h("legend", { class: "sign-title" }, t("Question {n}", { n: i + 1 })),
      input("q" + i, { value: x.question, maxlength: 300, placeholder: t("Question") }),
      options, hint(t("Pick the right answer with the circle.")),
      h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: () => { if (options.children.length < 5) addOption("", options.children.length, false); } }, t("Add an answer"))));
  };
  q.questions.forEach(addQuestion);
  const form = h("form", { class: "stack" }, list,
    h("button", { class: "btn plain", type: "button", onClick: () => { if (list.children.length < 10) addQuestion(); } }, t("Add a question")),
    field(t("Pass mark (%)"), input("passPercent", { type: "number", min: 50, max: 100, value: q.passPercent })),
    h("button", { class: "btn block", type: "submit" }, t("Save knowledge check")),
    hint(t("Leave every question blank and save to remove the check.")));
  submitter(form, async (d) => {
    const questions = [...list.children].map((_, i) => ({
      question: d["q" + i]?.trim(),
      options: Object.keys(d).filter((k) => k.startsWith("o" + i + "_")).map((k) => d[k].trim()).filter(Boolean),
      answer: Number(d["a" + i] ?? 0),
    })).filter((x) => x.question);
    await api.put("/talks/" + talkId + "/quiz", { questions, passPercent: Number(d.passPercent) });
    toast(t("Saved.")); go("/talks/" + talkId);
  });
  paint(screen({ title: t("Knowledge check"), back: "/talks/" + talkId, lead: q.title }, form));
}

export function quizLinks(talkId) {
  return h("div", { class: "row-actions", style: "margin-top:12px" },
    h("a", { class: "btn plain", href: "#/talks/" + talkId + "/quiz" }, t("Take the knowledge check")),
    isSupervisor() ? h("a", { class: "btn ghost", href: "#/talks/" + talkId + "/quiz/edit", style: "color:var(--plate-ink)" }, t("Edit knowledge check")) : null);
}

// ---- Hazard dependencies and content reports ------------------------------------------------------

export async function hazardExtras(hazard) {
  const status = errorBox();
  const deps = await api.get("/hazards/" + hazard.id + "/dependencies").catch(() => ({ waitsOn: [], blocks: [] }));
  const label = (x) => t(x.category) + " · " + x.jobsiteName + " · " + t(x.status.replace("_", " "));
  const parts = [];
  if (deps.waitsOn.length || deps.blocks.length || isSupervisor()) {
    parts.push(h("h2", {}, t("Linked fixes")));
    if (deps.waitsOn.length) parts.push(hint(t("This fix can't be closed until these are fixed:")), h("div", { class: "list" }, deps.waitsOn.map((x) => row({
      title: label(x), href: "#/hazards/" + x.id,
      badge: isSupervisor() ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { await api.del("/hazards/" + hazard.id + "/dependencies/" + x.id); render(); }) }, t("Unlink")) : null,
    }))));
    if (deps.blocks.length) parts.push(hint(t("Waiting on this one:")), h("div", { class: "list" }, deps.blocks.map((x) => row({ title: label(x), href: "#/hazards/" + x.id }))));
    if (isSupervisor() && !["resolved", "verified"].includes(hazard.status)) {
      const { hazards } = await api.get("/hazards?jobsiteId=" + hazard.jobsiteId).catch(() => ({ hazards: [] }));
      const options = (hazards ?? []).filter((x) => x.id !== hazard.id && !["resolved", "verified"].includes(x.status) && !deps.waitsOn.some((d) => d.id === x.id));
      if (options.length) {
        const pick = select("dependsOnId", options.map((x) => [x.id, t(x.category) + " · " + (x.note ?? "").slice(0, 40)]), "");
        parts.push(h("div", { class: "plate" }, field(t("Needs another fix first"), pick),
          h("button", { class: "btn plain small", type: "button", onClick: act(status, async () => { await api.post("/hazards/" + hazard.id + "/dependencies", { dependsOnId: pick.value }); render(); }) }, t("Link"))));
      }
    }
  }
  if (hazard.note && !hazard.noteHidden && !hazard.mine) {
    parts.push(h("a", { class: "link-button", href: "#/report-content?entity=hazard&id=" + hazard.id, style: "display:inline-block;margin-top:12px" }, t("Report this note")));
  }
  parts.push(status);
  return h("div", {}, parts);
}

export function reportLink(entity, entityId) {
  return h("a", { class: "link-button", href: "#/report-content?entity=" + entity + "&id=" + entityId }, t("Report"));
}

function reportContentScreen(params) {
  const entity = params.get("entity"), entityId = params.get("id");
  if (!["hazard", "announcement"].includes(entity) || !entityId) return go("/home");
  const form = h("form", { class: "plate" },
    field(t("What is wrong?"), select("reason", REASONS.map(([k, l]) => [k, t(l)]), "harassment")),
    field(t("Anything else (optional)"), h("textarea", { name: "note", maxlength: 500 })),
    h("button", { class: "btn block", type: "submit" }, t("Send to an admin")));
  submitter(form, async (d) => { await api.post("/content-reports", { entity, entityId, ...d }); toast(t("Sent. An admin will review it.")); history.back(); });
  paint(screen({ title: t("Report"), back: entity === "hazard" ? "/hazards/" + entityId : "/announcements",
    lead: entity === "hazard" ? t("Only the written note can be hidden. The hazard itself stays visible, because the danger may be real.") : null }, form));
}

async function moderationScreen() {
  if (!isAdmin()) return go("/work");
  const { reports, note } = await api.get("/moderation");
  const status = errorBox();
  const decide = (r, action) => act(status, async () => { await api.post("/moderation/" + r.id, { action }); render(); });
  const reason = (k) => t(REASONS.find((x) => x[0] === k)?.[1] ?? k);
  paint(screen({ title: t("Moderation"), back: "/work", lead: t(note) }, status,
    reports.length ? h("div", { class: "stack" }, reports.map((r) => h("div", { class: "plate" },
      h("p", { class: "sign-title" }, reason(r.reason) + (r.status !== "open" ? " · " + t(r.status === "hidden" ? "Hidden" : "Dismissed") : "")),
      h("p", { style: "white-space:pre-wrap" }, r.content),
      h("p", { class: "muted" }, [t("Reported by {name}", { name: r.reporter ?? "" }), when(r.createdAt), r.note].filter(Boolean).join(" · ")),
      h("div", { class: "row-actions" },
        r.status === "open" ? h("button", { class: "btn hazard small", type: "button", onClick: decide(r, "hide") }, r.entity === "hazard" ? t("Hide the note") : t("Hide")) : null,
        r.status === "open" ? h("button", { class: "btn plain small", type: "button", onClick: decide(r, "dismiss") }, t("Leave it")) : null,
        r.status === "hidden" ? h("button", { class: "btn plain small", type: "button", onClick: decide(r, "restore") }, t("Show it again")) : null,
        h("a", { class: "btn ghost small", style: "color:var(--plate-ink)", href: r.entity === "hazard" ? "#/hazards/" + r.entityId : "#/announcements" }, t("Open")))))) : empty(t("Nothing reported."))));
}

// ---- Search ---------------------------------------------------------------------------------------

async function searchScreen(params) {
  const q = params.get("q") || "";
  const box = input("q", { type: "search", value: q, placeholder: t("Jobsites, hazards, documents, people"), autofocus: true, "aria-label": t("Search") });
  const results = h("div", { class: "list", "aria-live": "polite" });
  let timer;
  const runSearch = async (value) => {
    if (value.trim().length < 2) return results.replaceChildren(hint(t("Type at least 2 letters.")));
    try {
      const r = await api.get("/search?q=" + encodeURIComponent(value.trim()));
      results.replaceChildren(...(r.results.length ? r.results.map((x) => row({ title: x.title, detail: [t(x.type), x.subtitle].filter(Boolean).join(" · "), href: "#" + x.link })) : [empty(t("Nothing found."))]));
    } catch (error) { results.replaceChildren(message("error", error.message)); }
  };
  box.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { history.replaceState(null, "", "#/search?q=" + encodeURIComponent(box.value)); runSearch(box.value); }, 300); });
  paint(screen({ title: t("Search"), back: "/work" }, h("div", { class: "plate" }, box), results));
  if (q) runSearch(q);
}

// ---- Insights: region filter and saved views ----------------------------------------------------------

export async function insightsExtras(params, buildPath) {
  const [{ units }, { views }] = await Promise.all([api.get("/org-units").catch(() => ({ units: [] })), api.get("/saved-views?screen=insights").catch(() => ({ views: [] }))]);
  const region = params.get("region") || "";
  const status = errorBox();
  const regionPick = units.length ? select("region", [["", t("All regions")], ...units.map((u) => [u.id, u.name])], region, { "aria-label": t("Region"), onChange: (e) => go(buildPath({ region: e.target.value })) }) : null;
  const filters = Object.fromEntries([...params.entries()].filter(([k]) => ["days", "site", "region"].includes(k)));
  const saveForm = h("form", { class: "row-actions" }, input("name", { maxlength: 60, placeholder: t("Name this view"), "aria-label": t("Name this view"), required: true }),
    isSupervisor() ? check("shared", t("Share with supervisors"), false) : null,
    h("button", { class: "btn plain small", type: "submit" }, t("Save view")));
  submitter(saveForm, async (d) => { await api.post("/saved-views", { name: d.name, screen: "insights", filters, shared: d.shared }); toast(t("Saved.")); render(); });
  const viewRow = views.filter((v) => v.screen === "insights").length ? h("div", { class: "row-actions" }, views.filter((v) => v.screen === "insights").map((v) =>
    h("span", { class: "chip" }, h("a", { href: "#" + buildPath(v.filters, true) }, v.name + (v.shared ? " · " + t("shared") : "")),
      v.mine ? h("button", { class: "link-button", type: "button", "aria-label": t("Delete {name}", { name: v.name }), onClick: act(status, async () => { await api.del("/saved-views/" + v.id); render(); }) }, "×") : null))) : null;
  return { regionPick, region, block: h("div", { class: "stack", style: "margin:10px 0" }, viewRow, saveForm, status) };
}

// ---- Activity log check ---------------------------------------------------------------------------------

export function verifyLogButton() {
  const status = errorBox();
  return h("div", {}, h("button", { class: "btn plain", type: "button", onClick: act(status, async () => {
    const r = await api.get("/company/audit/verify");
    status.replaceChildren(message(r.intact ? "status" : "error", r.intact
      ? t("Checked {n} entries. None were changed or removed.", { n: r.checked })
      : t("Entry {n} does not match. The log may have been changed around {time}.", { n: r.brokenAtSeq, time: when(r.brokenAt) })));
  }) }, t("Check the log has not been changed")), status);
}

// ---- Integrations --------------------------------------------------------------------------------------

async function integrationsScreen() {
  if (!isAdmin()) return go("/work");
  const o = await api.get("/integrations");
  const status = errorBox();
  const reveal = h("div", { "aria-live": "polite" });
  const showSecret = (title, value, note) => reveal.replaceChildren(h("div", { class: "warning-sign" }, h("p", { class: "sign-title" }, title),
    h("p", { class: "code-text", style: "word-break:break-all" }, value), h("p", { style: "margin:0" }, note),
    h("button", { class: "btn small", type: "button", onClick: async () => { try { await navigator.clipboard.writeText(value); toast(t("Copied.")); } catch {} } }, t("Copy"))));
  const keyForm = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("New API key")),
    field(t("Name"), input("name", { required: true, maxlength: 60, placeholder: t("Example: Safety dashboard") })),
    h("div", { class: "stack" }, Object.entries(o.scopes).map(([k, l]) => check("scope:" + k, k + " · " + t(l), k === "hazards:read"))),
    check("sandbox", t("Test key (returns sample data only)"), false),
    field(t("Expires after"), select("expiresInDays", [["", t("Never")], ["30", t("30 days")], ["90", t("90 days")], ["365", t("1 year")]], "365")),
    h("button", { class: "btn plain", type: "submit" }, t("Create key")));
  submitter(keyForm, async (d) => {
    const r = await api.post("/integrations/keys", { name: d.name, sandbox: d.sandbox, expiresInDays: d.expiresInDays ? Number(d.expiresInDays) : null, scopes: Object.keys(d).filter((k) => k.startsWith("scope:") && d[k]).map((k) => k.slice(6)) });
    await integrationsScreen();
    showSecret(t("Your new key"), r.key, t(r.note));
  });
  const hookForm = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("New webhook")),
    field(t("Address (https only)"), input("url", { type: "url", required: true, placeholder: "https://" })),
    h("div", { class: "stack" }, Object.entries(o.events).map(([k, l]) => check("event:" + k, t(l), true))),
    h("button", { class: "btn plain", type: "submit" }, t("Add webhook")));
  submitter(hookForm, async (d) => {
    const r = await api.post("/integrations/webhooks", { url: d.url, events: Object.keys(d).filter((k) => k.startsWith("event:") && d[k]).map((k) => k.slice(6)) });
    await integrationsScreen();
    showSecret(t("Signing secret"), r.secret, t(r.note));
  });
  paint(screen({ title: t("Integrations"), back: "/work", lead: t("Connect JORDAN to your own systems. Keys only read data; nothing outside can send alerts or change records.") },
    reveal, status,
    ...section(t("API keys"), o.keys.length ? h("div", { class: "list" }, o.keys.map((k) => row({
      title: k.name + (k.sandbox ? " · " + t("test") : ""),
      detail: [k.prefix + "…", k.scopes.join(", "), k.lastUsedAt ? t("Last used {time}", { time: ago(k.lastUsedAt) }) : t("Never used"), k.revoked ? t("Revoked") : k.expired ? t("Expired") : k.expiresAt ? t("Expires {time}", { time: when(k.expiresAt) }) : null].filter(Boolean).join(" · "),
      badge: k.revoked ? null : h("span", { class: "row-actions" },
        h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { const r = await api.post("/integrations/keys/" + k.id + "/rotate"); await integrationsScreen(); showSecret(t("Replacement key"), r.key, t(r.note)); }) }, t("Replace")),
        h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { await api.del("/integrations/keys/" + k.id); render(); }) }, t("Revoke"))),
    }))) : empty(t("No keys yet.")), keyForm),
    ...section(t("Webhooks"), o.webhooks.length ? h("div", { class: "list" }, o.webhooks.map((w) => row({
      title: w.url, detail: [t(w.health), t("{n} delivered", { n: w.counts.delivered }), w.counts.waiting ? t("{n} retrying", { n: w.counts.waiting }) : null, w.counts.dead ? t("{n} gave up", { n: w.counts.dead }) : null, w.active ? null : t("Paused")].filter(Boolean).join(" · "),
      href: "#/integrations/webhooks/" + w.id, icon: w.health === "failing" ? { class: "sev-warning", text: "!" } : null,
    }))) : empty(t("No webhooks yet.")), hookForm),
    ...section(t("Public work-zone feed"), h("div", { class: "plate" },
      hint(t("Jobsites you choose to publish appear in a WZDx 4.2 feed for navigation apps and state DOTs. Turn it on per jobsite in Roadway details.")),
      h("p", { class: "code-text", style: "word-break:break-all" }, window.JORDAN.api("/api/v1/feed/wzdx/" + state.me.companyId + ".geojson")))),
    h("a", { class: "btn ghost block", href: o.docs, target: "_blank", rel: "noopener", style: "margin-top:14px" }, t("API and webhook guide"))));
}

async function webhookScreen(hookId) {
  if (!isAdmin()) return go("/work");
  const [o, { deliveries }] = await Promise.all([api.get("/integrations"), api.get("/integrations/webhooks/" + hookId + "/deliveries")]);
  const w = o.webhooks.find((x) => x.id === hookId);
  if (!w) return go("/integrations");
  const status = errorBox();
  paint(screen({ title: t("Webhook"), back: "/integrations", lead: w.url },
    h("div", { class: "row-actions" },
      h("button", { class: "btn", type: "button", onClick: act(status, async () => { const r = await api.post("/integrations/webhooks/" + hookId + "/test"); status.replaceChildren(message(r.delivered ? "status" : "error", r.delivered ? t("Test delivered.") : t("Test failed: {e}", { e: r.error ?? r.status }))); }) }, t("Send a test")),
      h("button", { class: "btn plain", type: "button", onClick: act(status, async () => { await api.put("/integrations/webhooks/" + hookId, { url: w.url, events: w.events, active: !w.active }); render(); }) }, w.active ? t("Pause") : t("Resume")),
      h("button", { class: "btn plain", type: "button", onClick: act(status, async () => { const r = await api.post("/integrations/webhooks/" + hookId + "/secret"); status.replaceChildren(h("div", { class: "warning-sign" }, h("p", { class: "sign-title" }, t("New signing secret")), h("p", { class: "code-text", style: "word-break:break-all" }, r.secret))); }) }, t("New secret")),
      h("button", { class: "btn ghost", type: "button", onClick: act(status, async () => { await api.del("/integrations/webhooks/" + hookId); go("/integrations"); }) }, t("Delete"))),
    status,
    hint(t("Events: {list}", { list: w.events.join(", ") })),
    ...section(t("Deliveries"), deliveries.length ? h("div", { class: "list" }, deliveries.map((d) => row({
      title: d.event + " · " + t(d.status), detail: [when(d.createdAt), t("{n} tries", { n: d.attempts }), d.lastStatus ? "HTTP " + d.lastStatus : null, d.lastError, d.nextAttemptAt && d.status !== "delivered" && d.status !== "dead" ? t("Next try {time}", { time: when(d.nextAttemptAt) }) : null].filter(Boolean).join(" · "),
      badge: d.status === "dead" || d.status === "failed" ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { await api.post("/integrations/deliveries/" + d.id + "/retry"); toast(t("Queued.")); render(); }) }, t("Retry")) : null,
    }))) : empty(t("Nothing sent yet.")))));
}

// ---- Health, support access, tickets --------------------------------------------------------------------

async function healthScreen() {
  if (!isAdmin()) return go("/work");
  const { checks, checkedAt } = await api.get("/company/health");
  paint(screen({ title: t("System health"), back: "/work", lead: t("Checked {time}. This is about JORDAN itself, not conditions at your jobsites.", { time: when(checkedAt) }) },
    h("div", { class: "list" }, checks.map((c) => row({ title: t(c.name), detail: c.detail, icon: c.ok ? { class: "status", text: "OK" } : { class: "sev-warning", text: "!" } }))),
    h("a", { class: "btn plain block", href: "#/status", style: "margin-top:14px" }, t("Service status page"))));
}

async function supportAccessScreen() {
  if (!isAdmin()) return go("/work");
  const { grants } = await api.get("/company/support-access");
  const status = errorBox();
  const form = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("Let JORDAN support look")),
    field(t("Why"), input("reason", { required: true, maxlength: 300, placeholder: t("Example: webhook keeps failing") })),
    field(t("For"), select("hours", [["4", t("4 hours")], ["24", t("24 hours")], ["72", t("3 days")]], "24")),
    h("button", { class: "btn plain", type: "submit" }, t("Allow")));
  submitter(form, async (d) => { await api.post("/company/support-access", { reason: d.reason, hours: Number(d.hours) }); render(); });
  paint(screen({ title: t("Support access"), back: "/work", lead: t("JORDAN support can't see your company unless you allow it here. They see counts and errors, not reports or people's details, and every look is in your activity log.") },
    grants.length ? h("div", { class: "list" }, grants.map((g) => row({
      title: g.reason, detail: [g.grantedBy, g.active ? t("Until {time}", { time: when(g.expiresAt) }) : t("Ended")].filter(Boolean).join(" · "),
      badge: g.active ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { await api.del("/company/support-access/" + g.id); render(); }) }, t("End now")) : null,
    }))) : empty(t("Support has never had access.")), status, form));
}

function diagnostics() {
  return {
    app: window.JORDAN?.isNative ? "native" : "web", userAgent: navigator.userAgent.slice(0, 200), language: getLanguage(),
    online: navigator.onLine, screen: window.innerWidth + "x" + window.innerHeight, at: new Date().toISOString(), route: location.hash.split("?")[0],
  };
}

async function supportScreen() {
  const { tickets } = await api.get("/support/tickets");
  const form = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("Ask for help")),
    field(t("Subject"), input("subject", { required: true, maxlength: 120 })),
    field(t("What happened?"), h("textarea", { name: "body", required: true, maxlength: 4000 })),
    check("includeDiagnostics", t("Include phone and app details (no location, no reports)"), true),
    h("button", { class: "btn block", type: "submit" }, t("Send")));
  submitter(form, async (d) => { const r = await api.post("/support/tickets", { ...d, diagnostics: diagnostics() }); go("/support/" + r.id); });
  paint(screen({ title: t("Help tickets"), back: "/me", lead: t("For an emergency at a jobsite, call 911. Support can't send help to a jobsite.") },
    tickets.length ? h("div", { class: "list" }, tickets.map((x) => row({ title: x.subject, detail: t(x.status) + " · " + when(x.updatedAt), href: "#/support/" + x.id }))) : null,
    form));
}

function ticketView(r, back, onReply, staff) {
  const form = h("form", { class: "plate" },
    field(t("Reply"), h("textarea", { name: "body", required: true, maxlength: 4000 })),
    staff ? field(t("Status"), select("status", [["waiting", t("Waiting on customer")], ["open", t("Open")], ["closed", t("Closed")]], "waiting")) : null,
    h("button", { class: "btn plain", type: "submit" }, t("Send")));
  submitter(form, async (d) => { await onReply(d); render(); });
  return screen({ title: r.ticket.subject, back, lead: [t(r.ticket.status), r.ticket.companyName, r.ticket.userName].filter(Boolean).join(" · ") },
    h("ol", { class: "timeline" }, r.messages.map((m) => h("li", {}, h("strong", {}, m.name ?? ""), " · ", when(m.createdAt), h("div", { style: "white-space:pre-wrap" }, m.body)))),
    staff && r.ticket.diagnostics ? h("details", { class: "plate" }, h("summary", {}, t("Diagnostics")), h("pre", { style: "white-space:pre-wrap" }, JSON.stringify(r.ticket.diagnostics, null, 2))) : null,
    form);
}

async function ticketScreen(ticketId) {
  const r = await api.get("/support/tickets/" + ticketId);
  paint(ticketView(r, "/support", (d) => api.post("/support/tickets/" + ticketId + "/messages", d), false));
}

// ---- JORDAN staff portal ----------------------------------------------------------------------------------

async function platformScreen() {
  const { staff } = await api.get("/platform/me");
  if (!staff) return go("/home");
  const o = await api.get("/platform");
  const status = errorBox();
  const provision = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("Set up a company")),
    field(t("Company name"), input("name", { required: true, maxlength: 120 })),
    h("div", { class: "grid-2" }, field(t("Admin name"), input("adminName", { maxlength: 80 })), field(t("Admin email"), input("adminEmail", { type: "email", required: true }))),
    h("button", { class: "btn plain", type: "submit" }, t("Create")));
  submitter(provision, async (d) => {
    const r = await api.post("/platform/companies", d);
    status.replaceChildren(h("div", { class: "guide" }, h("p", { class: "sign-title" }, t("Company created")), h("p", { class: "code-text" }, window.JORDAN.publicUrl("/apps/jordan/").href + r.inviteLink.replace("/#", "#")), h("p", { style: "margin:0" }, t(r.note))));
  });
  const notice = h("form", { class: "plate" }, h("p", { class: "sign-title" }, t("Service notice")),
    field(t("Kind"), select("severity", [["info", t("Information")], ["degraded", t("Slow or partly down")], ["outage", t("Outage")]], "info")),
    field(t("Title"), input("title", { required: true, maxlength: 120 })),
    field(t("Message"), h("textarea", { name: "body", required: true, maxlength: 1000 })),
    field(t("Ends"), input("endsAt", { type: "datetime-local" })),
    h("button", { class: "btn plain", type: "submit" }, t("Post notice")));
  submitter(notice, async (d) => { await api.post("/platform/notices", { ...d, endsAt: d.endsAt ? new Date(d.endsAt).toISOString() : null }); render(); });
  const activeNotices = o.notices.filter((n) => !n.ends_at || n.ends_at > new Date().toISOString());
  paint(screen({ title: t("JORDAN staff"), back: "/me", wide: true },
    status,
    h("div", { class: "stats" },
      h("div", { class: "stat" }, h("strong", {}, String(o.companies.length)), h("span", {}, t("Companies"))),
      h("div", { class: "stat" }, h("strong", {}, String(o.tickets.length)), h("span", {}, t("Open tickets"))),
      h("div", { class: "stat" + (o.deadJobs ? " is-alert" : "") }, h("strong", {}, String(o.deadJobs)), h("span", {}, t("Jobs that gave up")))),
    ...section(t("Tickets"), o.tickets.length ? h("div", { class: "list" }, o.tickets.map((x) => row({ title: x.subject, detail: [x.companyName, t(x.status), when(x.updatedAt)].filter(Boolean).join(" · "), href: "#/platform/tickets/" + x.id }))) : empty(t("No open tickets."))),
    ...section(t("Companies"), h("div", { class: "list" }, o.companies.map((c) => row({
      title: c.name, detail: [t("{n} people", { n: c.people }), t("{n} active jobsites", { n: c.activeJobsites }), c.supportAccessUntil ? t("Access until {time}", { time: when(c.supportAccessUntil) }) : t("No access")].join(" · "),
      href: c.supportAccessUntil ? "#/platform/companies/" + c.id : null,
    })))), provision,
    ...section(t("Notices"), activeNotices.length ? h("div", { class: "list" }, activeNotices.map((n) => row({ title: n.title, detail: t(n.severity),
      badge: h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { await api.post("/platform/notices/" + n.id + "/end"); render(); }) }, t("End")) }))) : empty(t("None.")), notice),
    ...section(t("Service events"), h("div", { class: "list" }, o.health.slice(0, 20).map((e) => row({ title: e.kind + (e.ok ? "" : " · " + t("failed")), detail: [when(e.createdAt), e.durationMs != null ? e.durationMs + " ms" : null, e.detail].filter(Boolean).join(" · ") }))))));
}

async function platformCompany(companyId) {
  const r = await api.get("/platform/companies/" + companyId);
  paint(screen({ title: r.company.name, back: "/platform", lead: t("Access until {time}. This look is recorded in the company's activity log.", { time: when(r.accessUntil) }) },
    h("div", { class: "stats" }, Object.entries(r.counts).map(([k, v]) => h("div", { class: "stat" }, h("strong", {}, String(v)), h("span", {}, k)))),
    ...section(t("Recent delivery errors"), r.recentErrors.length ? h("div", { class: "list" }, r.recentErrors.map((e) => row({ title: e.event, detail: [e.error, when(e.createdAt)].filter(Boolean).join(" · ") }))) : empty(t("None.")))));
}

async function platformTicket(ticketId) {
  const r = await api.get("/platform/tickets/" + ticketId);
  paint(ticketView(r, "/platform", (d) => api.post("/platform/tickets/" + ticketId + "/messages", d), true));
}

// ---- Service status and notices ----------------------------------------------------------------------------

async function statusScreen() {
  const s = await api.get("/status");
  const label = { operational: "Running normally", degraded: "Slow or partly down", outage: "Outage" };
  paint(screen({ title: t("Service status"), back: state.me ? "/me" : "/welcome", tabs: Boolean(state.me), lead: t(s.note) },
    h("div", { class: s.state === "operational" ? "guide" : s.state === "outage" ? "stop-sign" : "warning-sign" },
      h("p", { class: "sign-title" }, t(label[s.state] ?? s.state)),
      h("p", { style: "margin:0" }, t("Checked {time}.", { time: when(s.checkedAt) }) + (s.automationsLate ? " " + t("Reminders and escalations are running late.") : ""))),
    s.notices.length ? h("div", { class: "stack", style: "margin-top:14px" }, s.notices.map((n) => h("div", { class: "plate" }, h("p", { class: "sign-title" }, n.title), h("p", { style: "margin:0;white-space:pre-wrap" }, n.body)))) : null,
    s.state !== "operational" ? h("div", { class: "stop-sign", style: "margin-top:14px" }, h("p", { class: "sign-title" }, t("If JORDAN is down")), h("p", { style: "margin:0" }, t("Use radios, phone calls and your site's emergency procedures. Do not wait for an app."))) : null));
}

let noticesCache = { at: 0, list: [] };
export async function noticesBanner() {
  if (Date.now() - noticesCache.at > 120000) {
    try { noticesCache = { at: Date.now(), list: (await api.get("/notices")).notices }; } catch { return null; }
  }
  if (!noticesCache.list.length) return null;
  const worst = noticesCache.list.find((n) => n.severity === "outage") ?? noticesCache.list.find((n) => n.severity === "degraded") ?? noticesCache.list[0];
  return h("a", { class: worst.severity === "info" ? "plate" : "warning-sign", href: "#/status", style: "display:block;text-decoration:none;margin-bottom:12px" },
    h("p", { class: "sign-title" }, worst.title), h("p", { style: "margin:0" }, worst.body));
}

// Work hub links for this group of screens.
export async function companyLinks() {
  const sup = isSupervisor();
  const admin = isAdmin();
  const link = (title, detail, href) => row({ title: t(title), detail: detail ? t(detail) : null, href: "#" + href });
  let staff = false;
  try { staff = (await api.get("/platform/me")).staff; } catch {}
  return [
    h("div", { class: "list", style: "margin-bottom:14px" }, link("Search", "Jobsites, hazards, documents and people", "/search")),
    sup ? [h("h2", {}, t("Company")), h("div", { class: "list" },
      admin ? link("Company setup", "Step-by-step setup and company details", "/company/setup") : null,
      link("People", "Departments, contractors, roles, temporary access", "/company/people"),
      link("Regions and departments", null, "/company/structure"),
      link("Contractors and subcontractors", null, "/company/contractors"),
      link("Roles and permissions", null, "/company/roles"),
      link("Emergency contacts", "Who to call, by shift", "/company/contacts"),
      admin ? link("Moderation", "Reported notes and announcements", "/moderation") : null,
      admin ? link("Integrations", "API keys, webhooks, work-zone feed", "/integrations") : null,
      admin ? link("System health", null, "/company/health") : null,
      admin ? link("Support access", "Let JORDAN support look, for a limited time", "/company/support-access") : null)] : null,
    staff ? h("div", { class: "list", style: "margin-top:14px" }, link("JORDAN staff", "Companies, tickets, notices", "/platform")) : null,
  ];
}
