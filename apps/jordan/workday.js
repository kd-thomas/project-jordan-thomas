// JORDAN app, phase 2 screens: the workday.
//
// Schedule and call-outs, checklists and readiness, briefings and toolbox
// talks, training and certifications, incidents, stop-work, announcements
// and documents, work-zone drawing, weather, insights and admin tools.
// Same rules as the rest of the app: never a "you are safe" status, and
// JORDAN supports traffic control, barriers and procedures, never replaces them.

import { api, send, download, load, recall, net } from "./api.js";
import { h, field, input, select, check, row, badge, empty, message, toast, submitter, when, ago, holdButton, currentPosition } from "./ui.js";
import { t } from "./i18n.js";
import { photoPicker, releaseUploads } from "./photos.js";
import { companyLinks, quizLinks, insightsExtras, verifyLogButton, reportLink } from "./company.js";

let on, go, render, paint, screen, state, isSupervisor, jobsiteOptions, showMap, leaflet, scheduleRefresh;

const SEVERITY_LABEL = { low: "Low", medium: "Medium", high: "High", critical: "Critical" };
const READY_LABEL = { done: "Done", missing: "Not done", failed: "Failed", pending_approval: "Waiting for approval", rejected: "Rejected" };
const INCIDENT_STATUS = { reported: "Reported", investigating: "Investigating", review: "In review", closed: "Closed" };
const FEATURE_LABEL = { zone: "Work zone", restricted: "Restricted area", buffer: "Buffer space", staging: "Equipment staging", access_route: "Emergency access route", device: "Traffic-control device" };
const FEATURE_COLOR = { zone: "#0b56c4", restricted: "#c8102e", buffer: "#ff6a13", staging: "#6b4a00", access_route: "#1c5d2f", device: "#111418" };

// datetime-local values are local time without a zone.
const localInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
};
const toIso = (local) => (local ? new Date(local).toISOString() : null);
const dayLabel = (iso) => new Intl.DateTimeFormat(document.documentElement.lang || undefined, { weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
const timeRange = (a, b) => when(a) + " – " + new Intl.DateTimeFormat(document.documentElement.lang || undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(b));
const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const signatureName = () => state.me?.user?.name ?? "";
const hint = (text) => h("p", { class: "muted" }, text);
const section = (title, ...children) => [h("h2", {}, title), ...children];
const stat = (value, label, alert = false, href = null) => h(href ? "a" : "div", { class: "stat" + (alert ? " is-alert" : ""), href }, h("strong", {}, value ?? "–"), h("span", {}, label));
const errorBox = () => h("div", { "aria-live": "polite" });
const act = (status, fn) => async () => {
  status.replaceChildren();
  try { await fn(); } catch (error) { status.replaceChildren(message("error", error.message)); }
};

export function registerWorkday(app) {
  ({ on, go, render, paint, screen, state, isSupervisor, jobsiteOptions, showMap, leaflet, scheduleRefresh } = app);

  on(/^\/work$/, workHub);
  on(/^\/schedule$/, scheduleScreen);
  on(/^\/schedule\/new$/, newShifts);
  on(/^\/schedule\/([a-f0-9-]{36})$/, shiftScreen);
  on(/^\/checklists$/, checklistsScreen);
  on(/^\/checklists\/do\/([a-f0-9-]{36})$/, doChecklist);
  on(/^\/checklists\/runs\/([a-f0-9-]{36})$/, runScreen);
  on(/^\/checklists\/edit\/(new|[a-f0-9-]{36})$/, editChecklist);
  on(/^\/sites\/([a-f0-9-]{36})\/readiness$/, readinessScreen);
  on(/^\/briefings$/, briefingsScreen);
  on(/^\/briefings\/new$/, newBriefing);
  on(/^\/briefings\/([a-f0-9-]{36})$/, briefingScreen);
  on(/^\/talks$/, talksScreen);
  on(/^\/talks\/(new|[a-f0-9-]{36})$/, editTalk);
  on(/^\/training$/, trainingScreen);
  on(/^\/training\/manage$/, manageTraining);
  on(/^\/incidents$/, incidentsScreen);
  on(/^\/incidents\/new$/, newIncident);
  on(/^\/incidents\/([a-f0-9-]{36})$/, incidentScreen);
  on(/^\/stop-work$/, stopWorkList);
  on(/^\/stop-work\/new$/, newStopWork);
  on(/^\/stop-work\/([a-f0-9-]{36})$/, stopWorkScreen);
  on(/^\/announcements$/, announcementsScreen);
  on(/^\/announcements\/new$/, newAnnouncement);
  on(/^\/emergency-info$/, emergencyInfoScreen);
  on(/^\/documents$/, documentsScreen);
  on(/^\/documents\/edit\/(new|[a-f0-9-]{36})$/, editDocument);
  on(/^\/insights$/, insightsScreen);
  on(/^\/settings$/, settingsScreen);
  on(/^\/audit$/, auditScreen);
  on(/^\/team\/invite$/, inviteScreen);
  on(/^\/sites\/([a-f0-9-]{36})\/weather$/, weatherScreen);
  on(/^\/sites\/([a-f0-9-]{36})\/handoffs$/, handoffsScreen);
  on(/^\/sites\/([a-f0-9-]{36})\/history$/, historyScreen);
  on(/^\/sites\/([a-f0-9-]{36})\/zones$/, zonesScreen);
  on(/^\/emergency\/([a-f0-9-]{36})\/timeline$/, timelineScreen);
  on(/^\/me\/notifications$/, notificationSettings);
  on(/^\/me\/availability$/, availabilityScreen);
  on(/^\/me\/attendance$/, attendanceScreen);
  on(/^\/feedback$/, feedbackScreen);
  on(/^\/releases$/, releasesScreen);
}

// ---- Hub -----------------------------------------------------------------------

async function workHub() {
  const sup = isSupervisor();
  const extra = await companyLinks();
  const admin = state.me?.role === "admin";
  const link = (title, detail, href) => row({ title: t(title), detail: detail ? t(detail) : null, href: "#" + href });
  paint(screen({ title: t("Work") },
    h("div", { class: "list" },
      link("Schedule", sup ? "Shifts, call-outs and replacements" : "Your upcoming shifts", "/schedule"),
      link("Checklists and inspections", sup ? "Pre-shift checks, inspections and approvals" : "Fill in today's checks", "/checklists"),
      link("Briefings", sup ? "Give a briefing and see who signed" : "Briefings to read and sign", "/briefings"),
      link("Training and certifications", null, sup ? "/training/manage" : "/training"),
      link("Stop work", "Anyone can stop work when something looks unsafe", "/stop-work"),
      link("Incidents", "Injuries, intrusions, damage and serious near misses", "/incidents"),
      link("Announcements", null, "/announcements"),
      link("Safety documents", "Site plans, emergency plans, traffic-control plans", "/documents"),
      sup ? null : link("My reports", null, "/hazards?view=mine")),
    sup ? section(t("Supervisors"), h("div", { class: "list" },
      link("Jobsites", null, "/sites"),
      link("Safety operations", "Every jobsite at once", "/ops"),
      link("Insights", "Trends, rates and exports", "/insights"),
      link("Toolbox talk library", null, "/talks"),
      link("Invite people", "Single invites or a spreadsheet import", "/team/invite"),
      admin ? link("Company settings", "Escalation, missing check-ins, weather limits, retention", "/settings") : null,
      admin ? link("Activity log", "Who changed what, and when", "/audit") : null)) : null,
    extra));
}

// ---- Schedule ------------------------------------------------------------------

async function scheduleScreen(params) {
  const sup = isSupervisor();
  const weekOffset = Number(params.get("week") || 0);
  const from = startOfDay();
  from.setDate(from.getDate() + weekOffset * 7);
  const to = new Date(from.getTime() + 7 * 864e5);
  const { shifts } = await api.get("/shifts?from=" + encodeURIComponent(from.toISOString()) + "&to=" + encodeURIComponent(to.toISOString()) + (sup && params.get("mine") === "1" ? "&mine=1" : ""));
  const status = errorBox();
  const days = Array.from({ length: 7 }, (_, i) => new Date(from.getTime() + i * 864e5));
  const card = (s) => {
    const el = h("a", {
      class: "shift-card" + (s.status === "cancelled" ? " is-cancelled" : "") + (s.needsAck ? " needs-ack" : ""), href: "#/schedule/" + s.id,
      draggable: sup && s.status === "scheduled" ? "true" : null, dataset: { id: s.id, start: s.startsAt, end: s.endsAt },
    },
    h("strong", {}, timeRange(s.startsAt, s.endsAt)),
    h("span", {}, s.jobsiteName), s.crewName ? h("span", {}, s.crewName) : null,
    s.status === "cancelled" ? h("span", { class: "badge status" }, t("Cancelled")) : null,
    s.needsAck ? h("span", { class: "badge sev-warning" }, t("Changed: confirm")) : null,
    s.myCallout ? h("span", { class: "badge status" }, t("You are out")) : null,
    sup ? h("span", {}, t("{n} working", { n: s.headcount })) : null);
    el.addEventListener("dragstart", (e) => e.dataTransfer.setData("text/plain", s.id));
    return el;
  };
  const columns = h("div", { class: "week" }, days.map((d) => {
    const col = h("section", { class: "day", "aria-label": dayLabel(d) }, h("h3", {}, dayLabel(d)),
      shifts.filter((s) => new Date(s.startsAt).toDateString() === d.toDateString()).map(card));
    if (sup) {
      // Drag a shift to another day on a desktop to move it, keeping its times.
      col.addEventListener("dragover", (e) => { e.preventDefault(); col.classList.add("is-over"); });
      col.addEventListener("dragleave", () => col.classList.remove("is-over"));
      col.addEventListener("drop", (event) => { event.preventDefault(); const dropped = event.dataTransfer.getData("text/plain"); act(status, async () => {
        col.classList.remove("is-over");
        const shift = shifts.find((s) => s.id === dropped);
        if (!shift) return;
        const start = new Date(shift.startsAt);
        const moved = new Date(d); moved.setHours(start.getHours(), start.getMinutes(), 0, 0);
        const delta = moved - start;
        if (!delta) return;
        await api.put("/shifts/" + shift.id, { startsAt: new Date(start.getTime() + delta).toISOString(), endsAt: new Date(Date.parse(shift.endsAt) + delta).toISOString() });
        toast(t("Shift moved. The crew is asked to confirm."));
        render();
      })(); });
    }
    return col;
  }));
  const copyForm = sup ? h("form", { class: "plate" },
    h("p", { class: "sign-title" }, t("Copy a day's roster")),
    h("div", { class: "grid-2" }, field(t("Copy from"), input("from", { type: "date", required: true })), field(t("To"), input("to", { type: "date", required: true }))),
    h("button", { class: "btn plain", type: "submit" }, t("Copy shifts"))) : null;
  if (copyForm) submitter(copyForm, async (d) => {
    const r = await api.post("/shifts/copy", { fromStart: new Date(d.from + "T00:00").toISOString(), toStart: new Date(d.to + "T00:00").toISOString() });
    toast(t("{n} shifts copied.", { n: r.created })); render();
  });
  const nav = h("div", { class: "row-actions" },
    h("a", { class: "btn plain small", href: "#/schedule?week=" + (weekOffset - 1) }, t("Previous week")),
    weekOffset ? h("a", { class: "btn plain small", href: "#/schedule" }, t("This week")) : null,
    h("a", { class: "btn plain small", href: "#/schedule?week=" + (weekOffset + 1) }, t("Next week")));
  paint(screen({ title: t("Schedule"), back: "/work", wide: true, lead: sup ? t("Drag a shift to another day on a computer to move it. People are asked to confirm changes.") : t("Shifts your foreman put you on. Confirm changes so they know you saw them.") },
    nav, status,
    sup ? h("div", { class: "row-actions", style: "margin:14px 0" },
      h("a", { class: "btn", href: "#/schedule/new" }, t("Add shifts")),
      h("a", { class: "btn plain", href: "#/me/availability" }, t("Availability"))) : h("div", { class: "row-actions", style: "margin:14px 0" }, h("a", { class: "btn plain", href: "#/me/availability" }, t("Days I can't work"))),
    shifts.length ? columns : empty(t("No shifts this week.")),
    copyForm));
}

async function newShifts() {
  if (!isSupervisor()) return go("/schedule");
  const [sites, { crews }] = await Promise.all([jobsiteOptions(), api.get("/crews")]);
  const start = new Date(); start.setDate(start.getDate() + 1); start.setHours(7, 0, 0, 0);
  const end = new Date(start); end.setHours(15, 30);
  const form = h("form", { class: "plate" },
    field(t("Jobsite"), select("jobsiteId", sites.map((s) => [s.id, s.name]), state.home?.jobsite?.id)),
    h("fieldset", { style: "border:0;padding:0" }, h("legend", { class: "label" }, t("Crews")),
      crews.length ? crews.map((c) => h("label", { class: "check" }, h("input", { type: "checkbox", name: "crew", value: c.id }), h("span", {}, c.name + " · " + t("{n} people", { n: c.members.length }))))
        : hint(t("No crews yet. Add a crew first, or add people to the shift afterwards."))),
    h("div", { class: "grid-2" }, field(t("Starts"), input("startsAt", { type: "datetime-local", required: true, value: localInput(start.toISOString()) })),
      field(t("Ends"), input("endsAt", { type: "datetime-local", required: true, value: localInput(end.toISOString()) }))),
    field(t("Repeat for the next"), select("repeatDays", [["0", t("Just this day")], ["4", t("5 days")], ["6", t("7 days")], ["13", t("14 days")], ["27", t("28 days")]], "0")),
    check("skipWeekends", t("Skip Saturdays and Sundays"), true),
    field(t("Notes for the crew"), h("textarea", { name: "notes", maxlength: 500 })),
    h("button", { class: "btn block big", type: "submit" }, t("Add shifts")));
  submitter(form, async (d) => {
    const crewIds = [...form.querySelectorAll('input[name="crew"]:checked')].map((el) => el.value);
    const r = await api.post("/shifts", {
      jobsiteId: d.jobsiteId, crewIds: crewIds.length ? crewIds : [null], startsAt: toIso(d.startsAt), endsAt: toIso(d.endsAt),
      repeatDays: Number(d.repeatDays), skipWeekends: d.skipWeekends, notes: d.notes, tzOffsetMinutes: new Date().getTimezoneOffset(),
    });
    toast(t("{n} shifts added. The crew was told.", { n: r.created }));
    go("/schedule");
  });
  paint(screen({ title: t("Add shifts"), back: "/schedule" }, form));
}

async function shiftScreen(shiftId) {
  const sup = isSupervisor();
  const { shifts } = await api.get("/shifts?from=" + encodeURIComponent(new Date(Date.now() - 60 * 864e5).toISOString()) + "&to=" + encodeURIComponent(new Date(Date.now() + 120 * 864e5).toISOString()));
  const s = shifts.find((x) => x.id === shiftId);
  if (!s) return paint(screen({ title: t("Shift"), back: "/schedule" }, empty(t("This shift is not on your schedule."))));
  const status = errorBox();
  const parts = [h("div", { class: "guide" },
    h("p", { class: "sign-title" }, timeRange(s.startsAt, s.endsAt)),
    h("p", { style: "margin:0" }, [s.jobsiteName, s.crewName].filter(Boolean).join(" · ")),
    s.notes ? h("p", { style: "white-space:pre-wrap" }, s.notes) : null,
    s.status === "cancelled" ? h("p", { style: "font-weight:900" }, t("Cancelled")) : null),
  h("div", { class: "row-actions", style: "margin-top:12px" }, h("a", { class: "btn plain small", href: "#/sites/" + s.jobsiteId }, t("Jobsite details"))), status];
  if (s.needsAck) parts.push(h("button", { class: "btn block big", type: "button", style: "margin-top:14px", onClick: act(status, async () => { await api.post("/shifts/" + s.id + "/ack"); toast(t("Confirmed.")); render(); }) }, t("I saw the change")));
  if (s.mine && !s.myCallout && s.status === "scheduled") {
    const reason = input("reason", { maxlength: 300, placeholder: t("Optional") });
    parts.push(...section(t("Can't make it?"), h("div", { class: "plate" }, field(t("Reason"), reason),
      h("button", { class: "btn plain", type: "button", onClick: act(status, async () => { await api.post("/shifts/" + s.id + "/callout", { reason: reason.value }); toast(t("Your foreman was told.")); render(); }) }, t("Tell my foreman I'm out")))));
  }
  if (sup) {
    const { members } = await api.get("/company/members");
    const active = members.filter((m) => m.status === "active");
    parts.push(...section(t("People"), h("div", { class: "list" }, s.people.map((p) => row({
      title: p.name, detail: [p.calledOut !== null ? t("Out") + (p.calledOut ? ": " + p.calledOut : "") : t("Working"), s.version > 1 ? (p.acknowledged ? t("Confirmed change") : t("Has not confirmed change")) : null].filter(Boolean).join(" · "),
      icon: p.calledOut !== null ? { class: "sev-warning", text: t("Out") } : null,
    })))));
    for (const c of s.callouts.filter((x) => !x.replacementUserId)) {
      const who = select("userId", [["", t("Choose a replacement")], ...active.filter((m) => !s.people.some((p) => p.userId === m.id)).map((m) => [m.id, m.name])], "");
      parts.push(h("div", { class: "plate" }, h("p", { class: "sign-title" }, t("Replace {name}", { name: c.name })), who,
        h("button", { class: "btn plain small", type: "button", style: "margin-top:8px", onClick: act(status, async () => {
          if (!who.value) throw new Error(t("Choose a replacement."));
          const r = await api.post("/callouts/" + c.id + "/replace", { userId: who.value });
          toast(r.warning || t("Replacement added and told.")); render();
        }) }, t("Assign"))));
    }
    const add = select("userId", [["", t("Add a person to this shift")], ...active.filter((m) => !s.people.some((p) => p.userId === m.id)).map((m) => [m.id, m.name])], "", { "aria-label": t("Add a person to this shift") });
    add.addEventListener("change", act(status, async () => { if (add.value) { await api.post("/shifts/" + s.id + "/people", { userId: add.value }); render(); } }));
    if (s.status === "scheduled") {
      const edit = h("form", { class: "plate" },
        h("div", { class: "grid-2" }, field(t("Starts"), input("startsAt", { type: "datetime-local", value: localInput(s.startsAt), required: true })),
          field(t("Ends"), input("endsAt", { type: "datetime-local", value: localInput(s.endsAt), required: true }))),
        field(t("Notes"), h("textarea", { name: "notes", maxlength: 500 }, s.notes ?? "")),
        h("button", { class: "btn plain", type: "submit" }, t("Save change")));
      submitter(edit, async (d) => { await api.put("/shifts/" + s.id, { startsAt: toIso(d.startsAt), endsAt: toIso(d.endsAt), notes: d.notes }); toast(t("Saved. The crew is asked to confirm.")); render(); });
      parts.push(add, ...section(t("Change this shift"), edit,
        h("button", { class: "btn ghost block", type: "button", style: "margin-top:12px", onClick: act(status, async () => { if (confirm(t("Cancel this shift?"))) { await api.post("/shifts/" + s.id + "/cancel"); render(); } }) }, t("Cancel shift"))));
    }
  }
  paint(screen({ title: t("Shift"), back: "/schedule" }, parts));
}

async function availabilityScreen() {
  const { availability } = await api.get("/availability");
  const form = h("form", { class: "plate" },
    field(t("Day"), input("day", { type: "date", required: true })),
    field(t("Can you work?"), select("available", [["false", t("I can't work this day")], ["true", t("I can work this day")]], "false")),
    field(t("Note"), input("note", { maxlength: 200 })),
    h("button", { class: "btn", type: "submit" }, t("Save")));
  submitter(form, async (d) => { await api.put("/me/availability", { day: d.day, available: d.available === "true", note: d.note }); toast(t("Saved.")); render(); });
  const mine = availability.filter((a) => a.userId === state.me.user.id);
  const others = availability.filter((a) => a.userId !== state.me.user.id);
  paint(screen({ title: t("Availability"), back: "/schedule", lead: t("Tell your foreman about days you can't work. They see it when they assign replacements.") },
    form,
    ...section(t("Your days"), mine.length ? h("div", { class: "list" }, mine.map((a) => row({ title: a.day, detail: (a.available ? t("Available") : t("Not available")) + (a.note ? " · " + a.note : ""),
      badge: h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: async () => { await api.put("/me/availability", { day: a.day, clear: true }); render(); } }, t("Remove")) }))) : empty(t("None set."))),
    isSupervisor() && others.length ? section(t("Your team"), h("div", { class: "list" }, others.map((a) => row({ title: a.name + " · " + a.day, detail: (a.available ? t("Available") : t("Not available")) + (a.note ? " · " + a.note : "") })))) : null));
}

async function attendanceScreen() {
  const { attendance } = await api.get("/me/attendance");
  paint(screen({ title: t("My attendance"), back: "/me", lead: t("Your check-ins for the last 30 days.") },
    attendance.length ? h("div", { class: "list" }, attendance.map((a) => row({
      title: a.jobsiteName, detail: [when(a.checkedInAt) + (a.checkedOutAt ? " – " + when(a.checkedOutAt) : " · " + t("Still checked in")), a.hours != null ? t("{n} hours", { n: a.hours }) : null].filter(Boolean).join(" · "),
    }))) : empty(t("No check-ins yet."))));
}

// ---- Checklists and readiness -----------------------------------------------------

async function checklistsScreen() {
  const sup = isSupervisor();
  const [{ templates, starterNote }, { runs }] = await Promise.all([api.get("/checklists/templates"), api.get("/checklists/runs")]);
  const site = state.home?.jobsite;
  const pending = runs.filter((r) => r.approval === "pending");
  paint(screen({ title: t("Checklists"), back: "/work", lead: site ? t("For {site}", { site: site.name }) : null },
    sup && pending.length ? section(t("Waiting for your approval"), h("div", { class: "list" }, pending.map((r) => row({ title: t(r.templateName), detail: [r.jobsiteName, r.userName, when(r.completedAt)].join(" · "), href: "#/checklists/runs/" + r.id })))) : null,
    ...section(t("Start a checklist"), h("div", { class: "list" }, templates.map((tp) => row({
      title: t(tp.name), detail: [tp.requiredDaily ? t("Required every shift") : null, tp.requiresApproval ? t("Needs supervisor approval") : null, t("{n} questions", { n: tp.items.length }), "v" + tp.version].filter(Boolean).join(" · "),
      href: "#/checklists/do/" + tp.id + (site ? "?site=" + site.id : ""),
    })))),
    hint(starterNote),
    sup ? h("div", { class: "row-actions", style: "margin-top:12px" },
      h("a", { class: "btn plain", href: "#/checklists/edit/new" }, t("New checklist")),
      site ? h("a", { class: "btn plain", href: "#/sites/" + site.id + "/readiness" }, t("Jobsite readiness")) : null,
      h("button", { class: "btn ghost", type: "button", onClick: async () => toast(t("Saved {name}", { name: await download("/exports/checklists.csv") })) }, t("Export CSV"))) : null,
    ...section(sup ? t("Recent") : t("Your recent checklists"), runs.length ? h("div", { class: "list" }, runs.slice(0, 30).map((r) => row({
      title: t(r.templateName), detail: [r.jobsiteName, r.userName, when(r.completedAt), r.approval !== "not_required" ? t(READY_LABEL[r.approval === "pending" ? "pending_approval" : r.approval] ?? r.approval) : null].filter(Boolean).join(" · "),
      icon: r.result === "fail" ? { class: "sev-high", text: t("Failed") } : { class: "status", text: t("Passed") }, href: "#/checklists/runs/" + r.id,
    }))) : empty(t("None yet.")))));
}

function visibleIds(items, answers) {
  const visible = new Set();
  for (const item of items) if (!item.showIf || (visible.has(item.showIf.id) && answers[item.showIf.id]?.answer === item.showIf.equals)) visible.add(item.id);
  return visible;
}

async function doChecklist(templateId, params) {
  const [{ template }, sites] = await Promise.all([api.get("/checklists/templates/" + templateId), jobsiteOptions()]);
  const siteId = params.get("site") || state.home?.jobsite?.id || sites[0]?.id;
  if (!sites.length) return paint(screen({ title: t(template.name), back: "/checklists" }, empty(t("There is no jobsite yet."))));
  const startedAt = new Date().toISOString();
  const runId = crypto.randomUUID();
  const answers = {};
  const blocks = new Map();
  const pickers = new Map();
  const refresh = () => {
    const visible = visibleIds(template.items, answers);
    for (const [itemId, el] of blocks) el.hidden = !visible.has(itemId);
  };
  const itemBlock = (item) => {
    const name = "q-" + item.id;
    let control;
    if (item.type === "text") {
      control = h("textarea", { name, "aria-label": item.text, maxlength: 1000, style: "min-height:70px", onInput: (e) => { answers[item.id] = { answer: e.target.value }; } });
    } else {
      const options = item.type === "pfna" ? [["pass", "Pass"], ["fail", "Fail"], ["na", "N/A"]] : [["yes", "Yes"], ["no", "No"]];
      control = h("div", { class: "choices three" }, options.map(([value, label]) => h("label", { class: "choice" + (value === "fail" ? " fail" : "") },
        h("input", { type: "radio", name, value, onChange: () => { answers[item.id] = { ...(answers[item.id] || {}), answer: value }; note.hidden = value !== "fail"; refresh(); } }),
        h("span", {}, t(label)))));
    }
    const note = h("div", { hidden: true }, field(t("What is wrong? A corrective action is opened for it."), h("textarea", { maxlength: 500, style: "min-height:60px", onInput: (e) => { answers[item.id] = { ...(answers[item.id] || {}), note: e.target.value }; } })));
    let photos = null;
    if (item.photoRequired) {
      photos = photoPicker({ entity: "checklist_run", entityId: runId, itemId: item.id, remote: false, title: t("Photo required") });
      pickers.set(item.id, photos);
    }
    const el = h("fieldset", { class: "question" }, h("legend", {}, t(item.text) + (item.required ? "" : " " + t("(optional)"))), control, note, photos);
    blocks.set(item.id, el);
    return el;
  };
  const form = h("form", { class: "plate" },
    sites.length > 1 ? field(t("Jobsite"), select("jobsiteId", sites.map((s) => [s.id, s.name]), siteId)) : h("input", { type: "hidden", name: "jobsiteId", value: siteId }),
    template.items.map(itemBlock),
    field(t("Sign with your full name"), input("signatureName", { required: true, maxlength: 80, value: signatureName(), autocomplete: "name" }), t("Your typed name and the time are your electronic signature.")),
    h("button", { class: "btn block big", type: "submit" }, t("Finish and sign")));
  refresh();
  submitter(form, async (d) => {
    const visible = visibleIds(template.items, answers);
    const missing = template.items.find((i) => i.required && visible.has(i.id) && !answers[i.id]?.answer);
    if (missing) throw new Error(t("Answer: {q}", { q: t(missing.text) }));
    const noPhoto = template.items.find((i) => i.photoRequired && visible.has(i.id) && answers[i.id]?.answer !== "na" && !pickers.get(i.id)?.count());
    if (noPhoto) throw new Error(t("Add a photo for: {q}", { q: t(noPhoto.text) }));
    const body = { id: runId, templateId: template.id, jobsiteId: d.jobsiteId, answers, signatureName: d.signatureName, startedAt, completedAt: new Date().toISOString() };
    const r = await send("checklist", "POST", "/checklists/runs", body, t("Checklist") + ": " + t(template.name));
    await releaseUploads("checklist_run", runId);
    if (r.sent) { toast(r.data.run.result === "fail" ? t("Saved. Failed items were sent to your supervisors as corrective actions.") : t("Checklist saved.")); go("/checklists/runs/" + runId); }
    else { toast(t("No signal. Checklist saved on this phone and will send automatically.")); go("/checklists"); }
  });
  paint(screen({ title: t(template.name), back: "/checklists", lead: t("Answer what you can see. Fail anything that is not right; JORDAN opens a corrective action for it.") }, form));
}

async function runScreen(runId) {
  const { run, actions } = await api.get("/checklists/runs/" + runId);
  const status = errorBox();
  const answerText = { pass: "Pass", fail: "Fail", na: "N/A", yes: "Yes", no: "No" };
  const parts = [
    h("div", { class: "row-actions", style: "margin-bottom:12px" },
      run.result === "fail" ? badge("sev", "high", t("{n} failed", { n: run.failedCount })) : h("span", { class: "badge status" }, t("Passed")),
      run.approval !== "not_required" ? h("span", { class: "badge status" }, t(READY_LABEL[run.approval === "pending" ? "pending_approval" : run.approval] ?? run.approval)) : null),
    h("div", { class: "plate" },
      h("p", { class: "muted", style: "margin-top:0" }, [run.jobsiteName, t("Signed by {name}", { name: run.signatureName }), when(run.completedAt), "v" + run.templateVersion].join(" · ")),
      h("ol", { class: "answers" }, run.items.filter((i) => run.answers[i.id]).map((i) => h("li", { class: run.answers[i.id].answer === "fail" ? "is-fail" : "" },
        h("span", {}, t(i.text)), h("strong", {}, t(answerText[run.answers[i.id].answer] ?? run.answers[i.id].answer)), run.answers[i.id].note ? h("small", {}, run.answers[i.id].note) : null)))),
    run.approverName ? hint(t("{decision} by {name} {time}", { decision: t(run.approval === "approved" ? "Approved" : "Rejected"), name: run.approverName, time: when(run.approvedAt) }) + (run.approvalNote ? ": " + run.approvalNote : "")) : null,
    ...section(t("Photos"), h("div", { class: "plate" }, photoPicker({ entity: "checklist_run", entityId: runId, admin: state.me.role === "admin" }))),
    actions.length ? section(t("Corrective actions opened"), h("div", { class: "list" }, actions.map((a) => row({ title: t(a.category), detail: a.note, href: "#/hazards/" + a.id })))) : null,
    status,
  ];
  if (isSupervisor() && run.approval === "pending") {
    const note = input("note", { maxlength: 500, placeholder: t("Required to reject") });
    parts.push(...section(t("Approval"), h("div", { class: "plate" }, field(t("Note"), note), h("div", { class: "row-actions" },
      h("button", { class: "btn", type: "button", onClick: act(status, async () => { await api.post("/checklists/runs/" + runId + "/approval", { decision: "approved", note: note.value }); render(); }) }, t("Approve")),
      h("button", { class: "btn ghost", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { await api.post("/checklists/runs/" + runId + "/approval", { decision: "rejected", note: note.value }); render(); }) }, t("Reject"))))));
  }
  parts.push(h("button", { class: "btn plain block", type: "button", style: "margin-top:16px", onClick: () => print() }, t("Print or save as PDF")));
  paint(screen({ title: t(run.templateName), back: "/checklists" }, parts));
}

async function editChecklist(familyId) {
  if (!isSupervisor()) return go("/checklists");
  let template = { name: "", kind: "custom", items: [{ id: "q1", text: "", type: "pfna", required: true }], requiredDaily: false, requiresApproval: false };
  if (familyId !== "new") template = (await api.get("/checklists/templates?familyId=" + familyId)).templates[0];
  const list = h("div", { class: "stack" });
  const items = template.items.map((i) => ({ ...i }));
  const draw = () => list.replaceChildren(...items.map((item, index) => {
    const conditionOptions = [["", t("Always show")], ...items.slice(0, index).filter((x) => x.type !== "text").flatMap((x) =>
      (x.type === "yesno" ? ["yes", "no"] : ["pass", "fail", "na"]).map((v) => [x.id + "=" + v, t("Only if \"{q}\" is {v}", { q: x.text.slice(0, 40), v })]))];
    return h("div", { class: "question" },
      field(t("Question {n}", { n: index + 1 }), input("q", { value: item.text, maxlength: 200, onInput: (e) => { item.text = e.target.value; } })),
      h("div", { class: "grid-2" },
        select("type", [["pfna", t("Pass / Fail / N/A")], ["yesno", t("Yes / No")], ["text", t("Written answer")]], item.type, { "aria-label": t("Answer type"), onChange: (e) => { item.type = e.target.value; draw(); } }),
        select("cond", conditionOptions, item.showIf ? item.showIf.id + "=" + item.showIf.equals : "", { "aria-label": t("Condition"), onChange: (e) => { const [qid, v] = e.target.value.split("="); item.showIf = qid ? { id: qid, equals: v } : undefined; } })),
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: item.required !== false, onChange: (e) => { item.required = e.target.checked; } }), h("span", {}, t("Required"))),
      h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: () => { items.splice(index, 1); draw(); } }, t("Remove question")));
  }));
  draw();
  const form = h("form", { class: "plate" },
    field(t("Checklist name"), input("name", { required: true, maxlength: 100, value: template.name })),
    field(t("Kind"), select("kind", [["custom", t("Custom")], ["pre_shift", t("Pre-shift")], ["opening", t("Jobsite opening")], ["traffic_control", t("Traffic control")], ["barrier", t("Barrier")], ["ppe", t("PPE")], ["equipment", t("Equipment")], ["end_shift", t("End of shift")]], template.kind)),
    check("requiredDaily", t("Required before every shift (counts toward jobsite readiness)"), template.requiredDaily),
    check("requiresApproval", t("A supervisor must approve it"), template.requiresApproval),
    list,
    h("button", { class: "btn plain", type: "button", onClick: () => { items.push({ id: "q" + Date.now().toString(36), text: "", type: "pfna", required: true }); draw(); } }, t("Add question")),
    h("button", { class: "btn block big", type: "submit", style: "margin-top:14px" }, familyId === "new" ? t("Save checklist") : t("Save as new version")),
    familyId !== "new" ? h("button", { class: "btn ghost block", type: "button", style: "margin-top:10px;color:var(--plate-ink)", onClick: async () => { if (confirm(t("Archive this checklist?"))) { await api.post("/checklists/families/" + familyId + "/archive"); go("/checklists"); } } }, t("Archive")) : null);
  submitter(form, async (d) => {
    const body = { name: d.name, kind: d.kind, requiredDaily: d.requiredDaily, requiresApproval: d.requiresApproval, items };
    familyId === "new" ? await api.post("/checklists/templates", body) : await api.put("/checklists/templates/" + familyId, body);
    toast(t("Checklist saved. Past results keep the version they used."));
    go("/checklists");
  });
  paint(screen({ title: familyId === "new" ? t("New checklist") : t("Edit checklist"), back: "/checklists" }, form));
}

async function readinessScreen(siteId) {
  const r = await api.get("/jobsites/" + siteId + "/readiness");
  const status = errorBox();
  const form = h("form", { class: "plate" },
    field(t("Note"), h("textarea", { name: "note", maxlength: 1000 }), r.blockers.length ? t("Required: say why work can start with the open items listed above.") : null),
    h("button", { class: "btn block", type: "submit" }, t("Record readiness sign-off")));
  submitter(form, async (d) => { await api.post("/jobsites/" + siteId + "/readiness", d); toast(t("Sign-off recorded.")); render(); });
  paint(screen({ title: t("Jobsite readiness"), back: "/sites/" + siteId, lead: t(r.reminder) },
    r.shift ? hint(t("Shift {time}", { time: timeRange(r.shift.startsAt, r.shift.endsAt) })) : hint(t("No shift right now. Showing the last 16 hours.")),
    h("div", { class: "list" }, r.checks.map((c) => row({
      title: t(c.name), detail: [t(READY_LABEL[c.status]), c.by, c.completedAt ? when(c.completedAt) : null].filter(Boolean).join(" · "),
      icon: c.status === "done" ? { class: "status", text: t("Done") } : { class: c.status === "failed" ? "sev-high" : "sev-warning", text: t(READY_LABEL[c.status]) },
      href: c.runId ? "#/checklists/runs/" + c.runId : "#/checklists/do/" + c.templateId + "?site=" + siteId,
    }))),
    r.blockers.length ? h("div", { class: "warning-sign", style: "margin-top:14px" }, h("p", { class: "sign-title" }, t("Open items")), h("ul", {}, r.blockers.map((b) => h("li", {}, b)))) : null,
    r.approval ? h("div", { class: "guide", style: "margin-top:14px" }, h("p", { class: "sign-title" }, t("Signed off")),
      h("p", { style: "margin:0" }, t("{name} at {time}", { name: r.approval.approvedBy, time: when(r.approval.approvedAt) }) + (r.approval.note ? ": " + r.approval.note : ""))) : null,
    status,
    isSupervisor() && !r.stopWork && !r.emergencyId ? section(t("Sign off"), form) : null));
}

// ---- Briefings, talks and training ---------------------------------------------------

async function briefingsScreen() {
  const { briefings } = await api.get("/briefings");
  paint(screen({ title: t("Briefings"), back: "/work" },
    isSupervisor() ? h("div", { class: "row-actions", style: "margin-bottom:14px" }, h("a", { class: "btn", href: "#/briefings/new" }, t("Give a briefing")), h("a", { class: "btn plain", href: "#/talks" }, t("Talk library"))) : null,
    briefings.length ? h("div", { class: "list" }, briefings.map((b) => row({
      title: b.title, detail: [b.jobsiteName, b.givenBy, when(b.givenAt), isSupervisor() ? t("{a} of {b} signed", { a: b.signed, b: b.expected }) : null].filter(Boolean).join(" · "),
      icon: b.needsMySignature ? { class: "sev-warning", text: t("Sign") } : b.mySignedAt ? { class: "status", text: t("Signed") } : null, href: "#/briefings/" + b.id,
    }))) : empty(t("No briefings yet."))));
}

async function newBriefing(params) {
  if (!isSupervisor()) return go("/briefings");
  const [sites, { crews }, { talks }] = await Promise.all([jobsiteOptions(), api.get("/crews"), api.get("/talks")]);
  const form = h("form", { class: "plate" },
    field(t("Jobsite"), select("jobsiteId", sites.map((s) => [s.id, s.name]), state.home?.jobsite?.id)),
    field(t("Who"), select("crewId", [["", t("Everyone at this jobsite")], ...crews.map((c) => [c.id, c.name])], "")),
    field(t("Toolbox talk"), select("talkId", [["", t("Write my own")], ...talks.map((x) => [x.id, x.title])], params.get("talk") || "")),
    field(t("Title"), input("title", { maxlength: 120, placeholder: t("Leave empty to use the talk's title") })),
    field(t("What you covered"), h("textarea", { name: "body", maxlength: 8000, placeholder: t("Leave empty to use the talk") })),
    check("includeSiteHazards", t("Attach this jobsite's open hazards"), true),
    h("button", { class: "btn block big", type: "submit" }, t("Send for sign-off")));
  submitter(form, async (d) => {
    const r = await api.post("/briefings", { ...d, crewId: d.crewId || null, talkId: d.talkId || null, title: d.title || null, body: d.body || null });
    toast(t("Sent. Your crew signs on their phones."));
    go("/briefings/" + r.briefing.id);
  });
  paint(screen({ title: t("Give a briefing"), back: "/briefings", lead: t("Give the briefing in person. JORDAN records who attended and signed.") }, form));
}

async function briefingScreen(briefingId) {
  const { briefing: b } = await api.get("/briefings/" + briefingId);
  const status = errorBox();
  const parts = [
    h("div", { class: "plate" },
      h("p", { class: "muted", style: "margin-top:0" }, [b.jobsiteName, b.crewName, t("Given by {name}", { name: b.givenBy }), when(b.givenAt)].filter(Boolean).join(" · ")),
      h("div", { class: "prose" }, b.body)),
    b.siteHazards.length ? section(t("Open hazards at this jobsite"), h("div", { class: "list" }, b.siteHazards.map((x) => row({ title: t(x.category), detail: x.note, icon: { class: "sev-" + x.severity, text: t(SEVERITY_LABEL[x.severity]) } })))) : null,
    status,
  ];
  if (b.mySignoff) parts.push(hint(t("You signed at {time}.", { time: when(b.mySignoff.signedAt) })));
  else {
    const name = input("signatureName", { required: true, maxlength: 80, value: signatureName() });
    parts.push(h("div", { class: "plate" }, field(t("Sign with your full name"), name, t("Signing records that you attended and understood the briefing.")),
      h("button", { class: "btn block big", type: "button", onClick: act(status, async () => {
        const r = await send("signoff", "POST", "/briefings/" + b.id + "/sign", { signatureName: name.value, signedAt: new Date().toISOString() }, t("Briefing sign-off"));
        toast(r.sent ? t("Signed.") : t("No signal. Your signature will send when you reconnect."));
        render();
      }) }, t("I attended and understood"))));
  }
  if (b.attendance) parts.push(...section(t("Attendance: {a} of {b} signed", { a: b.counts.signed, b: b.counts.expected }), h("div", { class: "list" }, b.attendance.map((p) => row({
    title: p.name, detail: p.signedAt ? t("Signed {time} as {name}", { time: when(p.signedAt), name: p.signatureName }) : t("Not signed"),
    icon: p.signedAt ? { class: "status", text: t("Signed") } : { class: "sev-warning", text: t("Waiting") },
  })))));
  parts.push(h("button", { class: "btn plain block", type: "button", style: "margin-top:16px", onClick: () => print() }, t("Print or save as PDF")));
  paint(screen({ title: b.title, back: "/briefings" }, parts));
}

async function talksScreen() {
  const { talks } = await api.get("/talks");
  paint(screen({ title: t("Toolbox talks"), back: "/briefings" },
    isSupervisor() ? h("a", { class: "btn block", href: "#/talks/new", style: "margin-bottom:14px" }, t("Write a talk")) : null,
    h("div", { class: "list" }, talks.map((x) => row({ title: x.title, detail: (x.language === "es" ? "Español · " : "") + t("Updated {time}", { time: when(x.updatedAt) }), href: "#/talks/" + x.id })))));
}

async function editTalk(talkId) {
  const talk = talkId === "new" ? { title: "", body: "", language: "en" } : (await api.get("/talks")).talks.find((x) => x.id === talkId);
  if (!talk) return go("/talks");
  if (!isSupervisor()) {
    return paint(screen({ title: talk.title, back: "/talks" }, h("div", { class: "plate" }, h("div", { class: "prose" }, talk.body)), talk.hasQuiz ? quizLinks(talk.id) : null));
  }
  const form = h("form", { class: "plate" },
    field(t("Title"), input("title", { required: true, maxlength: 120, value: talk.title })),
    field(t("Language"), select("language", [["en", "English"], ["es", "Español"]], talk.language)),
    field(t("Talk"), h("textarea", { name: "body", required: true, maxlength: 8000, style: "min-height:260px" }, talk.body)),
    h("button", { class: "btn block", type: "submit" }, t("Save talk")),
    talkId !== "new" ? h("div", { class: "row-actions", style: "margin-top:12px" },
      h("a", { class: "btn plain", href: "#/briefings/new?talk=" + talkId }, t("Use in a briefing")),
      h("a", { class: "btn plain", href: "#/talks/" + talkId + "/quiz/edit" }, t("Knowledge check")),
      h("button", { class: "btn ghost", type: "button", style: "color:var(--plate-ink)", onClick: async () => { await api.put("/talks/" + talkId, { ...talk, archive: true }); go("/talks"); } }, t("Archive"))) : null);
  submitter(form, async (d) => { talkId === "new" ? await api.post("/talks", d) : await api.put("/talks/" + talkId, d); toast(t("Saved.")); go("/talks"); });
  paint(screen({ title: talkId === "new" ? t("Write a talk") : t("Edit talk"), back: "/talks" }, form));
}

async function trainingScreen() {
  const { assignments, certifications } = await api.get("/training");
  const status = errorBox();
  const certForm = h("form", { class: "plate" },
    field(t("Certification or qualification"), input("name", { required: true, maxlength: 120, placeholder: t("Example: Flagger certification") })),
    h("div", { class: "grid-2" }, field(t("Issued by"), input("issuer", { maxlength: 120 })), field(t("Number"), input("number", { maxlength: 60 }))),
    h("div", { class: "grid-2" }, field(t("Issued"), input("issuedOn", { type: "date" })), field(t("Expires"), input("expiresOn", { type: "date" }))),
    h("button", { class: "btn plain", type: "submit" }, t("Add")));
  submitter(certForm, async (d) => { await api.post("/certifications", d); toast(t("Added. A supervisor can verify it.")); render(); });
  const today = new Date().toISOString().slice(0, 10);
  paint(screen({ title: t("Training"), back: "/work" },
    ...section(t("Assigned to you"), assignments.length ? h("div", { class: "stack" }, assignments.map((a) => {
      const body = h("details", {}, h("summary", {}, t("Read")), h("div", { class: "prose" }, a.body));
      return h("div", { class: "plate" }, h("p", { class: "sign-title" }, a.title),
        h("p", { class: "muted", style: "margin:0" }, a.completedAt ? t("Completed {time}", { time: when(a.completedAt) }) : a.dueAt ? t("Due {time}", { time: when(a.dueAt) }) : t("No due date")),
        body,
        !a.completedAt && a.hasQuiz ? h("a", { class: "btn plain small", href: "#/talks/" + a.talkId + "/quiz?assignment=" + a.id, style: "margin-top:10px" }, t("Take the knowledge check")) : null,
        a.completedAt ? null : h("button", { class: "btn small", type: "button", style: "margin-top:10px", onClick: act(status, async () => {
          await api.post("/training/" + a.id + "/complete", { signatureName: signatureName() }); toast(t("Marked complete.")); render();
        }) }, t("I read and understood this")));
    })) : empty(t("No training assigned."))),
    status,
    ...section(t("Your certifications"), certifications.length ? h("div", { class: "list" }, certifications.map((c) => row({
      title: c.name, detail: [c.issuer, c.number, c.expiresOn ? (c.expiresOn < today ? t("Expired {d}", { d: c.expiresOn }) : t("Expires {d}", { d: c.expiresOn })) : null, c.verifiedAt ? t("Verified") : t("Not verified yet")].filter(Boolean).join(" · "),
      icon: c.expiresOn && c.expiresOn < today ? { class: "sev-critical", text: t("Expired") } : null,
    }))) : empty(t("None added.")), certForm)));
}

async function manageTraining() {
  if (!isSupervisor()) return go("/training");
  const [o, { talks }, { members }] = await Promise.all([api.get("/training/overview"), api.get("/talks"), api.get("/company/members")]);
  const status = errorBox();
  const form = h("form", { class: "plate" },
    field(t("Training"), select("talkId", talks.map((x) => [x.id, x.title]))),
    field(t("Assign to"), select("target", [["role:worker", t("Everyone with the worker role")], ["role:foreman", t("Everyone with the foreman role")],
      ...members.filter((m) => m.status === "active").map((m) => ["user:" + m.id, m.name])])),
    check("rule", t("Also assign to people who get this role later")),
    field(t("Due"), input("dueAt", { type: "date" })),
    h("button", { class: "btn", type: "submit" }, t("Assign")));
  submitter(form, async (d) => {
    const [kind, value] = d.target.split(":");
    const r = await api.post("/training/assign", { talkId: d.talkId, dueAt: d.dueAt ? new Date(d.dueAt + "T23:59").toISOString() : null, ...(kind === "role" ? { role: value, rule: d.rule } : { userIds: [value] }) });
    toast(t("Assigned to {n} people.", { n: r.assigned })); render();
  });
  const today = new Date().toISOString().slice(0, 10);
  paint(screen({ title: t("Training and certifications"), back: "/work", wide: true },
    h("div", { class: "stats" }, stat(o.counts.completed + "/" + o.counts.assigned, t("Training done")), stat(o.counts.overdue, t("Overdue"), o.counts.overdue > 0),
      stat(o.counts.certsExpired + o.counts.certsExpiringSoon, t("Certs expired or due in 30 days"), o.counts.certsExpired > 0)),
    h("div", { class: "row-actions", style: "margin:14px 0" }, h("a", { class: "btn plain", href: "#/training" }, t("My training")),
      h("button", { class: "btn ghost", type: "button", onClick: async () => toast(t("Saved {name}", { name: await download("/exports/training.csv") })) }, t("Export CSV"))),
    ...section(t("Assign training"), form), status,
    o.rules.length ? section(t("Role requirements"), h("div", { class: "list" }, o.rules.map((r) => row({ title: r.title, detail: t("Required for {role}", { role: t(r.role) }) })))) : null,
    ...section(t("Certifications"), o.certifications.length ? h("div", { class: "list" }, o.certifications.map((c) => row({
      title: c.holder + " · " + c.name, detail: [c.issuer, c.number, c.expiresOn ? (c.expiresOn < today ? t("Expired {d}", { d: c.expiresOn }) : t("Expires {d}", { d: c.expiresOn })) : t("No expiry"), c.verifiedAt ? t("Verified") : null].filter(Boolean).join(" · "),
      icon: c.expiresOn && c.expiresOn < today ? { class: "sev-critical", text: t("Expired") } : null,
      badge: c.verifiedAt ? h("span") : h("button", { class: "btn plain small", type: "button", onClick: act(status, async () => { await api.post("/certifications/" + c.id, { verify: true }); render(); }) }, t("Verify")),
    }))) : empty(t("No certifications recorded."))),
    ...section(t("Assignments"), o.assignments.length ? h("div", { class: "list" }, o.assignments.slice(0, 200).map((a) => row({
      title: a.name + " · " + a.title, detail: a.completedAt ? t("Completed {time}", { time: when(a.completedAt) }) : a.dueAt ? t("Due {time}", { time: when(a.dueAt) }) : t("Not done"),
      icon: !a.completedAt && a.dueAt && a.dueAt < new Date().toISOString() ? { class: "sev-warning", text: t("Overdue") } : null,
    }))) : empty(t("Nothing assigned yet.")))));
}

// ---- Incidents ------------------------------------------------------------------------

async function incidentsScreen() {
  const { incidents } = await api.get("/incidents");
  paint(screen({ title: t("Incidents"), back: "/work", lead: t("Injuries, vehicle intrusions, crashes, damage and serious near misses. Injury records are restricted to admins and the investigator.") },
    h("a", { class: "btn hazard block", href: "#/incidents/new", style: "margin-bottom:14px" }, t("Report an incident")),
    isSupervisor() ? h("button", { class: "btn ghost", type: "button", style: "margin-bottom:14px", onClick: async () => toast(t("Saved {name}", { name: await download("/exports/incidents.csv") })) }, t("Export CSV")) : null,
    incidents.length ? h("div", { class: "list" }, incidents.map((i) => row({
      title: i.summary, detail: [t(i.typeLabel), i.jobsiteName, when(i.occurredAt), t(INCIDENT_STATUS[i.status]), i.restricted ? t("Restricted") : null].filter(Boolean).join(" · "),
      icon: { class: "sev-" + i.severity, text: t(SEVERITY_LABEL[i.severity]) }, href: "#/incidents/" + i.id,
    }))) : empty(t("No incidents you can see."))));
}

async function newIncident(params) {
  const [sites, cfg] = await Promise.all([jobsiteOptions(), api.get("/company/settings").catch(() => ({}))]);
  const form = h("form", { class: "plate" },
    field(t("What kind?"), select("type", [["vehicle_intrusion", t("Vehicle intrusion")], ["injury", t("Worker injury")], ["crash", t("Crash in or near the work zone")],
      ["property_damage", t("Property or equipment damage")], ["near_miss", t("Serious near miss")], ["environmental", t("Environmental release")], ["other", t("Other")]], params.get("type") || "vehicle_intrusion")),
    field(t("Jobsite"), select("jobsiteId", sites.map((s) => [s.id, s.name]), params.get("site") || state.home?.jobsite?.id)),
    field(t("When it happened"), input("occurredAt", { type: "datetime-local", required: true, value: localInput(new Date().toISOString()) })),
    field(t("How serious?"), select("severity", ["low", "medium", "high", "critical"].map((s) => [s, t(SEVERITY_LABEL[s])]), "high")),
    field(t("One-line summary"), input("summary", { required: true, maxlength: 200 })),
    field(t("What happened"), h("textarea", { name: "description", maxlength: 5000 })),
    check("restricted", t("Restrict this record to admins and the investigator (always on for injuries)")),
    h("button", { class: "btn hazard block big", type: "submit" }, t("Report incident")));
  submitter(form, async (d) => {
    const r = await api.post("/incidents", { ...d, occurredAt: toIso(d.occurredAt), emergencyId: params.get("emergency") || null, hazardId: params.get("hazard") || null });
    toast(t("Incident reported."));
    go("/incidents/" + r.incident.id);
  });
  paint(screen({ title: t("Report an incident"), back: "/incidents", lead: t("If anyone is hurt or in danger, call 911 and follow your emergency procedure first.") },
    isSupervisor() && cfg.jurisdiction ? h("details", { class: "plate", style: "margin-bottom:12px" }, h("summary", {}, t("Reporting rules in {state}", { state: cfg.jurisdiction.code })),
      h("p", {}, t(cfg.jurisdiction.summary)), hint(t(cfg.jurisdiction.caution)), h("a", { href: cfg.jurisdiction.link, target: "_blank", rel: "noopener" }, t("OSHA State Plans"))) : null,
    h("a", { class: "btn stop block", href: "tel:911", style: "margin-bottom:14px" }, t("Call 911")), form));
}

async function incidentScreen(incidentId) {
  const { incident: i, people, events, actions, factors } = await api.get("/incidents/" + incidentId);
  const status = errorBox();
  const post = (body) => act(status, async () => { await api.post("/incidents/" + incidentId, body); toast(t("Saved.")); render(); })();
  const parts = [
    h("div", { class: "row-actions", style: "margin-bottom:12px" }, badge("sev", i.severity, t(SEVERITY_LABEL[i.severity])), h("span", { class: "badge status" }, t(INCIDENT_STATUS[i.status])),
      i.restricted ? h("span", { class: "badge status" }, t("Restricted")) : null, i.legalHold ? h("span", { class: "badge status" }, t("Legal hold")) : null),
    h("div", { class: "plate" },
      h("p", { class: "muted", style: "margin-top:0" }, [t(i.typeLabel), i.jobsiteName, when(i.occurredAt), t("Reported by {name}", { name: i.reporterName })].join(" · ")),
      i.description ? h("div", { class: "prose" }, i.description) : null,
      h("p", { class: "muted", style: "margin-bottom:0" }, t("Investigator") + ": " + (i.investigatorName ?? t("Not assigned")) + " · " + t("Keep until {d}", { d: i.retainUntil })),
      i.emergencyId ? h("p", {}, h("a", { href: "#/emergency/" + i.emergencyId }, t("Linked emergency"))) : null,
      i.hazardId ? h("p", {}, h("a", { href: "#/hazards/" + i.hazardId }, t("Linked hazard report"))) : null),
    status,
  ];
  if (isSupervisor() && i.status !== "closed") {
    const { members } = await api.get("/company/members");
    const who = select("userId", [["", t("Choose an investigator")], ...members.filter((m) => m.status === "active" && m.role !== "worker").map((m) => [m.id, m.name])], i.investigatorUserId ?? "");
    parts.push(h("div", { class: "plate" }, field(t("Investigator"), who), h("button", { class: "btn plain small", type: "button", onClick: () => who.value && post({ action: "assign", userId: who.value }) }, t("Assign"))));
  }
  parts.push(...section(t("People and statements"), people.length ? h("div", { class: "list" }, people.map((p) => row({
    title: p.name + " · " + t(p.role === "witness" ? "Witness" : p.role === "injured" ? "Injured" : "Involved"),
    detail: [p.statement, p.injury ? t("Injury") + ": " + p.injury : null].filter(Boolean).join(" · "),
  }))) : empty(t("No one added yet."))));
  if (i.canInvestigate || isSupervisor()) {
    const personForm = h("form", { class: "plate" },
      h("div", { class: "grid-2" }, field(t("Name"), input("name", { required: true, maxlength: 80 })),
        field(t("Role"), select("role", [["witness", t("Witness")], ["involved", t("Involved")], ["injured", t("Injured")]], "witness"))),
      field(t("Statement"), h("textarea", { name: "statement", maxlength: 5000 })),
      i.canInvestigate ? field(t("Injury details (restricted)"), input("injury", { maxlength: 1000 })) : null,
      h("button", { class: "btn plain", type: "submit" }, t("Add person")));
    submitter(personForm, async (d) => { await api.post("/incidents/" + incidentId, { action: "person", ...d }); render(); });
    parts.push(personForm);
  }
  parts.push(...section(t("Investigation"), h("div", { class: "plate" },
    i.rootCause ? h("p", { style: "margin-top:0" }, h("strong", {}, t("Root cause") + ": "), i.rootCause) : hint(t("No root cause recorded yet.")),
    i.whyChain.length ? h("ol", {}, i.whyChain.map((w) => h("li", {}, w))) : null,
    i.contributingFactors.length ? h("p", {}, h("strong", {}, t("Contributing factors") + ": "), i.contributingFactors.map((f) => t(f)).join(", ")) : null,
    i.lessons ? h("p", {}, h("strong", {}, t("Lessons learned") + ": "), i.lessons) : null,
    i.recordable ? h("p", { style: "margin-bottom:0" }, h("strong", {}, t("Possibly OSHA recordable") + ": "), t(i.recordable)) : null)));
  if (i.canInvestigate && i.status !== "closed") {
    const form = h("form", { class: "plate" },
      field(t("What happened (full account)"), h("textarea", { name: "description", maxlength: 5000 }, i.description ?? "")),
      h("fieldset", { style: "border:0;padding:0" }, h("legend", { class: "label" }, t("Five whys: ask why until you reach the cause")),
        [0, 1, 2, 3, 4].map((n) => input("why" + n, { maxlength: 300, value: i.whyChain[n] ?? "", "aria-label": t("Why {n}", { n: n + 1 }), style: "margin-bottom:6px" }))),
      field(t("Root cause"), h("textarea", { name: "rootCause", maxlength: 2000 }, i.rootCause ?? "")),
      h("fieldset", { style: "border:0;padding:0" }, h("legend", { class: "label" }, t("Contributing factors")),
        h("div", { class: "choices" }, factors.map((f) => h("label", { class: "choice" }, h("input", { type: "checkbox", name: "factor:" + f, checked: i.contributingFactors.includes(f) }), h("span", {}, t(f)))))),
      field(t("Lessons learned"), h("textarea", { name: "lessons", maxlength: 3000 }, i.lessons ?? "")),
      field(t("Could this be OSHA recordable?"), select("recordable", [["", t("Not decided")], ["yes", t("yes")], ["no", t("no")], ["unsure", t("unsure")]], i.recordable ?? ""), t("JORDAN does not decide recordability. Check with your safety lead.")),
      h("button", { class: "btn", type: "submit" }, t("Save investigation")));
    submitter(form, async (d) => {
      await api.post("/incidents/" + incidentId, {
        action: "analysis", description: d.description, rootCause: d.rootCause, lessons: d.lessons, recordable: d.recordable || null,
        whyChain: [0, 1, 2, 3, 4].map((n) => d["why" + n]).filter(Boolean),
        contributingFactors: Object.keys(d).filter((k) => k.startsWith("factor:") && d[k]).map((k) => k.slice(7)),
      });
      toast(t("Saved.")); render();
    });
    const actionForm = h("form", { class: "plate" },
      field(t("Corrective or preventive action"), input("note", { required: true, maxlength: 1500 })),
      h("div", { class: "grid-2" }, field(t("Owner"), select("assigneeId", [["", t("Assign later")], ...(await api.get("/company/members")).members.filter((m) => m.status === "active").map((m) => [m.id, m.name])], "")),
        field(t("Deadline"), input("dueAt", { type: "datetime-local" }))),
      h("button", { class: "btn plain", type: "submit" }, t("Add action")));
    submitter(actionForm, async (d) => { await api.post("/incidents/" + incidentId, { action: "action", note: d.note, assigneeId: d.assigneeId || null, dueAt: toIso(d.dueAt) }); render(); });
    parts.push(form, ...section(t("Corrective actions"), actions.length ? h("div", { class: "list" }, actions.map((a) => row({ title: a.note.replace(/^Corrective action from incident: /, ""), detail: [a.status, a.assignedName, a.dueAt ? t("Due") + " " + when(a.dueAt) : null].filter(Boolean).join(" · "), href: "#/hazards/" + a.id }))) : empty(t("None yet.")), actionForm));
    if (i.status === "investigating") parts.push(h("button", { class: "btn block", type: "button", style: "margin-top:14px", onClick: () => post({ action: "submit" }) }, t("Send for management review")));
  } else if (actions.length) {
    parts.push(...section(t("Corrective actions"), h("div", { class: "list" }, actions.map((a) => row({ title: a.note.replace(/^Corrective action from incident: /, ""), detail: a.status, href: "#/hazards/" + a.id })))));
  }
  parts.push(...section(t("Photos and files"), h("div", { class: "plate" },
    photoPicker({ entity: "incident", entityId: incidentId, admin: state.me.role === "admin", locked: i.legalHold }))));
  if (i.canApprove) parts.push(h("button", { class: "btn block", type: "button", style: "margin-top:14px", onClick: () => post({ action: "approve" }) }, t("Approve and close")));
  if (state.me.role === "admin" && ["closed", "review"].includes(i.status)) {
    parts.push(h("button", { class: "btn ghost block", type: "button", style: "margin-top:10px", onClick: () => { const note = prompt(t("Why reopen?")); if (note) post({ action: "reopen", note }); } }, t("Reopen")));
  }
  if (state.me.role === "admin") parts.push(h("button", { class: "btn ghost block", type: "button", style: "margin-top:10px", onClick: () => post({ action: "legal_hold", hold: !i.legalHold }) }, i.legalHold ? t("Remove legal hold") : t("Place legal hold")));
  const comment = input("note", { maxlength: 2000, "aria-label": t("Comment") });
  parts.push(...section(t("Timeline"), h("ol", { class: "timeline" }, events.map((e) => h("li", {}, h("strong", {}, t(e.type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()))), " · ", e.userName ?? "", " · ", when(e.createdAt), e.note ? h("div", {}, e.note) : null))),
    h("div", { class: "row-actions", style: "margin-top:10px" }, comment, h("button", { class: "btn plain small", type: "button", onClick: () => comment.value && post({ action: "comment", note: comment.value }) }, t("Add comment")))),
  h("button", { class: "btn plain block", type: "button", style: "margin-top:16px", onClick: () => print() }, t("Print or save as PDF")));
  paint(screen({ title: i.summary, back: "/incidents" }, parts));
}

// ---- Stop-work ---------------------------------------------------------------------------

async function stopWorkList() {
  const { stopWork } = await api.get("/stop-work");
  paint(screen({ title: t("Stop work"), back: "/work", lead: t("Anyone can stop work when something looks unsafe. A supervisor checks the problem and lifts the stop.") },
    h("a", { class: "btn stop block big", href: "#/stop-work/new" + (state.home?.jobsite ? "?site=" + state.home.jobsite.id : "") }, t("Stop work")),
    ...section(t("History"), stopWork.length ? h("div", { class: "list" }, stopWork.map((s) => row({
      title: s.jobsiteName, detail: [s.reason, s.raisedBy, when(s.raisedAt), s.active ? t("In effect") : t("Lifted {time}", { time: when(s.liftedAt) })].filter(Boolean).join(" · "),
      icon: s.active ? { class: "sev-critical", text: t("Stopped") } : { class: "status", text: t("Lifted") }, href: "#/stop-work/" + s.id,
    }))) : empty(t("No stop-work calls yet.")))));
}

async function newStopWork(params) {
  const sites = await jobsiteOptions();
  const form = h("form", { class: "plate" },
    field(t("Jobsite"), select("jobsiteId", sites.map((s) => [s.id, s.name]), params.get("site") || state.home?.jobsite?.id)),
    field(t("What is unsafe?"), h("textarea", { name: "reason", required: true, maxlength: 1000, placeholder: t("Example: drum line knocked into the open lane at the taper") })),
    check("weather", t("This is because of the weather"), params.get("weather") === "1"),
    h("button", { class: "btn stop block big", type: "submit" }, t("Stop work and alert the jobsite")));
  submitter(form, async (d) => {
    const r = await api.post("/stop-work", d);
    toast(t("Stop-work sent. Supervisors were told."));
    go("/stop-work/" + r.stopWork.id);
  });
  paint(screen({ title: t("Stop work"), back: "/stop-work", lead: t("Tell people around you out loud and by radio too. JORDAN alerts phones that have it open or have push on.") }, form));
}

async function stopWorkScreen(stopId) {
  const { stopWork: s } = await api.get("/stop-work/" + stopId);
  const parts = [h("div", { class: s.active ? "stop-sign" : "plate" },
    h("p", { class: "sign-title" }, s.active ? t("Stop work in effect") : t("Stop-work lifted")),
    h("p", {}, s.reason),
    h("p", { style: "margin:0" }, [s.jobsiteName, t("Raised by {name}", { name: s.raisedBy }), when(s.raisedAt)].join(" · ")),
    s.liftedAt ? h("p", {}, t("Lifted by {name} at {time}: {note}", { name: s.liftedBy, time: when(s.liftedAt), note: s.liftNote })) : null)];
  if (s.active && isSupervisor()) {
    const form = h("form", { class: "plate" },
      field(t("What was checked or fixed"), h("textarea", { name: "note", required: true, maxlength: 1000 })),
      h("button", { class: "btn block", type: "submit" }, t("Lift stop-work")));
    submitter(form, async (d) => { await api.post("/stop-work/" + stopId + "/lift", d); toast(t("Lifted. The jobsite was told.")); render(); });
    parts.push(...section(t("Lift"), hint(t("Lift only after you have checked the problem yourself.")), form));
  } else if (s.active) parts.push(hint(t("Wait for your supervisor before you restart work.")));
  if (!s.active) parts.push(h("a", { class: "btn plain block", href: "#/incidents/new?site=" + s.jobsiteId + "&type=near_miss", style: "margin-top:14px" }, t("Record as an incident")));
  paint(screen({ title: t("Stop work"), back: "/stop-work" }, parts));
}

// ---- Announcements and documents ------------------------------------------------------------

async function announcementsScreen() {
  const { announcements } = await api.get("/announcements");
  const status = errorBox();
  paint(screen({ title: t("Announcements"), back: "/work" },
    isSupervisor() ? h("a", { class: "btn block", href: "#/announcements/new", style: "margin-bottom:14px" }, t("New announcement")) : null, status,
    announcements.length ? h("div", { class: "stack" }, announcements.map((a) => h("div", { class: a.kind === "bulletin" ? "warning-sign" : "plate" },
      h("p", { class: "sign-title" }, (a.kind === "bulletin" ? t("Safety bulletin") + ": " : "") + a.title),
      h("div", { class: "prose" }, a.body),
      h("p", { class: "muted", style: "margin-bottom:0" }, [a.jobsiteName ?? t("Whole company"), a.author, when(a.createdAt), a.counts ? t("{a} of {b} confirmed", { a: a.counts.acknowledged, b: a.counts.audience }) : null].filter(Boolean).join(" · ")),
      a.needsMyAck ? h("button", { class: "btn small", type: "button", style: "margin-top:10px", onClick: act(status, async () => { await api.post("/announcements/" + a.id + "/ack"); render(); }) }, t("I read this"))
        : a.acknowledgedAt ? hint(t("You confirmed {time}.", { time: when(a.acknowledgedAt) })) : null,
      reportLink("announcement", a.id)))) : empty(t("No announcements."))));
}

async function newAnnouncement() {
  if (!isSupervisor()) return go("/announcements");
  const sites = await jobsiteOptions();
  const form = h("form", { class: "plate" },
    field(t("Kind"), select("kind", [["announcement", t("Announcement")], ["bulletin", t("Safety bulletin")]], "announcement")),
    field(t("Who"), select("jobsiteId", [["", t("Whole company")], ...sites.map((s) => [s.id, t("People at {site}", { site: s.name })])], "")),
    field(t("Title"), input("title", { required: true, maxlength: 120 })),
    field(t("Message"), h("textarea", { name: "body", required: true, maxlength: 5000 })),
    check("requiresAck", t("Everyone must confirm they read it")),
    h("button", { class: "btn block big", type: "submit" }, t("Send")));
  submitter(form, async (d) => { await api.post("/announcements", { ...d, jobsiteId: d.jobsiteId || null }); toast(t("Sent.")); go("/announcements"); });
  paint(screen({ title: t("New announcement"), back: "/announcements", lead: t("For urgent danger on site, send an alert instead.") }, form));
}

// ---- Emergency information, kept on the phone -----------------------------------------
//
// What a worker needs when something goes wrong and there is no signal: 911,
// the assembly point, who to call, and the emergency action plan text. It is
// refreshed in the background whenever JORDAN is online, and stored encrypted.

const PLAN_KINDS = ["emergency_action_plan", "site_safety_plan", "traffic_control_plan"];
let lastPrefetch = 0;
export function prefetchEmergencyInfo(siteId) {
  if (!siteId || !net.online || Date.now() - lastPrefetch < 15 * 60e3) return;
  lastPrefetch = Date.now();
  Promise.all([
    load("site-" + siteId, "/jobsites/" + siteId),
    load("contacts-" + siteId, "/emergency-contacts?jobsiteId=" + siteId),
    load("documents-" + siteId, "/documents?jobsiteId=" + siteId),
    load("jobsites", "/jobsites"), // So a hazard can be reported offline.
  ]).catch(() => { lastPrefetch = 0; });
}

const minutesText = (m) => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");

async function emergencyInfoScreen() {
  const siteId = state.home?.jobsite?.id ?? recall("home")?.value?.jobsite?.id;
  const call = h("a", { class: "btn stop block big", href: "tel:911", style: "margin-bottom:14px" }, t("Call 911"));
  if (!siteId) return paint(screen({ title: t("Emergency information"), back: "/home" }, call, empty(t("You are not on a jobsite yet. Your foreman assigns you."))));
  const safe = (p) => p.catch(() => null);
  const [site, contacts, documents] = await Promise.all([
    safe(load("site-" + siteId, "/jobsites/" + siteId)),
    safe(load("contacts-" + siteId, "/emergency-contacts?jobsiteId=" + siteId)),
    safe(load("documents-" + siteId, "/documents?jobsiteId=" + siteId)),
  ]);
  const s = site?.data.jobsite;
  const stale = [site, contacts, documents].filter(Boolean).find((x) => x.stale);
  const plans = (documents?.data.documents ?? []).filter((d) => PLAN_KINDS.includes(d.kind));
  const people = contacts?.data.contacts ?? [];
  const detail = (label, value) => value ? h("p", { style: "margin:6px 0 0" }, h("strong", {}, label + ": "), h("span", { style: "white-space:pre-wrap" }, value)) : null;
  paint(screen({ title: t("Emergency information"), back: "/home", lead: t("Saved on this phone so it opens without signal. Follow your site's emergency procedure.") },
    call,
    stale ? message("error", t("Offline. Showing what JORDAN had at {time}.", { time: when(stale.savedAt) })) : null,
    !site && !contacts && !documents ? message("error", t("Not saved on this phone yet. Open this screen once with signal.")) : null,
    s ? h("div", { class: "guide" },
      h("p", { class: "sign-title" }, s.name),
      detail(t("Address"), s.address),
      detail(t("Assembly point"), s.assemblyPoint),
      s.assemblyLatitude != null ? detail(t("Assembly point location"), s.assemblyLatitude.toFixed(5) + ", " + s.assemblyLongitude.toFixed(5)) : null,
      detail(t("Site emergency contacts"), s.emergencyContacts),
      detail(t("Safety notes"), s.safetyNotes)) : null,
    people.length ? [h("h2", {}, t("Who to call")), h("div", { class: "list" }, people.map((c) => row({
      title: c.name + (c.role ? " · " + c.role : ""),
      detail: [c.phone, contacts.stale ? null : c.onDutyNow ? t("On duty now") : null, c.startMinute != null && !(c.startMinute === 0 && c.endMinute === 1440) ? minutesText(c.startMinute) + "–" + minutesText(c.endMinute) : null, c.jobsiteName ?? t("Whole company")].filter(Boolean).join(" · "),
      badge: c.phone ? h("a", { class: "btn small", href: "tel:" + c.phone.replace(/[^0-9+]/g, "") }, t("Call")) : h("span"),
    })))] : null,
    h("h2", {}, t("Plans")),
    plans.length ? h("div", { class: "stack" }, plans.map((d) => h("div", { class: "plate" },
      h("p", { class: "sign-title" }, d.title),
      h("p", { class: "muted", style: "margin-top:0" }, [t(d.kindLabel), "v" + d.version, when(d.createdAt)].join(" · ")),
      d.body ? h("div", { class: "prose" }, d.body) : null,
      d.link ? h("p", {}, h("a", { href: d.link, target: "_blank", rel: "noopener noreferrer" }, t("Open linked file (needs signal)"))) : null)))
      : empty(isSupervisor() ? t("No emergency action plan yet. Add one in Safety documents so crews have it offline.") : t("No emergency action plan has been added for this jobsite.")),
    isSupervisor() ? h("a", { class: "btn plain block", href: "#/documents/edit/new", style: "margin-top:12px" }, t("Add a plan")) : null));
}

async function documentsScreen() {
  const { documents } = await api.get("/documents" + (state.home?.jobsite ? "?jobsiteId=" + state.home.jobsite.id : ""));
  const status = errorBox();
  paint(screen({ title: t("Safety documents"), back: "/work" },
    isSupervisor() ? h("a", { class: "btn block", href: "#/documents/edit/new", style: "margin-bottom:14px" }, t("Add a document")) : null, status,
    documents.length ? h("div", { class: "stack" }, documents.map((d) => h("div", { class: "plate" },
      h("p", { class: "sign-title" }, d.title),
      h("p", { class: "muted", style: "margin-top:0" }, [t(d.kindLabel), d.jobsiteName ?? t("Whole company"), "v" + d.version, when(d.createdAt)].join(" · ")),
      d.body ? h("details", {}, h("summary", {}, t("Read")), h("div", { class: "prose" }, d.body)) : null,
      d.link ? h("p", {}, h("a", { href: d.link, target: "_blank", rel: "noopener noreferrer" }, t("Open document"))) : null,
      h("div", { class: "row-actions" },
        d.requiresAck && !d.acknowledgedAt ? h("button", { class: "btn small", type: "button", onClick: act(status, async () => { await api.post("/documents/" + d.id + "/ack"); render(); }) }, t("I read this")) : null,
        d.acknowledgedAt ? h("span", { class: "badge status" }, t("Confirmed")) : null,
        isSupervisor() ? h("a", { class: "btn plain small", href: "#/documents/edit/" + d.familyId }, t("New version")) : null)))) : empty(t("No documents yet."))));
}

async function editDocument(familyId) {
  if (!isSupervisor()) return go("/documents");
  const [sites, list] = await Promise.all([jobsiteOptions(), familyId === "new" ? null : api.get("/documents?familyId=" + familyId)]);
  const d = list?.documents[0] ?? { kind: "site_safety_plan", title: "", body: "", link: "" };
  const form = h("form", { class: "plate" },
    field(t("Kind"), select("kind", [["site_safety_plan", t("Site safety plan")], ["emergency_action_plan", t("Emergency action plan")], ["traffic_control_plan", t("Traffic-control plan")], ["policy", t("Company safety policy")], ["sds", t("Safety data sheet")], ["other", t("Other")]], d.kind)),
    field(t("Jobsite"), select("jobsiteId", [["", t("Whole company")], ...sites.map((s) => [s.id, s.name])], d.jobsiteId ?? "")),
    field(t("Title"), input("title", { required: true, maxlength: 150, value: d.title })),
    field(t("Link to the file"), input("link", { type: "url", maxlength: 500, value: d.link ?? "", placeholder: "https://" }), t("A link to where the file is kept, such as your company drive. File upload arrives with storage.")),
    field(t("Text"), h("textarea", { name: "body", maxlength: 20000, style: "min-height:180px" }, d.body ?? "")),
    check("requiresAck", t("People must confirm they read it"), d.requiresAck),
    h("button", { class: "btn block", type: "submit" }, familyId === "new" ? t("Save document") : t("Save as new version")));
  submitter(form, async (x) => {
    const body = { ...x, jobsiteId: x.jobsiteId || null, link: x.link || null };
    familyId === "new" ? await api.post("/documents", body) : await api.put("/documents/" + familyId, body);
    toast(t("Saved.")); go("/documents");
  });
  paint(screen({ title: familyId === "new" ? t("Add a document") : t("New version"), back: "/documents" },
    form, list?.documents.length > 1 ? section(t("Versions"), h("div", { class: "list" }, list.documents.map((v) => row({ title: "v" + v.version + " · " + v.title, detail: v.author + " · " + when(v.createdAt) })))) : null));
}

// ---- Insights -------------------------------------------------------------------------------

function bars(list, { label = (x) => x.key, value = (x) => x.count, max } = {}) {
  const top = max ?? Math.max(1, ...list.map(value));
  return h("div", { class: "bars" }, list.map((x) => h("div", { class: "bar" },
    h("span", { class: "bar-label" }, label(x)),
    h("span", { class: "bar-track", "aria-hidden": "true" }, h("span", { class: "bar-fill", style: "width:" + Math.round((value(x) / top) * 100) + "%" })),
    h("strong", {}, value(x)))));
}

async function insightsScreen(params) {
  if (!isSupervisor()) return go("/home");
  const days = Number(params.get("days") || 90);
  const site = params.get("site") || "";
  const region = params.get("region") || "";
  const from = new Date(Date.now() - days * 864e5).toISOString();
  const buildPath = (changes, replace = false) => {
    const next = replace ? { days: 90, site: "", region: "", ...changes } : { days, site, region, ...changes };
    return "/insights?days=" + next.days + "&site=" + (next.site || "") + "&region=" + (next.region || "");
  };
  const [a, sites, extras] = await Promise.all([
    api.get("/analytics?from=" + encodeURIComponent(from) + "&tz=" + new Date().getTimezoneOffset() + (site ? "&jobsiteId=" + site : "") + (region ? "&orgUnitId=" + region : "")),
    jobsiteOptions(),
    insightsExtras(params, buildPath),
  ]);
  const filters = h("div", { class: "grid-2" },
    select("days", [["7", t("Last 7 days")], ["30", t("Last 30 days")], ["90", t("Last 90 days")], ["365", t("Last 12 months")]], String(days), { "aria-label": t("Period"), onChange: (e) => go(buildPath({ days: e.target.value })) }),
    select("site", [["", t("All jobsites")], ...sites.map((s) => [s.id, s.name])], site, { "aria-label": t("Jobsite"), onChange: (e) => go(buildPath({ site: e.target.value })) }),
    extras.regionPick);
  const pct = (n) => (n == null ? "–" : n + "%");
  const mapEl = h("div", { class: "map" });
  const exports = h("div", { class: "row-actions" }, ["hazards", "incidents", "alerts", "attendance", "checklists", "training"].map((kind) =>
    h("button", { class: "btn plain small", type: "button", onClick: async () => toast(t("Saved {name}", { name: await download("/exports/" + kind + ".csv?from=" + encodeURIComponent(from)) })) }, t(kind.replace(/^./, (c) => c.toUpperCase())))));
  paint(screen({ title: t("Insights"), back: "/work", wide: true, lead: t(a.caveat) },
    filters, extras.block,
    a.attention.length ? section(t("Worth a look"), h("div", { class: "stack" }, a.attention.map((x) => h("div", { class: "warning-sign" },
      h("p", { class: "sign-title" }, x.jobsiteName), h("ul", { style: "margin:0" }, x.reasons.map((r) => h("li", {}, r))))))) : null,
    hint(t("These are reasons to look, not a safety rating.")),
    ...section(t("Hazard reports"), h("div", { class: "stats" }, stat(a.hazards.total, t("Reports")), stat(a.hazards.nearMisses, t("Near misses")), stat(a.incidents.total, t("Incidents")))),
    h("div", { class: "grid-2" },
      h("div", { class: "plate" }, h("p", { class: "sign-title" }, t("By category")), a.hazards.byCategory.length ? bars(a.hazards.byCategory, { label: (x) => t(x.key) }) : hint(t("No reports in this period."))),
      h("div", { class: "plate" }, h("p", { class: "sign-title" }, t("By week")), a.hazards.byWeek.length ? bars(a.hazards.byWeek, { label: (x) => x.week, value: (x) => x.hazards }) : hint(t("No reports in this period.")),
        a.hazards.byWeek.some((w) => w.intrusions) ? h("p", { class: "muted" }, t("Vehicle intrusions") + ": " + a.hazards.byWeek.map((w) => w.week.slice(5) + " " + w.intrusions).join(", ")) : null)),
    h("div", { class: "grid-2" },
      h("div", { class: "plate" }, h("p", { class: "sign-title" }, t("Time of day")), bars(a.hazards.byHour.filter((x) => x.count), { label: (x) => String(x.hour).padStart(2, "0") + ":00" })),
      h("div", { class: "plate" }, h("p", { class: "sign-title" }, t("By jobsite")), a.hazards.byJobsite.length ? bars(a.hazards.byJobsite) : hint(t("No reports in this period.")))),
    ...section(t("Where reports were made"), a.hazards.points.length ? mapEl : empty(t("No reports with a location in this period."))),
    ...section(t("Follow-through"), h("div", { class: "stats" },
      stat(a.resolution.medianHours == null ? "–" : Math.round(a.resolution.medianHours) + "h", t("Median time to resolve")),
      stat(pct(a.correctiveActions.completionRate), t("Actions with deadlines done")),
      stat(a.correctiveActions.onTime + "/" + a.correctiveActions.withDeadline, t("Done on time")))),
    h("div", { class: "stats", style: "margin-top:10px" },
      stat(a.alerts.sent, t("Alerts sent")), stat(pct(a.alerts.ackRate), t("Acknowledged")),
      stat(a.alerts.medianAckSeconds == null ? "–" : Math.round(a.alerts.medianAckSeconds) + "s", t("Median time to acknowledge"))),
    h("div", { class: "stats", style: "margin-top:10px" },
      stat(pct(a.checklists.completionRate), t("Shifts with pre-shift check")), stat(a.checklists.failed + "/" + a.checklists.runs, t("Checklists failed")),
      stat(pct(a.training.completionRate), t("Training done"))),
    ...section(t("Exposure"), hint(t(a.exposure.note)), h("div", { class: "stats" }, stat(a.exposure.hoursOnSite, t("Checked-in hours")), stat(a.exposure.hazardsPer1000Hours ?? "–", t("Reports per 1,000 hours")), stat(a.exposure.incidentsPer200kHours ?? "–", t("Incidents per 200,000 hours")), stat(a.incidents.byType.length, t("Incident types")))),
    a.dataCompleteness ? section(t("How complete the reports are"), h("div", { class: "stats" },
      stat(pct(a.dataCompleteness.withLocation), t("With location")), stat(pct(a.dataCompleteness.withSpecificCategory), t("Specific category")), stat(pct(a.dataCompleteness.withDetailedNote), t("Detailed description")))) : null,
    ...section(t("Export"), exports, hint(t("CSV files open in Excel, Numbers and Google Sheets. Use your browser's print to save any screen as PDF.")))));
  if (a.hazards.points.length) {
    try {
      const L = await leaflet();
      const map = L.map(mapEl);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map);
      const color = { low: "#1c5d2f", medium: "#b58100", high: "#ff6a13", critical: "#c8102e" };
      const layer = L.featureGroup(a.hazards.points.map((p) => L.circleMarker([p.latitude, p.longitude], { radius: 9, color: color[p.severity], fillOpacity: 0.35, weight: 2 }).bindTooltip(t(p.category)))).addTo(map);
      map.fitBounds(layer.getBounds().pad(0.3), { maxZoom: 17 });
    } catch { mapEl.replaceChildren(empty(t("Map unavailable offline."))); }
  }
}

// ---- Admin -----------------------------------------------------------------------------------

async function settingsScreen() {
  if (state.me.role !== "admin") return go("/work");
  const { settings: s, jurisdiction, states = [] } = await api.get("/company/settings");
  const num = (name, label, hintText, min, max) => field(label, input(name, { type: "number", min, max, required: true, value: s[name], inputmode: "numeric" }), hintText);
  const form = h("form", { class: "plate" },
    h("p", { class: "sign-title" }, t("Emergency escalation")),
    num("escalationMinutes", t("Minutes before an unanswered emergency alert escalates"), null, 1, 15),
    field(t("Escalate to"), select("escalateTo", [["supervisors", t("All foremen and admins")], ["admins", t("Admins only")]], s.escalateTo)),
    h("p", { class: "sign-title" }, t("Check-ins")),
    num("missingCheckinMinutes", t("Minutes after a shift starts before the foreman hears who has not checked in"), null, 5, 120),
    h("p", { class: "sign-title" }, t("Weather limits")),
    h("div", { class: "grid-2" }, num("heatCautionF", t("Heat index caution (°F)"), null, 70, 120), num("heatDangerF", t("Heat index danger (°F)"), null, 80, 130)),
    h("div", { class: "grid-2" }, num("windMph", t("Wind (mph)"), null, 10, 80), num("coldF", t("Wind chill (°F)"), null, -40, 50)),
    h("p", { class: "sign-title" }, t("Privacy")),
    num("locationRetentionDays", t("Delete check-in and roll-call locations after this many days"), t("Times and names stay; only coordinates are removed."), 7, 730),
    check("weeklySummary", t("Send admins a weekly summary on Mondays"), s.weeklySummary),
    h("p", { class: "sign-title" }, t("Company")),
    field(t("Time zone"), select("timeZone", (Intl.supportedValuesOf?.("timeZone") ?? ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"]).filter((z) => z.startsWith("America/") || z.startsWith("Pacific/") || z === s.timeZone).map((z) => [z, z.replace(/_/g, " ")]), s.timeZone), t("Used for emergency contacts by shift and daily reminders.")),
    field(t("Main state you work in"), select("jurisdiction", [["", t("Not set")], ...states.map((c) => [c, c])], s.jurisdiction),
      jurisdiction ? t(jurisdiction.summary) : t("Used to point incident reporters to the right safety agency.")),
    check("requireAdminMfa", t("Require two-step sign-in for every admin"), s.requireAdminMfa),
    check("allowAnonymousReports", t("Accept anonymous hazard reports"), s.allowAnonymousReports),
    check("textUnanswered", t("Text people who have not answered an emergency alert"), s.textUnanswered),
    hint(t("Sent when an emergency alert escalates, to people with a phone number in their profile. Needs a text-message provider; your provider charges per text.")),
    hint(t("Workers can choose to send a report without their name. No one, admins included, can see who sent it or follow up with them.")),
    hint(t("Turn on two-step sign-in for yourself first, in Me, Security.")),
    h("button", { class: "btn block", type: "submit" }, t("Save settings")));
  submitter(form, async (d) => {
    await api.put("/company/settings", { ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === "string" && /^-?\d+$/.test(v) ? Number(v) : v])) });
    toast(t("Settings saved."));
  });
  paint(screen({ title: t("Company settings"), back: "/work" }, form,
    ...section(t("Your company's data"), h("div", { class: "row-actions" },
      h("button", { class: "btn plain", type: "button", onClick: async () => toast(t("Saved {name}", { name: await download("/company/export") })) }, t("Export all company data")),
      h("a", { class: "btn plain", href: "#/audit" }, t("Activity log"))),
    hint(t("The export is a JSON file of every record your company has in JORDAN. It does not include passwords.")))));
}

async function auditScreen(params) {
  if (state.me.role !== "admin") return go("/work");
  const before = params.get("before");
  const { entries, next } = await api.get("/company/audit" + (before ? "?before=" + encodeURIComponent(before) : ""));
  paint(screen({ title: t("Activity log"), back: "/settings", lead: t("Changes people made in your company. Kept for audit; it cannot be edited.") },
    before ? null : verifyLogButton(),
    entries.length ? h("div", { class: "list" }, entries.map((e) => row({ title: e.action.replace(/[._]/g, " "), detail: [e.userName ?? t("System or former member"), when(e.createdAt), e.entity].filter(Boolean).join(" · ") }))) : empty(t("Nothing yet.")),
    next ? h("a", { class: "btn plain block", href: "#/audit?before=" + encodeURIComponent(next), style: "margin-top:14px" }, t("Older")) : null));
}

function parseCsv(textValue) {
  const rows = [];
  let row = [""];
  let quoted = false;
  for (let i = 0; i < textValue.length; i++) {
    const c = textValue[i];
    if (quoted) {
      if (c === '"' && textValue[i + 1] === '"') { row[row.length - 1] += '"'; i++; }
      else if (c === '"') quoted = false;
      else row[row.length - 1] += c;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === ";" || c === "\t") row.push("");
    else if (c === "\n" || c === "\r") { if (c === "\r" && textValue[i + 1] === "\n") i++; rows.push(row); row = [""]; }
    else row[row.length - 1] += c;
  }
  rows.push(row);
  return rows.filter((r) => r.some((cell) => cell.trim()));
}

async function inviteScreen() {
  if (!isSupervisor()) return go("/home");
  const [{ invitations, counts }, { crews }] = await Promise.all([api.get("/company/invitations"), api.get("/crews")]);
  const status = errorBox();
  const single = h("form", { class: "plate" },
    h("div", { class: "grid-2" }, field(t("Name"), input("name", { required: true, maxlength: 80 })), field(t("Email"), input("email", { type: "email", required: true }))),
    h("div", { class: "grid-2" }, field(t("Role"), select("role", [["worker", t("worker")], ["foreman", t("foreman")], ...(state.me.role === "admin" ? [["admin", t("admin")]] : [])], "worker")),
      field(t("Crew"), select("crewId", [["", t("None")], ...crews.map((c) => [c.id, c.name])], ""))),
    h("button", { class: "btn plain", type: "submit" }, t("Add invitation")));
  const sentNote = (r) => r.emailed ? t("Invitation emailed.") : r.texted ? t("Invitation texted.") : t("Added. Share the join code with them.");
  submitter(single, async (d) => { const r = await api.post("/company/invitations", { people: [{ ...d, crewId: d.crewId || null }] }); toast(sentNote(r)); render(); });
  const file = h("input", { type: "file", accept: ".csv,text/csv", "aria-label": t("Spreadsheet file") });
  file.addEventListener("change", act(status, async () => {
    const rows = parseCsv(await file.files[0].text());
    const header = rows[0].map((c) => c.trim().toLowerCase());
    const col = (names) => header.findIndex((c) => names.includes(c));
    const [n, e, p, r, cr] = [col(["name", "full name"]), col(["email", "e-mail"]), col(["phone", "mobile"]), col(["role"]), col(["crew"])];
    if (n < 0 || e < 0) throw new Error(t("The first row needs Name and Email columns."));
    const people = rows.slice(1).map((x) => ({
      name: x[n]?.trim(), email: x[e]?.trim(), phone: p >= 0 ? x[p]?.trim() : null, role: (r >= 0 ? x[r]?.trim().toLowerCase() : "") || "worker",
      crewId: cr >= 0 ? crews.find((c) => c.name.toLowerCase() === x[cr]?.trim().toLowerCase())?.id ?? null : null,
    }));
    const result = await api.post("/company/invitations", { people }).catch((error) => { throw error; });
    status.replaceChildren(message(result.errors.length ? "error" : "success", t("{n} added.", { n: result.added }) + (result.emailed ? " " + t("{n} emailed.", { n: result.emailed }) : "") + (result.texted ? " " + t("{n} texted.", { n: result.texted }) : "") + (result.errors.length ? " " + result.errors.map((x) => t("Row {r}: {e}", { r: x.row + 1, e: x.error })).join(" ") : "")));
    setTimeout(render, 2500);
  }));
  paint(screen({ title: t("Invite people"), back: "/work", lead: t("Invitations set each person's role and crew. They still create their own account and enter your join code; JORDAN matches them by email.") },
    single,
    ...section(t("Import a spreadsheet"), h("div", { class: "plate" }, hint(t("Save as CSV with columns Name, Email, and optionally Phone, Role (worker, foreman or admin) and Crew.")), file), status),
    ...section(t("Invitations: {a} waiting, {b} joined", { a: counts.pending, b: counts.joined }), invitations.length ? h("div", { class: "list" }, invitations.map((i) => row({
      title: i.name, detail: [i.email, t(i.role), i.crewName, i.acceptedAt ? t("Joined {time}", { time: when(i.acceptedAt) }) : t("Invited {time}", { time: when(i.createdAt) })].filter(Boolean).join(" · "),
      badge: i.acceptedAt ? h("span", { class: "badge status" }, t("Joined")) : h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: async () => { await api.del("/company/invitations/" + i.id); render(); } }, t("Remove")),
    }))) : empty(t("No invitations yet.")))));
}

// ---- Jobsite: weather, handoffs, history, work-zone drawing ---------------------------------------

async function weatherScreen(siteId, params) {
  const { weather: w, events } = await api.get("/jobsites/" + siteId + "/weather" + (params.get("refresh") ? "?refresh=1" : ""));
  const parts = [];
  if (!w.available) parts.push(message("error", w.error || t("Weather is not available for this jobsite.")));
  else {
    if (w.outage) parts.push(message("error", t("The weather service is not answering. Showing the forecast from {time}.", { time: when(w.fetchedAt) })));
    else parts.push(hint(t("Forecast from {source}, updated {time}.", { source: w.source, time: ago(w.fetchedAt) })));
    for (const a of w.alerts) parts.push(h("div", { class: ["Severe", "Extreme"].includes(a.severity) ? "stop-sign" : "warning-sign" }, h("p", { class: "sign-title" }, a.event), h("p", { style: "margin:0" }, a.headline)));
    parts.push(...section(t("For your crew"), w.indicators.length ? h("div", { class: "stack" }, w.indicators.map((i) => h("div", { class: i.level === "danger" ? "stop-sign" : "warning-sign" },
      h("p", { class: "sign-title" }, t(i.kind.replace(/^./, (c) => c.toUpperCase()))), h("p", { style: "margin:0" }, i.message, " (", when(i.at), ")")))) : hint(t("Nothing over your company's limits in the next 12 hours. Conditions on site can still differ."))));
    parts.push(...section(t("Next 12 hours"), h("div", { class: "list" }, w.hours.map((x) => row({
      title: when(x.startTime) + " · " + x.temperatureF + "°F · " + t(x.shortForecast),
      detail: [t("Feels like {n}°F", { n: x.temperatureF >= 80 ? x.heatIndexF : x.windChillF }), t("Wind {n} mph", { n: x.windMph }), x.precipitationChance != null ? t("Rain {n}%", { n: x.precipitationChance }) : null].filter(Boolean).join(" · "),
    })))));
  }
  parts.push(hint(t(w.limits || "")));
  if (isSupervisor()) parts.push(h("div", { class: "row-actions" },
    h("a", { class: "btn stop", href: "#/stop-work/new?site=" + siteId + "&weather=1" }, t("Stop work for weather")),
    h("a", { class: "btn plain", href: "#/sites/" + siteId + "/weather?refresh=1" }, t("Refresh"))));
  if (events.length) parts.push(...section(t("Warnings passed on"), h("div", { class: "list" }, events.map((e) => row({ title: e.event, detail: [e.headline, when(e.createdAt)].filter(Boolean).join(" · ") })))));
  paint(screen({ title: t("Weather"), back: "/sites/" + siteId }, parts));
}

async function handoffsScreen(siteId) {
  const { handoffs } = await api.get("/jobsites/" + siteId + "/handoffs");
  const form = isSupervisor() ? h("form", { class: "plate" },
    field(t("What the next shift needs to know"), h("textarea", { name: "note", required: true, maxlength: 3000 })),
    field(t("Open items"), h("textarea", { name: "openItems", maxlength: 2000, style: "min-height:70px" })),
    h("button", { class: "btn block", type: "submit" }, t("Save handoff"))) : null;
  if (form) submitter(form, async (d) => { await api.post("/jobsites/" + siteId + "/handoffs", d); toast(t("Saved. The next shift's foreman was told.")); render(); });
  paint(screen({ title: t("Shift handoffs"), back: "/sites/" + siteId }, form,
    ...section(t("Recent"), handoffs.length ? h("div", { class: "stack" }, handoffs.map((x) => h("div", { class: "plate" },
      h("p", { class: "muted", style: "margin-top:0" }, (x.authorName ?? t("Former member")) + " · " + when(x.createdAt)),
      h("div", { class: "prose" }, x.note), x.openItems ? h("p", { style: "margin-bottom:0" }, h("strong", {}, t("Open items") + ": "), x.openItems) : null))) : empty(t("No handoffs yet.")))));
}

async function historyScreen(siteId) {
  const { jobsite, events } = await api.get("/jobsites/" + siteId + "/history");
  const link = { hazard: "/hazards/", incident: "/incidents/", briefing: "/briefings/", checklist: "/checklists/runs/", stop_work: "/stop-work/", emergency: "/emergency/" };
  const label = { hazard: "Hazard", incident: "Incident", briefing: "Briefing", checklist: "Checklist", stop_work: "Stop work", emergency: "Emergency", handoff: "Handoff" };
  paint(screen({ title: t("Jobsite history"), back: "/sites/" + siteId, lead: jobsite.name + (jobsite.archivedAt ? " · " + t("Archived {time}", { time: when(jobsite.archivedAt) }) : "") },
    events.length ? h("div", { class: "list" }, events.map((e) => row({ title: e.title, detail: t(label[e.kind]) + " · " + when(e.at), href: link[e.kind] ? "#" + link[e.kind] + e.id : "#/sites/" + siteId + "/handoffs" }))) : empty(t("Nothing recorded yet."))));
}

async function zonesScreen(siteId) {
  const [{ jobsite: s }, { features }] = await Promise.all([api.get("/jobsites/" + siteId), api.get("/jobsites/" + siteId + "/features")]);
  const sup = isSupervisor();
  const mapEl = h("div", { class: "map tall" });
  const status = errorBox();
  const draft = [];
  const kind = select("kind", Object.entries(FEATURE_LABEL).map(([k, v]) => [k, t(v)]), "zone", { "aria-label": t("What are you drawing?") });
  const label = input("label", { maxlength: 80, placeholder: t("Label, for example Lane 2 closure"), "aria-label": t("Label") });
  const counter = h("p", { class: "hint", "aria-live": "polite" }, t("Tap the map to add points."));
  let L, map, draftLayer;
  const redraw = () => {
    if (!map) return;
    draftLayer?.remove();
    draftLayer = kind.value === "access_route" ? L.polyline(draft, { color: FEATURE_COLOR[kind.value], dashArray: "6 6" }) : kind.value === "device" ? L.layerGroup(draft.map((p) => L.circleMarker(p, { radius: 7 }))) : L.polygon(draft, { color: FEATURE_COLOR[kind.value], dashArray: "6 6" });
    draftLayer.addTo(map);
    counter.textContent = t("{n} points", { n: draft.length });
  };
  const controls = sup ? h("div", { class: "plate" },
    field(t("What are you drawing?"), kind), field(t("Label"), label), counter,
    h("div", { class: "row-actions" },
      h("button", { class: "btn small", type: "button", onClick: act(status, async () => {
        await api.post("/jobsites/" + siteId + "/features", { kind: kind.value, label: label.value || null, points: draft });
        toast(t("Saved.")); render();
      }) }, t("Save shape")),
      h("button", { class: "btn plain small", type: "button", onClick: () => { draft.pop(); redraw(); } }, t("Undo point")),
      h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: () => { draft.length = 0; redraw(); } }, t("Clear")))) : null;
  kind.addEventListener("change", redraw);
  paint(screen({ title: t("Work zone map"), back: "/sites/" + siteId, wide: true,
    lead: t("Draw the work zone outline, restricted areas, staging, access routes and device locations. Check-ins with a location are marked inside or outside the work zone.") },
    mapEl, status, controls,
    ...section(t("Shapes"), features.length ? h("div", { class: "list" }, features.map((f) => row({
      title: t(FEATURE_LABEL[f.kind]) + (f.label ? ": " + f.label : ""), detail: t("{n} points", { n: f.points.length }),
      badge: sup ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: act(status, async () => { await api.del("/jobsites/" + siteId + "/features/" + f.id); render(); }) }, t("Delete")) : h("span"),
    }))) : empty(t("Nothing drawn yet.")))));
  try {
    L = await leaflet();
    map = L.map(mapEl).setView(s.latitude != null ? [s.latitude, s.longitude] : [39.96, -82.99], s.latitude != null ? 17 : 7);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map);
    drawFeatures(L, map, features);
    if (s.latitude != null) L.marker([s.latitude, s.longitude]).addTo(map).bindTooltip(s.name);
    if (sup) map.on("click", (e) => { draft.push([e.latlng.lat, e.latlng.lng]); redraw(); });
    setTimeout(() => map.invalidateSize(), 50);
  } catch { mapEl.replaceChildren(empty(t("Map unavailable offline."))); }
}

export function drawFeatures(L, map, features) {
  for (const f of features) {
    const style = { color: FEATURE_COLOR[f.kind], weight: 3, fillOpacity: f.kind === "restricted" ? 0.25 : 0.12 };
    const layer = f.kind === "device" ? L.circleMarker(f.points[0], { ...style, radius: 7, fillOpacity: 0.9 })
      : f.kind === "access_route" ? L.polyline(f.points, { ...style, dashArray: "10 6" }) : L.polygon(f.points, style);
    layer.addTo(map).bindTooltip(t(FEATURE_LABEL[f.kind]) + (f.label ? ": " + f.label : ""));
  }
}

async function timelineScreen(emergencyId) {
  const { events, note } = await api.get("/emergencies/" + emergencyId + "/timeline");
  paint(screen({ title: t("Emergency timeline"), back: "/emergency/" + emergencyId, lead: t(note) },
    h("ol", { class: "timeline" }, events.map((e) => h("li", {}, h("strong", {}, when(e.at)), " · ", e.who, " · ", t(e.what)))),
    h("button", { class: "btn plain block", type: "button", style: "margin-top:16px", onClick: () => print() }, t("Print or save as PDF"))));
}

// ---- Me: notifications, feedback, release notes ------------------------------------------------

async function notificationSettings() {
  const { topics, alwaysOn } = await api.get("/me/notification-settings");
  const labels = { schedule: "New and cancelled shifts", reminders: "Reminders (check out, checklists due)", training: "Training and certification reminders", announcements: "Routine announcements", digest: "Weekly summary (admins)" };
  const form = h("form", { class: "plate" }, topics.map((x) => check(x.topic, t(labels[x.topic]), !x.muted)), h("button", { class: "btn block", type: "submit" }, t("Save")));
  submitter(form, async (d) => { await api.put("/me/notification-settings", Object.fromEntries(topics.map((x) => [x.topic, !d[x.topic]]))); toast(t("Saved.")); });
  paint(screen({ title: t("Notifications"), back: "/me", lead: t("Turn off routine updates you don't need. Safety messages always come through.") },
    form, ...section(t("Always on"), h("ul", {}, alwaysOn.map((x) => h("li", {}, t(x)))))));
}

function feedbackScreen() {
  const form = h("form", { class: "plate" },
    field(t("What is it about?"), select("kind", [["bug", t("Something is broken")], ["idea", t("An idea or request")], ["pilot", t("Pilot feedback from the field")], ["other", t("Other")]], "bug")),
    field(t("Tell us"), h("textarea", { name: "body", required: true, maxlength: 4000 })),
    check("includeDiagnostics", t("Include app version, device type and connection status to help fix it")),
    h("button", { class: "btn block", type: "submit" }, t("Send")));
  submitter(form, async (d) => {
    await api.post("/feedback", { ...d, diagnostics: d.includeDiagnostics ? { app: "jordan-web", native: Boolean(window.JORDAN?.isNative), online: navigator.onLine, userAgent: navigator.userAgent.slice(0, 200), language: navigator.language, screen: innerWidth + "x" + innerHeight } : null });
    toast(t("Thanks. Your feedback was sent."));
    go("/me");
  });
  paint(screen({ title: t("Send feedback"), back: "/me", lead: t("Feedback goes to your company admins and the JORDAN team. Nothing is sent without you pressing Send.") }, form));
}

function releasesScreen() {
  const release = (version, date, items) => h("div", { class: "plate" }, h("p", { class: "sign-title" }, version + " · " + date), h("ul", { style: "margin-bottom:0" }, items.map((x) => h("li", {}, t(x)))));
  paint(screen({ title: t("What's new"), back: "/me" },
    release("Phase 2", "December 2026", [
      "Schedules, shift changes you confirm, call-outs and replacements",
      "Pre-shift checklists and inspections; failed items open corrective actions",
      "Jobsite readiness sign-off",
      "Briefings and toolbox talks with sign-off, training and certifications",
      "Incident investigations, stop-work, emergency command and timeline",
      "Announcements, safety documents, work-zone drawing, jobsite weather",
      "Insights, CSV exports, activity log and company settings",
    ]),
    release("Phase 1", "December 2026", ["Accounts and companies, jobsites, crews and check-in", "Hazard reports and corrective actions", "Alerts with acknowledgment, emergencies and roll call", "Offline outbox, iPhone and Android apps"])));
}
