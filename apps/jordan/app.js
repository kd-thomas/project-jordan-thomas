// JORDAN app: worker and foreman experiences.
//
// JORDAN supports existing traffic control, barriers and emergency
// procedures. It never shows a "you are safe" status: no alert received
// does not mean no danger.

import { api, session, net, onChange, load, send, outbox, flush, forgetAll, dropFailed, ApiError, ready } from "./api.js";
import { h, field, input, select, check, row, badge, empty, skeleton, message, toast, submitter, when, ago, holdButton, qrSvg, currentPosition, vibrate, alarm, dictation } from "./ui.js";
import { t, setLanguage, getLanguage } from "./i18n.js";
import { registerWorkday, drawFeatures, prefetchEmergencyInfo } from "./workday.js";
import { photoPicker, queuedUploads, dropUpload, releaseUploads } from "./photos.js";
import { registerCompany, needsSecondStep, locationSharingControl, stopLocationSharing, hazardExtras, siteRows, noticesBanner } from "./company.js";

const SUPERVISORS = ["admin", "foreman"];
const SEVERITY_LABEL = { low: "Low", medium: "Medium", high: "High", critical: "Critical" };
const STATUS_LABEL = { open: "Open", acknowledged: "Acknowledged", in_progress: "In progress", resolved: "Resolved", verified: "Verified" };
const ALERT_LABEL = { info: "Info", warning: "Warning", emergency: "Emergency" };
const PEOPLE_STATUS = { on_site: "On site", checked_out: "Checked out", not_checked_in: "Not checked in" };
const ROLL_LABEL = { safe: "Reported OK", needs_help: "Needs help", unknown: "No answer" };

const app = document.getElementById("app");
const state = { me: null, meta: null, alerts: [], shownAlerts: new Set(), home: null };
const isSupervisor = () => SUPERVISORS.includes(state.me?.role);

// ---- Appearance ----------------------------------------------------------

function applyAppearance() {
  let appearance = "road";
  try { appearance = localStorage.getItem("jordan.appearance") || "road"; } catch {}
  document.documentElement.dataset.appearance = appearance;
}
applyAppearance();

// ---- Router ----------------------------------------------------------------

const routes = [];
function on(pattern, render, options = {}) { routes.push({ pattern, render, ...options }); }
export function go(path) { if (location.hash !== "#" + path) location.hash = path; else render(); }

async function render() {
  const raw = location.hash.slice(1) || "/home";
  const [path, query = ""] = raw.split("?");
  const params = new URLSearchParams(query);

  if (!session.token) {
    if (path === "/join" && params.get("code")) { try { sessionStorage.setItem("jordan.pendingCode", params.get("code")); } catch {} }
    if (!["/welcome", "/signin", "/signin/code", "/register", "/help", "/limits", "/status", "/forgot", "/reset"].includes(path)) return go("/welcome");
  } else if (!state.me) {
    try {
      // Opening JORDAN with no signal uses the last copy saved on this phone.
      state.me = (await load("me", "/me")).data;
      setLanguage(state.me.user.language);
    } catch (error) {
      if (!session.token) return go("/welcome");
      return paint(screen({ title: "JORDAN", tabs: false }, message("error", error.message), h("button", { class: "btn", type: "button", onClick: () => { state.me = null; render(); } }, t("Try again"))));
    }
  }
  if (session.token && !state.me?.companyId && !["/company", "/me", "/help", "/limits", "/join", "/status", "/support", "/me/security"].includes(path) && !path.startsWith("/platform") && !path.startsWith("/support/")) return go("/company");

  for (const route of routes) {
    const match = path.match(route.pattern);
    if (match) {
      try {
        await route.render(...match.slice(1), params);
      } catch (error) {
        paint(screen({ title: t("Something went wrong") }, message("error", error.message)));
      }
      document.querySelector("h1")?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      if (state.me?.companyId && Date.now() - (state.lastPoll || 0) > 10000) pollAlerts();
      return;
    }
  }
  go("/home");
}
window.addEventListener("hashchange", render);

function paint(node) { app.replaceChildren(node); }

// ---- Frame -----------------------------------------------------------------

function tabs() {
  const items = isSupervisor()
    ? [["/home", "Home", "i-home"], ["/hazards", "Hazards", "i-hazard"], ["/alerts", "Alerts", "i-alert"], ["/work", "Work", "i-work"], ["/me", "Me", "i-me"]]
    : [["/home", "Home", "i-home"], ["/report", "Report", "i-hazard"], ["/alerts", "Alerts", "i-alert"], ["/work", "Work", "i-work"], ["/me", "Me", "i-me"]];
  let current = "/" + (location.hash.slice(2).split(/[/?]/)[0] || "home");
  if (!items.some(([href]) => href.split("?")[0] === current)) current = current === "/emergency" ? "/home" : "/work";
  const unacked = state.alerts.filter((a) => a.addressed && a.active && !a.acknowledgedAt).length + (state.unread || 0);
  return h("nav", { class: "tabs", "aria-label": t("Main") },
    items.map(([href, label, icon]) => h("a", {
      href: "#" + href, "aria-current": href.split("?")[0] === current ? "page" : null,
    }, h("span", { class: "icon " + icon, "aria-hidden": "true" }), t(label),
    href === "/alerts" && unacked ? h("span", { class: "count" }, h("span", { class: "visually-hidden" }, t("unacknowledged") + " "), unacked) : null)));
}

function statusStrip() {
  const pending = [...outbox(), ...queuedUploads()];
  const failed = pending.filter((i) => i.failed);
  const push = window.JORDAN_PUSH_READY;
  return h("div", { class: "netbar", "aria-live": "polite" },
    h("span", { class: "pill" + (net.online ? "" : " is-off") }, net.online ? t("Connected") : t("Offline")),
    pending.length ? h("a", { class: "pill is-pending", href: "#/me/outbox" }, t("{n} waiting to send", { n: pending.length - failed.length }) + (failed.length ? " · " + t("{n} not accepted", { n: failed.length }) : "")) : null,
    h("a", { class: "pill" + (push ? "" : " is-off"), href: "#/limits" }, push ? t("Push alerts on") : t("Alerts only while open")),
  );
}

function screen({ title, back, lead, tabs: showTabs = true, wide = false }, ...children) {
  const view = h("main", { class: "view" + (showTabs && session.token && state.me?.companyId ? "" : " no-tabs") + (wide ? " wide" : "") },
    h("div", { class: "topbar" },
      back ? h("a", { class: "back", href: "#" + back }, t("Back"))
        : h("div", { class: "brand" }, h("img", { src: "/apps/worksite-link/icons/jordan-mark-128.png", alt: "", width: 36, height: 36 }), "JORDAN"),
      state.me?.memberships?.length ? h("span", { class: "muted" }, state.me.memberships.find((m) => m.companyId === state.me.companyId)?.companyName ?? "") : null),
    session.token ? statusStrip() : null,
    h("h1", { tabindex: "-1" }, title),
    lead ? h("p", { class: "lead" }, lead) : null,
    children);
  const frame = h("div", {}, view, showTabs && session.token && state.me?.companyId ? tabs() : null);
  return frame;
}

onChange(() => {
  const strip = document.querySelector(".netbar");
  if (strip) strip.replaceWith(statusStrip());
  if (!session.token && location.hash !== "#/welcome" && !location.hash.startsWith("#/signin") && !location.hash.startsWith("#/status")) {
    state.me = null;
    go("/signin");
  }
});

// ---- Launch ----------------------------------------------------------------

function launch() {
  let seen = false;
  try { seen = sessionStorage.getItem("jordan.launch") === "1"; sessionStorage.setItem("jordan.launch", "1"); } catch {}
  if (seen || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const letters = [..."JORDAN"].map((letter, i) => h("span", { style: "--i:" + i }, letter));
  const el = h("div", { class: "launch", role: "presentation" },
    h("div", { class: "launch-road", "aria-hidden": "true" }, h("div", { class: "launch-road-surface" }, h("span", { class: "launch-lane" }))),
    h("div", { class: "launch-sign" }, h("div", { class: "launch-board", role: "img", "aria-label": "JORDAN" }, letters),
      h("div", { class: "launch-posts", "aria-hidden": "true" }, h("span"), h("span"))),
    h("p", { class: "launch-tag" }, "Jobsite Oncoming Risk Detection & Alert Network"),
    h("button", { class: "launch-skip", type: "button" }, t("Skip")));
  const finish = () => el.remove();
  el.addEventListener("click", finish);
  el.addEventListener("animationend", (event) => { if (event.target === el) finish(); });
  document.body.append(el);
}

// ---- Welcome, sign in, register ---------------------------------------------

on(/^\/welcome$/, () => {
  paint(h("main", { class: "welcome" },
    h("div", { class: "brand" }, h("img", { src: "/apps/worksite-link/icons/jordan-mark-128.png", alt: "", width: 36, height: 36 }), "JORDAN"),
    h("div", { class: "welcome-mark", "aria-hidden": "true" }),
    h("h1", { tabindex: "-1" }, t("Every road worker deserves to make it home.")),
    h("p", { class: "lead" }, t("Shift details, hazard reports, crew alerts and accountability for road crews. JORDAN supports your traffic control, barriers and emergency procedures. It does not replace them.")),
    h("a", { class: "btn block big", href: "#/signin" }, t("Sign in")),
    h("a", { class: "btn plain block big", href: "#/register" }, t("Create account")),
    h("p", {}, h("a", { href: "#/limits" }, t("What JORDAN can and cannot do"))),
    languageToggle()));
});

function languageToggle() {
  const next = getLanguage() === "es" ? "en" : "es";
  return h("button", { class: "link-button", type: "button", onClick: () => { setLanguage(next); render(); } }, next === "es" ? "Español" : "English");
}

on(/^\/signin$/, () => {
  const form = h("form", { class: "plate" },
    field(t("Email"), input("email", { type: "email", autocomplete: "email", required: true, inputmode: "email" })),
    field(t("Password"), input("password", { type: "password", autocomplete: "current-password", required: true })),
    h("button", { class: "btn block big", type: "submit" }, t("Sign in")));
  submitter(form, async (data) => {
    const result = await api.login(data);
    if (needsSecondStep(result)) return;
    session.set(result.token);
    state.me = null;
    afterSignIn();
  });
  paint(screen({ title: t("Sign in"), back: "/welcome", tabs: false }, form,
    h("p", {}, h("a", { href: "#/forgot" }, t("Forgot your password?")))));
});

on(/^\/forgot$/, async () => {
  const { emailConfigured } = await meta();
  if (!emailConfigured) {
    return paint(screen({ title: t("Forgot your password?"), back: "/signin", tabs: false },
      h("p", { class: "lead" }, t("Ask your company admin to reset your access, or contact JORDAN support."))));
  }
  const form = h("form", { class: "plate" },
    field(t("Email"), input("email", { type: "email", autocomplete: "email", required: true, inputmode: "email" })),
    h("button", { class: "btn block big", type: "submit" }, t("Email me a reset link")));
  submitter(form, async (data, status) => {
    await api.post("/auth/reset/request", data);
    status.replaceChildren(message("notice", t("If that email has a JORDAN account, a reset link is on its way. Check your inbox.")));
  });
  paint(screen({ title: t("Forgot your password?"), back: "/signin", tabs: false }, form));
});

on(/^\/reset$/, (params) => {
  const form = h("form", { class: "plate" },
    field(t("New password"), input("password", { type: "password", autocomplete: "new-password", required: true, minlength: 10 }), t("At least 10 characters.")),
    h("button", { class: "btn block big", type: "submit" }, t("Save new password")));
  submitter(form, async (data) => {
    await api.post("/auth/reset", { token: params.get("token"), password: data.password });
    session.set(null);
    forgetAll();
    toast(t("Password changed. Sign in with the new one."));
    go("/signin");
  });
  paint(screen({ title: t("Choose a new password"), back: "/signin", tabs: false }, form));
});

on(/^\/register$/, () => {
  const form = h("form", { class: "plate" },
    field(t("Full name"), input("name", { autocomplete: "name", required: true, maxlength: 80 })),
    field(t("Email"), input("email", { type: "email", autocomplete: "email", required: true, inputmode: "email" })),
    field(t("Password"), input("password", { type: "password", autocomplete: "new-password", required: true, minlength: 10 }), t("At least 10 characters.")),
    h("label", { class: "check" }, h("input", { type: "checkbox", name: "acceptTerms", required: true }),
      h("span", {}, t("I agree to the "), h("a", { href: "/apps/jordan/terms.html", target: "_blank", rel: "noopener" }, t("Terms")), t(" and "),
        h("a", { href: "/apps/jordan/privacy.html", target: "_blank", rel: "noopener" }, t("Privacy Policy")), ".")),
    h("button", { class: "btn block big", type: "submit" }, t("Create account")));
  submitter(form, async (data) => {
    const result = await api.register({ ...data, language: getLanguage() });
    session.set(result.token);
    state.me = null;
    afterSignIn();
  });
  paint(screen({ title: t("Create account"), back: "/welcome", tabs: false, lead: t("Your employer gives you a join code. Foremen and admins can start a company after signing up.") }, form));
});

function afterSignIn() {
  let code = null;
  try { code = sessionStorage.getItem("jordan.pendingCode"); } catch {}
  go(code ? "/company?code=" + encodeURIComponent(code) : "/home");
}

// ---- Company: join or create ----------------------------------------------

on(/^\/(?:company|join)$/, (params) => {
  let code = params.get("code") || "";
  try { code ||= sessionStorage.getItem("jordan.pendingCode") || ""; sessionStorage.removeItem("jordan.pendingCode"); } catch {}
  const joinForm = h("form", { class: "plate" },
    field(t("Join code"), input("code", { required: true, value: code, autocapitalize: "characters", maxlength: 20, style: "text-transform:uppercase;letter-spacing:.15em" }), t("From your foreman, or scan the QR code they show you.")),
    h("button", { class: "btn block big", type: "submit" }, t("Join company")));
  submitter(joinForm, async (data) => {
    await api.post("/companies/join", data);
    state.me = null;
    go("/home");
  });
  const createForm = h("form", { class: "plate" },
    field(t("Company name"), input("name", { required: true, maxlength: 100, autocomplete: "organization" })),
    h("button", { class: "btn plain block", type: "submit" }, t("Create company")));
  submitter(createForm, async (data) => {
    await api.post("/companies", data);
    state.me = null;
    toast(t("Company created. You are its admin."));
    go("/team");
  });
  const memberships = state.me?.memberships ?? [];
  paint(screen({ title: t("Your company"), tabs: Boolean(state.me?.companyId), back: state.me?.companyId ? "/me" : null },
    memberships.length > 1 ? [h("h2", {}, t("Switch company")), h("div", { class: "list" }, memberships.map((m) => row({
      title: m.companyName, detail: t(m.role), onClick: async () => { await api.post("/session/company", { companyId: m.companyId }); state.me = null; go("/home"); },
    })))] : null,
    h("h2", {}, t("Join with a code")), joinForm,
    h("h2", {}, t("Starting JORDAN for your company?")), createForm,
    !state.me?.companyId ? h("p", {}, h("button", { class: "link-button", type: "button", onClick: signOut }, t("Sign out"))) : null));
});

// ---- Home ------------------------------------------------------------------

on(/^\/home$/, async () => {
  paint(screen({ title: t("Today") }, skeleton(3)));
  const { data: home, savedAt, stale } = await load("home", "/home");
  state.home = home;
  if (!stale) prefetchEmergencyInfo(home.jobsite?.id);
  state.unread = home.unreadNotifications || 0;
  const supervisor = isSupervisor();
  const site = home.jobsite;
  const parts = [];

  if (stale) parts.push(message("error", t("Offline. Showing what JORDAN had at {time}.", { time: when(savedAt) })));
  const notice = await noticesBanner();
  if (notice) parts.push(notice);

  for (const emergency of home.emergencies) {
    parts.push(h("a", { class: "stop-sign", href: "#/emergency/" + emergency.id, style: "display:block;text-decoration:none" },
      h("p", { class: "sign-title" }, (emergency.drill ? t("Drill") + ": " : "") + t(emergency.typeLabel)),
      h("p", {}, emergency.jobsiteName + " · " + t("Open roll call"))));
  }

  // Never a green "safe" state: say what JORDAN knows and what it does not.
  parts.push(h("div", { class: "plate" },
    h("p", { class: "sign-title" }, home.unacknowledgedAlerts ? t(home.unacknowledgedAlerts === 1 ? "1 alert needs your answer" : "{n} alerts need your answer", { n: home.unacknowledgedAlerts }) : t("No unanswered alerts")),
    h("p", { class: "muted", style: "margin:0" }, t("No alert does not mean no danger. Follow your traffic control plan, barriers and site procedures.")),
    home.unacknowledgedAlerts ? h("a", { class: "btn small", href: "#/alerts", style: "margin-top:12px" }, t("Open alerts")) : null));

  parts.push(...workdayBlocks(home));
  if (supervisor) parts.push(await foremanPanel(home));
  else parts.push(workerPanel(home));

  parts.push(h("h2", {}, t("Today's jobsite")));
  if (site) {
    parts.push(h("div", { class: "guide" },
      h("p", { class: "sign-title" }, site.name),
      site.address ? h("p", { style: "margin:0" }, site.address) : null,
      site.operatingHours ? h("p", { style: "margin:4px 0 0" }, t("Hours") + ": " + site.operatingHours) : null,
      home.crew ? h("p", { style: "margin:4px 0 0" }, t("Crew") + ": " + home.crew.crewName + (home.crew.foremanName ? " · " + t("Foreman") + ": " + home.crew.foremanName : "")) : null,
      site.assemblyPoint ? h("p", { style: "margin:4px 0 0" }, t("Assembly point") + ": " + site.assemblyPoint) : null,
      h("div", { class: "row-actions", style: "margin-top:12px" },
        h("a", { class: "btn plain small", href: "#/sites/" + site.id }, t("Site details")),
        h("a", { class: "btn plain small", href: "#/emergency-info" }, t("Emergency info")),
        home.crew?.foremanPhone ? h("a", { class: "btn plain small", href: "tel:" + home.crew.foremanPhone }, t("Call foreman")) : null)));
    parts.push(checkinControl(home));
  } else {
    parts.push(empty(supervisor ? t("No jobsite yet. Create one under Sites.") : t("You are not on a crew yet. Your foreman assigns you, or check in at a jobsite below.")));
    parts.push(h("a", { class: "btn plain block", href: "#/sites" }, t("Find a jobsite")));
  }
  if (home.openHazards) parts.push(row({ title: t("{n} open hazards", { n: home.openHazards }), detail: site ? site.name : t("All jobsites"), href: "#/hazards?view=open" }));
  if (home.unreadNotifications) parts.splice(1, 0, row({ title: t(home.unreadNotifications === 1 ? "1 new update" : "{n} new updates", { n: home.unreadNotifications }), detail: t("Assignments, report updates and reminders"), href: "#/alerts?view=inbox" }));
  if (home.assignedActions) parts.push(row({ title: t("{n} corrective actions assigned to you", { n: home.assignedActions }), href: "#/hazards?view=assigned" }));

  paint(screen({ title: t("Today") }, parts));
});

// Phase 2 items on Home: stop-work, weather, today's shift, things to sign
// or confirm, readiness and the end-of-shift summary.
function workdayBlocks(home) {
  const out = [];
  const site = home.jobsite;
  if (home.stopWork) {
    out.push(h("a", { class: "stop-sign", href: "#/stop-work/" + home.stopWork.id, style: "display:block;text-decoration:none;margin-top:14px" },
      h("p", { class: "sign-title" }, t("Stop work in effect")), h("p", { style: "margin:0" }, home.stopWork.reason)));
  }
  for (const a of home.weather?.alerts ?? []) {
    out.push(h("a", { class: "warning-sign", href: "#/sites/" + site.id + "/weather", style: "display:block;text-decoration:none;margin-top:14px" }, h("p", { class: "sign-title" }, a.event), h("p", { style: "margin:0" }, a.headline)));
  }
  for (const i of home.weather?.indicators ?? []) {
    out.push(h("a", { class: "warning-sign", href: "#/sites/" + site.id + "/weather", style: "display:block;text-decoration:none;margin-top:14px" }, h("p", { style: "margin:0;font-weight:800" }, i.message)));
  }
  const todo = home.toAcknowledge ?? {};
  const items = [
    todo.shifts ? row({ title: t(todo.shifts === 1 ? "1 shift change to confirm" : "{n} shift changes to confirm", { n: todo.shifts }), href: "#/schedule", icon: { class: "sev-warning", text: t("Confirm") } }) : null,
    home.briefingToSign ? row({ title: t("Sign briefing: {title}", { title: home.briefingToSign.title }), href: "#/briefings/" + home.briefingToSign.id, icon: { class: "sev-warning", text: t("Sign") } }) : null,
    todo.announcements ? row({ title: t("{n} announcements to read", { n: todo.announcements }), href: "#/announcements", icon: { class: "sev-info", text: t("Read") } }) : null,
    todo.documents ? row({ title: t("{n} safety documents to read", { n: todo.documents }), href: "#/documents", icon: { class: "sev-info", text: t("Read") } }) : null,
    todo.training ? row({ title: t("{n} training items to finish", { n: todo.training }), href: "#/training", icon: { class: "sev-info", text: t("Train") } }) : null,
  ].filter(Boolean);
  if (items.length) out.push(h("h2", {}, t("To do")), h("div", { class: "list" }, items));
  const shift = home.myShift ?? (isSupervisor() ? home.siteShift : null);
  if (shift) out.push(row({ title: t("Shift") + ": " + when(shift.startsAt) + " – " + when(shift.endsAt), detail: [shift.jobsiteName, shift.crewName].filter(Boolean).join(" · "), href: "#/schedule/" + shift.id }));
  if (home.readiness && site) {
    const r = home.readiness;
    out.push(row({
      title: r.approval ? t("Readiness signed off by {name}", { name: r.approval.approvedBy }) : r.checksComplete ? t("Checks done. Readiness not signed off.") : t("{n} required checks not done", { n: r.missing }),
      detail: t("Records that checks were done. It does not mean the work zone is safe."), href: "#/sites/" + site.id + "/readiness",
      icon: r.approval ? { class: "status", text: t("Signed") } : { class: "sev-warning", text: t("Open") },
    }));
  }
  if (home.endOfShift) {
    const e = home.endOfShift;
    out.push(h("div", { class: "guide", style: "margin-top:14px" }, h("p", { class: "sign-title" }, t("Today")),
      h("p", { style: "margin:0" }, t("{h} hours on site · {r} reports · {b} briefings signed · {c} checklists", { h: e.hours, r: e.reports, b: e.briefingsSigned, c: e.checklists }))));
  }
  return out;
}

function workerPanel(home) {
  return h("div", { class: "stack", style: "margin-top:16px" },
    h("a", { class: "btn hazard block big", href: "#/report" + (home.jobsite ? "?site=" + home.jobsite.id : "") }, t("Report a hazard")),
    h("div", { class: "row-actions" },
      h("a", { class: "btn plain", href: "#/checklists" }, t("Checklists")),
      h("a", { class: "btn plain", href: "#/schedule" }, t("My schedule")),
      h("a", { class: "btn stop", href: "#/stop-work/new" + (home.jobsite ? "?site=" + home.jobsite.id : "") }, t("Stop work"))),
    home.jobsite ? holdButton(t("Hold for emergency"), "stop", () => go("/emergency/new?site=" + home.jobsite.id)) : null);
}

async function foremanPanel(home) {
  const site = home.jobsite;
  let roster = null;
  if (site) {
    try { roster = (await load("roster-" + site.id, "/jobsites/" + site.id + "/roster")).data; } catch {}
  }
  return h("div", { class: "stack", style: "margin-top:16px" },
    roster ? h("div", { class: "stats" },
      h("a", { class: "stat", href: "#/sites/" + site.id + "/roster" }, h("strong", {}, roster.counts.onSite), h("span", {}, t("On site"))),
      h("a", { class: "stat", href: "#/sites/" + site.id + "/roster" }, h("strong", {}, roster.counts.expected), h("span", {}, t("Expected"))),
      h("a", { class: "stat" + (roster.counts.missing ? " is-alert" : ""), href: "#/sites/" + site.id + "/roster" }, h("strong", {}, roster.counts.missing), h("span", {}, t("Not checked in"))))
      : null,
    h("div", { class: "row-actions" },
      h("a", { class: "btn", href: "#/alerts/new" + (site ? "?site=" + site.id : "") }, t("Send alert")),
      h("a", { class: "btn hazard", href: "#/report" + (site ? "?site=" + site.id : "") }, t("Report hazard")),
      site ? h("a", { class: "btn plain", href: "#/sites/" + site.id + "/summary" }, t("Daily summary")) : null,
      h("a", { class: "btn plain", href: "#/checklists" }, t("Checklists")),
      h("a", { class: "btn plain", href: "#/briefings/new" }, t("Give briefing")),
      h("a", { class: "btn plain", href: "#/schedule" }, t("Schedule")),
      h("a", { class: "btn plain", href: "#/ops" }, t("All jobsites")),
      h("a", { class: "btn stop", href: "#/stop-work/new" + (site ? "?site=" + site.id : "") }, t("Stop work"))),
    site ? holdButton(t("Hold to declare emergency"), "stop", () => go("/emergency/new?site=" + site.id)) : null);
}

function checkinControl(home) {
  const site = home.jobsite;
  const here = home.checkin?.jobsiteId === site.id;
  const status = h("div", { "aria-live": "polite" });
  const button = h("button", { class: "btn block " + (here ? "plain" : ""), type: "button" }, here ? t("Check out") : t("Check in at {site}", { site: site.name }));
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      if (here) {
        const r = await send("checkout", "POST", "/check-out", {}, t("Check out"));
        stopLocationSharing();
        toast(r.sent ? t("Checked out. Thanks for today.") : t("Saved. Check-out sends when you have signal."));
      } else {
        const location = document.getElementById("share-location")?.checked ? await currentPosition() : null;
        const r = await send("checkin", "POST", "/jobsites/" + site.id + "/check-in", location || {}, t("Check in at {site}", { site: site.name }));
        toast(r.sent ? t("Checked in.") : t("Saved. Check-in sends when you have signal."));
      }
      render();
    } catch (error) {
      status.replaceChildren(message("error", error.message));
      button.disabled = false;
    }
  });
  return h("div", { class: "stack", style: "margin-top:14px" },
    here ? h("p", { class: "muted", style: "margin:0" }, t("Checked in at {time}.", { time: when(home.checkin.checkedInAt) })) : null,
    button,
    here ? null : h("label", { class: "check" }, h("input", { type: "checkbox", id: "share-location" }), h("span", {}, t("Add my location to this check-in (once, not tracked)"))),
    here ? locationSharingControl(home) : h("a", { class: "btn ghost block", href: "#/check-in" }, t("Check in with a jobsite code")),
    status);
}

// ---- Hazard reporting ------------------------------------------------------

async function meta() {
  state.meta ||= await api.get("/meta").catch(() => ({
    hazardCategories: ["Vehicle intrusion", "Speeding or dangerous driver", "Barrier or traffic-control failure", "Equipment or machinery", "Environmental", "PPE", "Unsafe work practice", "Crash", "Worker injury", "Other"],
    severities: ["low", "medium", "high", "critical"],
    emergencyTypes: { vehicle_intrusion: "Vehicle intrusion", medical: "Medical emergency", fire_evacuation: "Fire or evacuation", severe_weather: "Severe weather", other: "Emergency" },
  }));
  return state.meta;
}

async function jobsiteOptions() {
  try {
    const { data } = await load("jobsites", "/jobsites");
    return data.jobsites.filter((s) => s.status !== "closed");
  } catch (error) {
    // No signal and no saved list: today's jobsite is enough to report a hazard.
    if (error.status === 0 && state.home?.jobsite) return [state.home.jobsite];
    throw error;
  }
}

on(/^\/report$/, async (params) => {
  const [{ hazardCategories, severities }, sites] = await Promise.all([meta(), jobsiteOptions()]);
  const chosenSite = params.get("site") || state.home?.jobsite?.id || sites[0]?.id;
  if (!sites.length) return paint(screen({ title: t("Report a hazard"), back: "/home" }, empty(t("There is no jobsite to report on yet."))));
  const location = h("p", { class: "hint" }, t("No location attached."));
  let coords = null;
  const locate = h("button", { class: "btn plain small", type: "button" }, t("Add my location"));
  locate.addEventListener("click", async () => {
    location.textContent = t("Finding your location…");
    coords = await currentPosition();
    location.textContent = coords ? t("Location attached (within {m} m).", { m: coords.accuracy }) : t("Location unavailable. Describe where it is instead.");
  });
  // Or drop a pin on the jobsite map where the hazard is.
  const pinMap = h("div", { class: "map", hidden: true });
  const similar = h("div", { "aria-live": "polite" });
  // Photos are saved against the report's id now and send once the report has arrived.
  const hazardId = crypto.randomUUID();
  const photos = photoPicker({ entity: "hazard", entityId: hazardId, phase: "before", remote: false, title: t("Photos (optional)") });
  const pin = h("button", { class: "btn plain small", type: "button" }, t("Place on map"));
  pin.addEventListener("click", () => {
    pinMap.hidden = false;
    const site = sites.find((x) => x.id === (form.jobsiteId?.value || chosenSite)) ?? {};
    showMap(pinMap, site, true, (a, b) => { coords = { latitude: Number(a.toFixed(6)), longitude: Number(b.toFixed(6)) }; location.textContent = t("Pin placed on the map."); });
    pin.remove();
  });
  const form = h("form", { class: "plate" },
    h("fieldset", { style: "border:0;padding:0;margin:0" }, h("legend", { class: "label" }, t("What is it?")),
      h("div", { class: "choices" }, hazardCategories.map((c) => h("label", { class: "choice" },
        h("input", { type: "radio", name: "category", value: c, required: true, checked: params.get("category") === c }),
        h("span", {}, t(c)))))),
    check("happeningNow", t("Happening right now")),
    check("nearMiss", t("This was a near miss")),
    field(t("How serious?"), select("severity", severities.map((s) => [s, t(SEVERITY_LABEL[s])]), "medium")),
    (() => {
      const box = h("textarea", { name: "note", required: true, maxlength: 2000, placeholder: t("Example: barrel line knocked down at the taper, lane 2") });
      return [field(t("What happened and where?"), box), dictation(box, { start: t("Speak"), stop: t("Stop"), failed: t("Could not hear that. Try again or type it."), denied: t("Microphone is off for JORDAN. Turn it on in your phone settings, or type it."), fallback: t("Tip: tap the microphone on your keyboard to speak instead of typing.") })];
    })(),
    sites.length > 1 ? field(t("Jobsite"), select("jobsiteId", sites.map((s) => [s.id, s.name]), chosenSite)) : h("input", { type: "hidden", name: "jobsiteId", value: chosenSite }),
    h("div", { class: "row-actions", style: "align-items:center" }, locate, pin, location), pinMap,
    similar,
    photos,
    nameChoice(),
    h("button", { class: "btn hazard block big", type: "submit" }, t("Send report")));
  // Already reported nearby? Offer "I see it too" before a second report.
  const checkSimilar = async () => {
    const category = form.querySelector('input[name="category"]:checked')?.value;
    const jobsiteId = form.jobsiteId?.value || chosenSite;
    if (!category || !net.online) return similar.replaceChildren();
    const query = "?jobsiteId=" + jobsiteId + "&category=" + encodeURIComponent(category) + (coords ? "&latitude=" + coords.latitude + "&longitude=" + coords.longitude : "");
    const found = await api.get("/hazards/similar" + query).catch(() => null);
    if (!found?.hazards.length) return similar.replaceChildren();
    similar.replaceChildren(h("div", { class: "plate" },
      h("p", { class: "sign-title" }, t("Already reported nearby?")),
      h("p", { class: "hint" }, t("If one of these is the same hazard, tap I see it too. Supervisors see that more people noticed it. If it is different or worse, send your own report.")),
      h("div", { class: "list" }, found.hazards.map((hz) => h("div", { class: "similar-item" },
        h("a", { href: "#/hazards/" + hz.id }, ago(hz.reportedAt) + ": " + hz.note.slice(0, 100)),
        h("button", { class: "btn plain small", type: "button", onClick: async () => {
          try { await api.post("/hazards/" + hz.id + "/actions", { action: "seen_too" }); toast(t("Thanks. Supervisors can see you saw it too.")); go("/hazards/" + hz.id); }
          catch (error) { toast(error.message); }
        } }, t("I see it too")))))));
  };
  form.addEventListener("change", (e) => { if (e.target.name === "category" || e.target.name === "jobsiteId") checkSimilar(); });
  submitter(form, async (data) => {
    if (data.identity) { data.confidential = data.identity !== "named"; data.anonymous = data.identity === "anonymous"; delete data.identity; }
    const body = { ...data, id: hazardId, reportedAt: new Date().toISOString(), ...(coords || {}) };
    const result = await send("hazard", "POST", "/hazards", body, t("Hazard report") + ": " + t(data.category));
    await releaseUploads("hazard", hazardId);
    if (result.sent) {
      if (data.anonymous) { toast(t("Sent without your name.")); return go("/hazards/" + result.data.hazard.id); }
      toast(photos.count() ? t("Report sent. Photos are sending.") : t("Report sent to your supervisors."));
      go("/hazards/" + result.data.hazard.id);
    } else {
      toast(t("No signal. Report saved on this phone and will send automatically."));
      go("/home");
    }
  });
  paint(screen({ title: t("Report a hazard"), back: "/home", lead: t("If anyone is in danger now, move to safety and use your site's emergency procedure first.") }, form));
});

// Who sees the reporter's name. Anonymous only when the company allows it.
function nameChoice() {
  if (!state.me?.companyOptions?.allowAnonymousReports) return check("confidential", t("Keep my name from other workers (supervisors still see it)"));
  const option = (value, label, detail, checked) => h("label", { class: "choice wide" },
    h("input", { type: "radio", name: "identity", value, checked }), h("span", {}, h("strong", {}, label), h("br"), h("small", {}, detail)));
  return h("fieldset", { style: "border:0;padding:0;margin:0 0 12px" }, h("legend", { class: "label" }, t("Who sees your name?")),
    h("div", { class: "choices one" },
      option("named", t("Everyone in my company"), t("Supervisors can follow up with you."), true),
      option("confidential", t("Supervisors only"), t("Other workers see it as confidential."), false),
      option("anonymous", t("No one"), t("JORDAN does not keep your name. No one can ask you questions or tell you when it is fixed."), false)));
}

on(/^\/hazards$/, async (params) => {
  const view = params.get("view") || (isSupervisor() ? "open" : "mine");
  const filters = { open: "?status=open", closed: "?status=closed", mine: "?mine=1", assigned: "?assigned=1", all: "" };
  const search = params.get("q") || "";
  const query = (filters[view] ?? "") + (search ? (filters[view] ? "&" : "?") + "q=" + encodeURIComponent(search) : "");
  paint(screen({ title: t("Hazards") }, skeleton(4)));
  const { data, stale, savedAt } = await load("hazards-" + view, "/hazards" + query);
  const segment = h("div", { class: "segmented", role: "group", "aria-label": t("Filter") },
    [["open", "Open"], ["mine", "Mine"], ["assigned", "Assigned"], ["closed", "Closed"]].map(([key, label]) =>
      h("button", { type: "button", "aria-pressed": String(view === key), onClick: () => go("/hazards?view=" + key) }, t(label))));
  const searchForm = h("form", { role: "search" }, h("label", { class: "visually-hidden", for: "hz-q" }, t("Search reports")),
    input("q", { id: "hz-q", type: "search", value: search, placeholder: t("Search reports") }));
  searchForm.addEventListener("submit", (e) => { e.preventDefault(); go("/hazards?view=" + view + "&q=" + encodeURIComponent(searchForm.q.value)); });
  const pending = outbox().filter((i) => i.kind === "hazard");
  paint(screen({ title: t("Hazards") },
    segment, searchForm,
    stale ? message("error", t("Offline. Showing what JORDAN had at {time}.", { time: when(savedAt) })) : null,
    h("a", { class: "btn hazard block", href: "#/report", style: "margin:14px 0" }, t("Report a hazard")),
    pending.length ? [h("h2", {}, t("Waiting to send")), h("div", { class: "list" }, pending.map((p) => row({ title: p.label, detail: t("Saved {time}. Not sent yet.", { time: when(p.queuedAt) }) })))] : null,
    data.hazards.length ? h("div", { class: "list" }, data.hazards.map(hazardRow)) : empty(t("No reports here."))));
});

const EVENT_LABEL = { reported: "Reported", seen_again: "Reported again", seen_too: "Seen too", duplicate: "Closed as duplicate", comment: "Comment" };

// Notes can name another report as /hazards/<id>: show it as a link.
function linkedNote(text) {
  const parts = text.split(/(\/hazards\/[a-f0-9-]{36})/);
  return parts.map((part) => (/^\/hazards\/[a-f0-9-]{36}$/.test(part) ? h("a", { href: "#" + part }, t("the other report")) : part));
}

function hazardRow(hz) {
  return row({
    title: t(hz.category) + (hz.nearMiss ? " · " + t("Near miss") : ""),
    detail: [t(STATUS_LABEL[hz.status]), hz.jobsiteName, ago(hz.reportedAt), hz.assignedName ? t("Owner") + ": " + hz.assignedName : null].filter(Boolean).join(" · "),
    icon: { class: "sev-" + hz.severity, text: t(SEVERITY_LABEL[hz.severity]) },
    href: "#/hazards/" + hz.id,
  });
}

on(/^\/hazards\/([a-f0-9-]{36})$/, async (hazardId) => {
  const { hazard, events } = await api.get("/hazards/" + hazardId);
  const supervisor = isSupervisor();
  const actions = h("div", { class: "stack" });
  const note = h("textarea", { name: "note", maxlength: 2000, id: "hz-note" });
  const status = h("div", { "aria-live": "polite" });
  const act = (action, extra = {}) => async () => {
    status.replaceChildren();
    try {
      await api.post("/hazards/" + hazardId + "/actions", { action, note: note.value, ...extra });
      toast(t("Saved."));
      render();
    } catch (error) { status.replaceChildren(message("error", error.message)); }
  };
  const mineToWork = hazard.assignedUserId === state.me.user.id;
  const buttons = [];
  if (supervisor && hazard.status === "open") buttons.push(h("button", { class: "btn", type: "button", onClick: act("acknowledge") }, t("Acknowledge")));
  if ((supervisor || mineToWork) && ["open", "acknowledged"].includes(hazard.status)) buttons.push(h("button", { class: "btn plain", type: "button", onClick: act("start") }, t("Start work")));
  if ((supervisor || mineToWork) && ["open", "acknowledged", "in_progress"].includes(hazard.status)) buttons.push(h("button", { class: "btn plain", type: "button", onClick: act("resolve") }, t("Mark resolved")));
  if (supervisor && hazard.status === "resolved") buttons.push(h("button", { class: "btn", type: "button", onClick: act("verify") }, t("Verify fix")));
  if (supervisor && ["resolved", "verified"].includes(hazard.status)) buttons.push(h("button", { class: "btn hazard", type: "button", onClick: act("reopen") }, t("Reopen")));
  // Mentions: pick people to notify about this comment.
  const mentions = new Map();
  const chips = h("div", { class: "row-actions" });
  const drawChips = () => chips.replaceChildren(...[...mentions].map(([uid, name]) => h("span", { class: "chip" }, "@" + name,
    h("button", { type: "button", class: "chip-x", "aria-label": t("Remove {name}", { name }), onClick: () => { mentions.delete(uid); drawChips(); } }, "×"))));
  const people = (await api.get("/company/members").catch(() => ({ members: [] }))).members.filter((m) => m.status === "active" && m.id !== state.me.user.id);
  const mentionPick = select("mention", [["", t("Mention someone…")], ...people.map((m) => [m.id, m.name])], "", { "aria-label": t("Mention someone") });
  mentionPick.addEventListener("change", () => {
    const person = people.find((m) => m.id === mentionPick.value);
    if (person) { mentions.set(person.id, person.name); drawChips(); }
    mentionPick.value = "";
  });
  buttons.push(h("button", { class: "btn ghost", type: "button", onClick: async () => {
    if (!note.value) return status.replaceChildren(message("error", t("Write a comment.")));
    await act("comment", { mentions: [...mentions.keys()] })();
  } }, t("Add comment")));
  const open = ["open", "acknowledged", "in_progress"].includes(hazard.status);
  if (open && !hazard.mine) buttons.push(h("button", { class: "btn ghost", type: "button", onClick: act("seen_too") }, t("I see it too")));
  if (supervisor && open && hazard.possibleDuplicateOf) buttons.push(h("button", { class: "btn ghost", type: "button", onClick: act("duplicate", { duplicateOf: hazard.possibleDuplicateOf }) }, t("Close as same as the earlier report")));
  if (supervisor) {
    buttons.push(h("button", { class: "btn ghost", type: "button", onClick: async () => {
      status.replaceChildren();
      if (!note.value) return status.replaceChildren(message("error", t("Write why it needs safety management in the note.")));
      try { await api.post("/hazards/" + hazardId + "/escalate", { note: note.value }); toast(t("Escalated to admins.")); render(); } catch (error) { status.replaceChildren(message("error", error.message)); }
    } }, t("Escalate to safety management")));
    buttons.push(h("a", { class: "btn ghost", href: "#/incidents/new?hazard=" + hazardId + "&site=" + hazard.jobsiteId + "&type=" + (hazard.category === "Vehicle intrusion" ? "vehicle_intrusion" : hazard.category === "Worker injury" ? "injury" : hazard.category === "Crash" ? "crash" : "near_miss") }, t("Open incident record")));
  }

  let assign = null;
  if (supervisor && !["resolved", "verified"].includes(hazard.status)) {
    const { members } = await api.get("/company/members");
    const who = select("assigneeId", [["", t("Choose a person")], ...members.filter((m) => m.status === "active").map((m) => [m.id, m.name])], hazard.assignedUserId);
    const due = input("dueAt", { type: "datetime-local" });
    assign = h("div", { class: "plate" }, h("p", { class: "sign-title" }, t("Corrective action owner")),
      field(t("Owner"), who), field(t("Deadline"), due),
      h("button", { class: "btn plain", type: "button", onClick: () => who.value ? act("assign", { assigneeId: who.value, dueAt: due.value ? new Date(due.value).toISOString() : null })() : status.replaceChildren(message("error", t("Choose an owner."))) }, t("Assign")));
  }

  actions.append(field(t("Note (required to resolve or reopen)"), note), people.length ? field(t("Mention"), mentionPick) : null, chips, h("div", { class: "row-actions" }, buttons), status);
  paint(screen({ title: t(hazard.category), back: "/hazards" },
    h("div", { class: "row-actions", style: "margin-bottom:12px" },
      badge("sev", hazard.severity, t(SEVERITY_LABEL[hazard.severity])),
      h("span", { class: "badge status" }, t(STATUS_LABEL[hazard.status])),
      hazard.nearMiss ? h("span", { class: "badge status" }, t("Near miss")) : null,
      hazard.happeningNow ? h("span", { class: "badge sev-warning" }, t("Was happening now")) : null,
      hazard.duplicateOf ? h("span", { class: "badge status" }, t("Duplicate")) : null),
    hazard.duplicateOf ? h("p", { class: "notice", style: "margin-bottom:12px" }, t("Same hazard as an earlier report. "), h("a", { href: "#/hazards/" + hazard.duplicateOf }, t("Open the earlier report"))) : null,
    hazard.anonymous ? h("p", { class: "notice", style: "margin-bottom:12px" }, t("Sent without a name. Comments and actions on this page show the name of whoever adds them.")) : null,
    !hazard.duplicateOf && hazard.possibleDuplicateOf ? h("p", { class: "notice", style: "margin-bottom:12px" }, t("This may be the same hazard as an earlier report. "), h("a", { href: "#/hazards/" + hazard.possibleDuplicateOf }, t("Open the earlier report"))) : null,
    h("div", { class: "plate" },
      h("p", { style: "margin-top:0;white-space:pre-wrap" }, hazard.note),
      h("p", { class: "muted", style: "margin-bottom:0" }, [hazard.jobsiteName, t("Reported by {name}", { name: t(hazard.reporterName) }), when(hazard.reportedAt)].join(" · ")),
      hazard.latitude != null ? h("p", { class: "muted" }, t("Location") + ": " + hazard.latitude.toFixed(5) + ", " + hazard.longitude.toFixed(5)) : null,
      hazard.assignedName ? h("p", { class: "muted" }, t("Owner") + ": " + hazard.assignedName + (hazard.dueAt ? " · " + t("Due") + " " + when(hazard.dueAt) : "")) : null),
    assign,
    h("h2", {}, t("Photos")),
    h("div", { class: "plate" },
      photoPicker({ entity: "hazard", entityId: hazardId, phase: "before", admin: state.me.role === "admin", title: t("Before: as reported") }),
      photoPicker({ entity: "hazard", entityId: hazardId, phase: "after", admin: state.me.role === "admin", title: t("After: once fixed") })),
    h("h2", {}, t("Actions")), actions,
    await hazardExtras(hazard),
    h("h2", {}, t("History")),
    h("ol", { class: "timeline" }, events.map((e) => h("li", {}, h("strong", {}, t(EVENT_LABEL[e.type] ?? e.type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()))),
      e.userName ? [" · ", e.userName] : hazard.anonymous && e.type === "reported" ? [" · ", t("Anonymous")] : null, " · ", when(e.createdAt), e.note ? h("div", {}, linkedNote(e.note)) : null)))));
});

// ---- Alerts -----------------------------------------------------------------

on(/^\/alerts$/, async (params) => {
  const view = params.get("view") || "alerts";
  const segment = h("div", { class: "segmented", role: "group", "aria-label": t("Show") },
    [["alerts", "Alerts"], ["inbox", "Updates"]].map(([key, label]) =>
      h("button", { type: "button", "aria-pressed": String(view === key), onClick: () => go("/alerts?view=" + key) },
        t(label) + (key === "inbox" && state.unread ? " (" + state.unread + ")" : ""))));
  if (view === "inbox") {
    const { notifications } = await api.get("/notifications");
    paint(screen({ title: t("Updates") }, segment,
      h("p", { class: "muted" }, t("Assignments, report updates, reminders and escalations.")),
      notifications.length ? h("div", { class: "list" }, notifications.map((n) => row({
        title: (n.readAt ? "" : "● ") + n.title, detail: n.body + " · " + when(n.createdAt), href: n.link ? "#" + n.link : null,
      }))) : empty(t("No updates yet."))));
    if (notifications.some((n) => !n.readAt)) { await api.post("/notifications/read").catch(() => {}); state.unread = 0; }
    return;
  }
  await pollAlerts();
  const list = state.alerts;
  paint(screen({ title: t("Alerts") }, segment,
    isSupervisor() ? h("a", { class: "btn block", href: "#/alerts/new", style: "margin:14px 0" }, t("Send an alert")) : null,
    list.length ? h("div", { class: "list" }, list.map((a) => row({
      title: a.title,
      detail: [a.jobsiteName, when(a.createdAt), a.active ? t("Active") : a.endReason === "all_clear" ? t("All clear given") : a.endReason === "cancelled" ? t("Cancelled") : t("Expired"),
        a.addressed ? (a.acknowledgedAt ? t("You acknowledged") : t("Needs your acknowledgment")) : null].filter(Boolean).join(" · "),
      icon: { class: a.drill ? "drill" : "sev-" + a.severity, text: a.drill ? t("Drill") : t(ALERT_LABEL[a.severity]) },
      href: "#/alerts/" + a.id,
    }))) : empty(t("No alerts yet. That does not mean there is no danger."))));
});

on(/^\/alerts\/new$/, async (params) => {
  if (!isSupervisor()) return go("/alerts");
  const [sites, { crews }, { members }] = await Promise.all([jobsiteOptions(), api.get("/crews"), api.get("/company/members")]);
  const templates = [
    ["", t("Write my own")],
    ["Vehicle in work zone|A vehicle has entered the work zone. Move to your safe area now.|emergency", t("Vehicle in work zone")],
    ["Speeding traffic|Speeding traffic near the taper. Stay behind the barrier and watch your back.|warning", t("Speeding traffic")],
    ["Barrier damaged|Barrier is damaged. Stay out of the affected area until it is repaired.|warning", t("Barrier damaged")],
    ["Severe weather|Severe weather approaching. Follow the foreman's instructions and move to shelter.|warning", t("Severe weather")],
    ["Stop work|Stop work now and wait for instructions from your foreman.|emergency", t("Stop work")],
    ["Safety briefing|Daily safety briefing at the assembly point in 10 minutes.|info", t("Safety briefing")],
  ];
  const template = select("template", templates, "");
  const form = h("form", { class: "plate" },
    field(t("Start from"), template),
    field(t("Jobsite"), select("jobsiteId", sites.map((s) => [s.id, s.name]), params.get("site") || state.home?.jobsite?.id)),
    field(t("Who"), select("crewId", [["", t("Everyone at this jobsite")], ["zone", t("Only people checked in inside the drawn work zone")],
      ...crews.map((c) => [c.id, t("Crew") + ": " + c.name]), ...members.filter((m) => m.status === "active").map((m) => ["user:" + m.id, t("Only {name}", { name: m.name })])], "")),
    field(t("Severity"), select("severity", [["info", t("Info")], ["warning", t("Warning")], ["emergency", t("Emergency")]], "warning")),
    field(t("Title"), input("title", { required: true, maxlength: 80 })),
    field(t("Message"), h("textarea", { name: "body", required: true, maxlength: 1000 })),
    field(t("Ends after"), select("expiresInMinutes", [["30", t("30 minutes")], ["120", t("2 hours")], ["480", t("8 hours")]], "120")),
    check("drill", t("This is a drill")),
    h("button", { class: "btn block big", type: "submit" }, t("Send alert")));
  template.addEventListener("change", () => {
    const [title, body, severity] = template.value.split("|");
    if (!title) return;
    form.title.value = t(title);
    form.body.value = t(body);
    form.severity.value = severity;
  });
  submitter(form, async (data) => {
    const who = data.crewId;
    const result = await api.post("/alerts", {
      ...data, crewId: who && who !== "zone" && !who.startsWith("user:") ? who : null, zoneOnly: who === "zone",
      userId: who?.startsWith("user:") ? who.slice(5) : null, expiresInMinutes: Number(data.expiresInMinutes),
    });
    toast(t("Alert sent to {n} people.", { n: result.audienceSize }));
    go("/alerts/" + result.alertId);
  });
  paint(screen({ title: t("Send an alert"), back: "/alerts", lead: t("Alerts reach phones that have JORDAN open, and phones with push turned on. Keep using radios, horns and your site's warning procedures.") }, form));
});

on(/^\/alerts\/([a-f0-9-]{36})$/, async (alertId) => {
  await pollAlerts();
  const alert = state.alerts.find((a) => a.id === alertId);
  if (!alert) return paint(screen({ title: t("Alert"), back: "/alerts" }, empty(t("This alert is not available."))));
  const parts = [
    h("div", { class: alert.severity === "emergency" ? "stop-sign" : alert.severity === "warning" ? "warning-sign" : "guide" },
      h("p", { class: "sign-title" }, (alert.drill ? t("Drill") + ": " : "") + alert.title),
      h("p", { style: "white-space:pre-wrap" }, alert.body),
      h("p", { style: "margin:0" }, [alert.jobsiteName, t("From {name}", { name: alert.senderName ?? t("Former member") }), when(alert.createdAt)].join(" · "))),
  ];
  if (alert.addressed && !alert.acknowledgedAt) {
    parts.push(h("button", { class: "btn block big", type: "button", style: "margin-top:16px", onClick: async () => { await ackAlert(alert.id); render(); } }, t("I got this alert")));
  } else if (alert.acknowledgedAt) {
    parts.push(h("p", { class: "muted" }, t("You acknowledged at {time}.", { time: when(alert.acknowledgedAt) })));
  }
  if (isSupervisor()) {
    const r = await api.get("/alerts/" + alertId + "/receipts");
    parts.push(h("h2", {}, t("Delivery")),
      h("div", { class: "stats" },
        h("div", { class: "stat" }, h("strong", {}, r.counts.total), h("span", {}, t("Sent to"))),
        h("div", { class: "stat" }, h("strong", {}, r.counts.seen), h("span", {}, t("Received"))),
        h("div", { class: "stat" + (r.counts.acknowledged < r.counts.total ? " is-alert" : "") }, h("strong", {}, r.counts.acknowledged), h("span", {}, t("Acknowledged")))),
      h("p", { class: "muted" }, t("Received means the phone opened JORDAN and loaded this alert. If someone has not received it, reach them another way: radio, horn or in person.")),
      h("div", { class: "list" }, r.receipts.map((p) => row({ title: p.name, detail: p.acknowledgedAt ? t("Acknowledged {time}", { time: when(p.acknowledgedAt) }) : p.seenAt ? t("Received {time}, not acknowledged", { time: when(p.seenAt) }) : t("Not received yet") }))));
    if (alert.active) {
      parts.push(h("div", { class: "row-actions", style: "margin-top:16px" },
        h("button", { class: "btn", type: "button", onClick: async () => { await api.post("/alerts/" + alertId + "/end", { reason: "all_clear" }); toast(t("All clear sent.")); render(); } }, t("Give all clear")),
        h("button", { class: "btn ghost", type: "button", onClick: async () => { await api.post("/alerts/" + alertId + "/end", { reason: "cancelled" }); render(); } }, t("Cancel alert"))));
    }
  }
  paint(screen({ title: t(ALERT_LABEL[alert.severity]), back: "/alerts" }, parts));
});

async function ackAlert(alertId) {
  const r = await send("ack", "POST", "/alerts/" + alertId + "/ack", {}, t("Alert acknowledgment"));
  const alert = state.alerts.find((a) => a.id === alertId);
  if (alert && r.sent) alert.acknowledgedAt = r.data.acknowledgedAt;
  toast(r.sent ? t("Acknowledged.") : t("No signal. Your acknowledgment will send when you reconnect. Use your radio now."));
}

async function pollAlerts() {
  if (!session.token || !state.me?.companyId) return;
  state.lastPoll = Date.now();
  try {
    const { alerts } = await api.get("/alerts");
    state.alerts = alerts;
    const tabsEl = document.querySelector(".tabs");
    if (tabsEl) tabsEl.replaceWith(tabs());
    const urgent = alerts.find((a) => a.addressed && a.active && !a.acknowledgedAt && a.severity !== "info" && !state.shownAlerts.has(a.id));
    if (urgent) showAlertOverlay(urgent);
  } catch {}
}

function showAlertOverlay(alert) {
  state.shownAlerts.add(alert.id);
  document.querySelector(".overlay")?.remove();
  vibrate(alert.severity === "emergency" ? [600, 200, 600, 200, 600] : [300, 150, 300]);
  alarm(alert.severity);
  const close = () => overlay.remove();
  const overlay = h("div", { class: "overlay" + (alert.severity === "warning" ? " is-warning" : ""), role: "alertdialog", "aria-modal": "true", "aria-labelledby": "ov-title" },
    h("p", { class: "badge " + (alert.drill ? "drill" : "status") }, alert.drill ? t("Drill") : t(ALERT_LABEL[alert.severity])),
    h("h1", { id: "ov-title", tabindex: "-1" }, alert.title),
    h("p", {}, alert.body),
    h("p", { style: "font-size:1rem" }, alert.jobsiteName + " · " + when(alert.createdAt)),
    h("button", { class: "btn plain block big", type: "button", onClick: async () => { await ackAlert(alert.id); close(); render(); } }, t("I got this alert")),
    /emergency|intrusion/i.test(alert.severity + alert.title) ? h("a", { class: "btn block", href: "#/emergency-for-alert/" + alert.id, onClick: close }, t("Open roll call")) : null,
    h("button", { class: "btn ghost block", type: "button", onClick: close }, t("Close without acknowledging")));
  document.body.append(overlay);
  overlay.querySelector("h1").focus();
}

on(/^\/emergency-for-alert\/([a-f0-9-]{36})$/, async () => {
  const { emergencies } = await api.get("/emergencies");
  go(emergencies[0] ? "/emergency/" + emergencies[0].id : "/alerts");
});

// ---- Emergency ----------------------------------------------------------------

on(/^\/emergency\/new$/, async (params) => {
  const [{ emergencyTypes }, sites] = await Promise.all([meta(), jobsiteOptions()]);
  const siteId = params.get("site") || state.home?.jobsite?.id || sites[0]?.id;
  const site = sites.find((s) => s.id === siteId);
  const declare = (type) => async () => {
    const drill = document.getElementById("em-drill")?.checked;
    const where = await currentPosition(5000);
    try {
      const r = await api.post("/emergencies", { jobsiteId: siteId, type, drill, ...(where || {}) });
      go("/emergency/" + r.emergency.id);
    } catch (error) {
      if (error.status === 0) {
        paint(screen({ title: t("No connection"), back: "/home" },
          h("div", { class: "stop-sign" }, h("p", { class: "sign-title" }, t("JORDAN could not reach the server. Your crew has NOT been alerted by JORDAN.")),
            h("p", {}, t("Use your radio, horn and site emergency procedure now."))),
          h("a", { class: "btn stop block big", href: "tel:911", style: "margin-top:16px" }, t("Call 911"))));
      } else toast(error.message);
    }
  };
  paint(screen({ title: t("Emergency"), back: "/home", lead: t("Get to safety first. Then pick what is happening. JORDAN alerts everyone at this jobsite who has the app and starts a roll call.") },
    h("a", { class: "btn stop block big", href: "tel:911" }, t("Call 911")),
    site ? h("p", { class: "muted" }, t("For responders") + ": " + site.name + (site.address ? ", " + site.address : "") + (site.latitude != null ? " · " + site.latitude.toFixed(5) + ", " + site.longitude.toFixed(5) : "")) : null,
    h("h2", {}, t("What is happening?")),
    h("div", { class: "stack" }, Object.entries(emergencyTypes).map(([type, label]) => holdButton(t(label), type === "vehicle_intrusion" ? "stop" : "hazard", declare(type), 1500))),
    isSupervisor() ? h("label", { class: "check", style: "margin-top:12px" }, h("input", { type: "checkbox", id: "em-drill" }), h("span", {}, t("This is a drill"))) : null));
});

on(/^\/emergency\/([a-f0-9-]{36})$/, async (emergencyId) => {
  const data = await api.get("/emergencies/" + emergencyId);
  const e = data.emergency;
  const answer = (status) => async () => {
    const where = await currentPosition(5000);
    const r = await send("rollcall", "POST", "/emergencies/" + emergencyId + "/roll-call", { status, ...(where || {}) }, t("Roll call answer"));
    toast(r.sent ? t("Your status was sent.") : t("No signal. Your status will send when you reconnect. Use your radio."));
    render();
  };
  const parts = [
    h("div", { class: "stop-sign" },
      h("p", { class: "sign-title" }, (e.drill ? t("Drill") + ": " : "") + t(e.typeLabel)),
      h("p", { style: "margin:0" }, [e.jobsiteName, t("Declared by {name}", { name: e.declaredBy }), when(e.declaredAt)].join(" · ")),
      e.note ? h("p", {}, e.note) : null,
      e.closedAt ? h("p", { style: "font-weight:900" }, t("Closed {time}: {note}", { time: when(e.closedAt), note: e.closingNote })) : null,
      e.closedAt && e.workMayResume !== null ? h("p", { style: "font-weight:900" }, e.workMayResume ? t("Work may resume.") : t("Work stays stopped.")) : null,
      h("p", { style: "margin:8px 0 0" }, e.commanderName ? t("In charge: {name}", { name: e.commanderName }) : t("No one has taken charge in JORDAN yet."))),
    h("div", { class: "row-actions", style: "margin-top:12px" },
      isSupervisor() && !e.closedAt && e.commanderUserId !== state.me.user.id ? h("button", { class: "btn plain small", type: "button", onClick: async () => { await api.post("/emergencies/" + emergencyId + "/command"); toast(t("You are in charge.")); render(); } }, t("Take charge")) : null,
      isSupervisor() ? h("a", { class: "btn plain small", href: "#/emergency/" + emergencyId + "/timeline" }, t("Timeline")) : null,
      e.closedAt && !e.drill && !e.incidentId ? h("a", { class: "btn plain small", href: "#/incidents/new?emergency=" + emergencyId + "&site=" + e.jobsiteId + "&type=" + (e.type === "vehicle_intrusion" ? "vehicle_intrusion" : e.type === "medical" ? "injury" : "other") }, t("Start post-incident review")) : null,
      e.incidentId ? h("a", { class: "btn plain small", href: "#/incidents/" + e.incidentId }, t("Incident record")) : null),
  ];
  if (!e.closedAt) {
    parts.push(h("h2", {}, t("Your status")),
      h("p", { class: "muted" }, e.myStatus === "unknown" ? t("Not answered yet.") : t("You answered: {s}.", { s: t(ROLL_LABEL[e.myStatus]) })),
      h("div", { class: "grid-2 stack" },
        h("button", { class: "btn block big", type: "button", onClick: answer("safe") }, t("I'm OK")),
        h("button", { class: "btn stop block big", type: "button", onClick: answer("needs_help") }, t("I need help"))),
      h("p", { class: "hint", style: "color:var(--ground-muted)" }, t("Your answer includes your location once, if you allow it, so your foreman can find you.")),
      h("a", { class: "btn plain block", href: "tel:911", style: "margin-top:10px" }, t("Call 911")));
  }
  parts.push(h("h2", {}, t("For responders")),
    h("div", { class: "plate" },
      h("p", { style: "margin:0;font-weight:900" }, e.jobsiteName),
      e.address ? h("p", { style: "margin:4px 0 0" }, e.address) : null,
      e.siteLatitude != null ? h("p", { style: "margin:4px 0 0" }, t("Coordinates") + ": " + e.siteLatitude.toFixed(5) + ", " + e.siteLongitude.toFixed(5)) : null,
      e.assemblyPoint ? h("p", { style: "margin:4px 0 0" }, t("Assembly point") + ": " + e.assemblyPoint) : null,
      e.emergencyContacts ? h("p", { style: "margin:4px 0 0;white-space:pre-wrap" }, e.emergencyContacts) : null));
  parts.push(h("h2", {}, t("Roll call")),
    h("div", { class: "stats" },
      h("div", { class: "stat" + (data.counts.needsHelp ? " is-alert" : "") }, h("strong", {}, data.counts.needsHelp), h("span", {}, t("Need help"))),
      h("div", { class: "stat" + (data.counts.unknown ? " is-alert" : "") }, h("strong", {}, data.counts.unknown), h("span", {}, t("No answer"))),
      h("div", { class: "stat" }, h("strong", {}, data.counts.safe), h("span", {}, t("Reported OK")))),
    h("p", { class: "muted" }, t("No answer means JORDAN does not know. Check on that person directly.")),
    h("div", { class: "list" }, data.people.map((p) => row({
      title: p.name,
      detail: t(ROLL_LABEL[p.status]) + (p.updatedAt ? " · " + when(p.updatedAt) : "") + (p.latitude != null ? " · " + t("Location") + " " + p.latitude.toFixed(5) + ", " + p.longitude.toFixed(5) + " (±" + Math.round(p.accuracy ?? 0) + " m)" : ""),
      icon: { class: p.status === "needs_help" ? "sev-critical" : p.status === "unknown" ? "sev-warning" : "status", text: t(ROLL_LABEL[p.status]) },
    }))));
  if (isSupervisor() && !e.closedAt) {
    const closeForm = h("form", { class: "plate" },
      field(t("Closing note"), h("textarea", { name: "note", required: true, maxlength: 1000, placeholder: t("What happened, who is cared for, and whether work may resume") })),
      data.counts.needsHelp ? check("confirmNeedsHelp", t("I confirm everyone who needed help is being cared for")) : null,
      h("fieldset", { style: "border:0;padding:0" }, h("legend", { class: "label" }, t("Can work resume?")),
        h("div", { class: "choices" },
          h("label", { class: "choice" }, h("input", { type: "radio", name: "resume", value: "yes", required: true }), h("span", {}, t("Yes, work may resume"))),
          h("label", { class: "choice" }, h("input", { type: "radio", name: "resume", value: "no", required: true }), h("span", {}, t("No, work stays stopped"))))),
      h("button", { class: "btn block", type: "submit" }, e.drill ? t("End drill") : t("Close emergency")));
    submitter(closeForm, async (d) => { await api.post("/emergencies/" + emergencyId + "/close", { note: d.note, confirmNeedsHelp: d.confirmNeedsHelp, workMayResume: d.resume === "yes" }); toast(t("Closed.")); render(); });
    parts.push(h("h2", {}, t("Close")), h("p", { class: "muted" }, t("Close only when the scene is safe and everyone is accounted for under your company's procedure.")), closeForm);
  }
  paint(screen({ title: e.closedAt ? t("Emergency closed") : t("Emergency"), back: "/home" }, parts));
  if (!e.closedAt) scheduleRefresh(10000);
});

let refreshTimer;
function scheduleRefresh(ms) {
  clearTimeout(refreshTimer);
  const hash = location.hash;
  refreshTimer = setTimeout(() => { if (location.hash === hash && !document.hidden && !document.activeElement?.matches("textarea, input")) render(); }, ms);
}

// ---- Jobsites ----------------------------------------------------------------

on(/^\/sites$/, async () => {
  const { data } = await load("jobsites", "/jobsites");
  paint(screen({ title: t("Jobsites"), back: "/work" },
    isSupervisor() ? h("div", { class: "row-actions", style: "margin-bottom:14px" },
      h("a", { class: "btn", href: "#/sites/new" }, t("New jobsite")),
      h("a", { class: "btn plain", href: "#/crews" }, t("Crews")),
      h("a", { class: "btn plain", href: "#/team" }, t("Team"))) : null,
    data.jobsites.length ? h("div", { class: "list" }, data.jobsites.map((s) => row({
      title: s.name, detail: [t(s.status.replace(/^./, (c) => c.toUpperCase())), s.address].filter(Boolean).join(" · "), href: "#/sites/" + s.id,
    }))) : empty(t("No jobsites yet."))));
});

on(/^\/sites\/([a-f0-9-]{36})$/, async (siteId) => {
  const { jobsite: s } = (await load("site-" + siteId, "/jobsites/" + siteId)).data;
  const mapEl = h("div", { class: "map", "aria-label": t("Map of {site}", { site: s.name }) });
  const detail = (label, value) => value ? h("p", { style: "margin:6px 0 0" }, h("strong", {}, label + ": "), h("span", { style: "white-space:pre-wrap" }, value)) : null;
  const directions = s.latitude != null ? "https://www.google.com/maps/dir/?api=1&destination=" + s.latitude + "," + s.longitude : null;
  paint(screen({ title: s.name, back: "/sites" },
    h("div", { class: "row-actions", style: "margin-bottom:12px" }, h("span", { class: "badge status" }, t(s.status.replace(/^./, (c) => c.toUpperCase()))),
      h("span", { class: "muted" }, t("Updated {time}", { time: when(s.updatedAt) }))),
    s.latitude != null ? mapEl : null,
    h("div", { class: "plate", style: "margin-top:12px" },
      detail(t("Address"), s.address), detail(t("Hours"), s.operatingHours), detail(t("Roadway and traffic"), s.roadway),
      detail(t("Lane closures"), s.laneClosures), detail(t("Assembly point"), s.assemblyPoint),
      detail(t("Emergency contacts"), s.emergencyContacts), detail(t("Safety notes"), s.safetyNotes)),
    h("div", { class: "row-actions", style: "margin-top:14px" },
      directions ? h("a", { class: "btn plain", href: directions, target: "_blank", rel: "noopener" }, t("Directions")) : null,
      h("a", { class: "btn hazard", href: "#/report?site=" + s.id }, t("Report hazard")),
      isSupervisor() ? h("a", { class: "btn plain", href: "#/sites/" + s.id + "/roster" }, t("Roster")) : null,
      isSupervisor() ? h("a", { class: "btn plain", href: "#/sites/" + s.id + "/summary" }, t("Daily summary")) : null,
      isSupervisor() ? h("a", { class: "btn ghost", href: "#/sites/" + s.id + "/edit" }, t("Edit")) : null),
    h("div", { class: "list", style: "margin-top:14px" },
      row({ title: t("Weather"), detail: t("National Weather Service forecast and warnings"), href: "#/sites/" + s.id + "/weather" }),
      row({ title: t("Work zone map"), detail: t("Zone outline, restricted areas, staging, access routes"), href: "#/sites/" + s.id + "/zones" }),
      isSupervisor() ? row({ title: t("Readiness"), detail: t("Required checks and sign-off before work"), href: "#/sites/" + s.id + "/readiness" }) : null,
      row({ title: t("Safety documents"), href: "#/documents" }),
      isSupervisor() ? row({ title: t("Shift handoffs"), href: "#/sites/" + s.id + "/handoffs" }) : null,
      isSupervisor() ? row({ title: t("History"), detail: t("Everything recorded at this jobsite"), href: "#/sites/" + s.id + "/history" }) : null,
      siteRows(s),
      isSupervisor() ? row({ title: t("Duplicate as a new jobsite"), detail: t("Copies details and drawn zones"), onClick: async () => { const r = await api.post("/jobsites/" + s.id + "/duplicate", {}); toast(t("Copy created.")); go("/sites/" + r.jobsite.id + "/edit"); } }) : null),
    h("div", { style: "margin-top:14px" }, checkinControl({ jobsite: s, checkin: state.home?.checkin }))));
  if (s.latitude != null) showMap(mapEl, s, false).then(async (map) => {
    if (!map) return;
    try { drawFeatures(window.L, map, (await api.get("/jobsites/" + s.id + "/features")).features); } catch {}
  });
});

async function leaflet() {
  if (window.L) return window.L;
  await new Promise((resolve, reject) => {
    document.head.append(h("link", { rel: "stylesheet", href: "/apps/worksite-link/vendor/leaflet/leaflet.css" }));
    const script = h("script", { src: "/apps/worksite-link/vendor/leaflet/leaflet.js" });
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
  return window.L;
}

async function showMap(el, site, editable, onPick) {
  try {
    const L = await leaflet();
    const center = site.latitude != null ? [site.latitude, site.longitude] : [39.96, -82.99];
    const map = L.map(el).setView(center, site.latitude != null ? 16 : 7);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map);
    let marker = site.latitude != null ? L.marker(center).addTo(map) : null;
    if (site.assemblyLatitude != null) L.circleMarker([site.assemblyLatitude, site.assemblyLongitude], { radius: 10, color: "#0b56c4" }).addTo(map).bindTooltip(t("Assembly point"));
    if (editable) {
      map.on("click", (event) => {
        marker ? marker.setLatLng(event.latlng) : (marker = L.marker(event.latlng).addTo(map));
        onPick(event.latlng.lat, event.latlng.lng);
      });
    }
    setTimeout(() => map.invalidateSize(), 50);
    return map;
  } catch {
    el.replaceChildren(empty(t("Map unavailable offline. Coordinates still work.")));
    return null;
  }
}

on(/^\/sites\/(new|[a-f0-9-]{36})\/?(edit)?$/, async (siteId) => {
  if (!isSupervisor()) return go("/sites");
  const s = siteId === "new" ? { status: "active" } : (await api.get("/jobsites/" + siteId)).jobsite;
  const lat = input("latitude", { inputmode: "decimal", value: s.latitude ?? "" });
  const lng = input("longitude", { inputmode: "decimal", value: s.longitude ?? "" });
  const mapEl = h("div", { class: "map" });
  const here = h("button", { class: "btn plain small", type: "button" }, t("Use my location"));
  here.addEventListener("click", async () => { const p = await currentPosition(); if (p) { lat.value = p.latitude.toFixed(6); lng.value = p.longitude.toFixed(6); } else toast(t("Location unavailable.")); });
  const area = (name, label, value, hint) => field(label, h("textarea", { name, maxlength: 2000, style: "min-height:80px" }, value ?? ""), hint);
  const form = h("form", { class: "plate" },
    field(t("Jobsite name"), input("name", { required: true, maxlength: 100, value: s.name ?? "" })),
    field(t("Address or description"), input("address", { maxlength: 200, value: s.address ?? "" })),
    h("p", { class: "label" }, t("Site pin: tap the map or enter coordinates")), mapEl,
    h("div", { class: "grid-2" }, field(t("Latitude"), lat), field(t("Longitude"), lng)), here,
    field(t("Status"), select("status", [["planned", t("Planned")], ["active", t("Active")], ["paused", t("Paused")], ["closed", t("Closed")]], s.status)),
    field(t("Operating hours"), input("operatingHours", { maxlength: 120, value: s.operatingHours ?? "", placeholder: "7:00 AM – 3:30 PM" })),
    area("roadway", t("Roadway and traffic direction"), s.roadway, t("Route, direction of traffic, speed limit, taper location.")),
    area("laneClosures", t("Lane closures"), s.laneClosures),
    field(t("Emergency assembly point"), input("assemblyPoint", { maxlength: 200, value: s.assemblyPoint ?? "" })),
    area("emergencyContacts", t("Site emergency contacts"), s.emergencyContacts, t("Names and numbers. Visible to everyone in your company.")),
    area("safetyNotes", t("Safety notes and restricted areas"), s.safetyNotes),
    h("button", { class: "btn block big", type: "submit" }, t("Save jobsite")));
  submitter(form, async (data) => {
    const body = { ...data, latitude: data.latitude || null, longitude: data.longitude || null };
    const r = siteId === "new" ? await api.post("/jobsites", body) : await api.put("/jobsites/" + siteId, body);
    toast(t("Jobsite saved."));
    go("/sites/" + r.jobsite.id);
  });
  paint(screen({ title: siteId === "new" ? t("New jobsite") : t("Edit jobsite"), back: siteId === "new" ? "/sites" : "/sites/" + siteId }, form));
  showMap(mapEl, s, true, (a, b) => { lat.value = a.toFixed(6); lng.value = b.toFixed(6); });
});

on(/^\/sites\/([a-f0-9-]{36})\/roster$/, async (siteId) => {
  if (!isSupervisor()) return go("/sites/" + siteId);
  const since = new Date(); since.setHours(0, 0, 0, 0);
  const r = await api.get("/jobsites/" + siteId + "/roster?since=" + encodeURIComponent(since.toISOString()));
  const fix = (userId, action) => async () => { await api.post("/jobsites/" + siteId + "/roster", { userId, action }); toast(t("Attendance corrected.")); render(); };
  paint(screen({ title: t("Crew roster"), back: "/sites/" + siteId, lead: t("Today since midnight. Updates every 20 seconds while open.") },
    h("div", { class: "stats" },
      h("div", { class: "stat" }, h("strong", {}, r.counts.onSite), h("span", {}, t("On site"))),
      h("div", { class: "stat" }, h("strong", {}, r.counts.expected), h("span", {}, t("Expected"))),
      h("div", { class: "stat" + (r.counts.missing ? " is-alert" : "") }, h("strong", {}, r.counts.missing), h("span", {}, t("Not checked in")))),
    r.counts.missing ? h("button", { class: "btn plain block", type: "button", style: "margin-top:14px", onClick: async () => {
      const x = await api.post("/jobsites/" + siteId + "/remind-missing"); toast(t("Reminder sent to {n} people.", { n: x.reminded }));
    } }, t("Remind people not checked in")) : null,
    r.people.length ? h("div", { class: "list", style: "margin-top:14px" }, r.people.map((p) => h("div", { class: "row no-icon" },
      h("span", {}, h("strong", {}, p.name),
        h("small", {}, [t(PEOPLE_STATUS[p.status]), p.crewName, p.checkedInAt ? t("in {time}", { time: when(p.checkedInAt) }) : null, p.checkedOutAt ? t("out {time}", { time: when(p.checkedOutAt) }) : null, p.method === "corrected" ? t("corrected by foreman") : null].filter(Boolean).join(" · "))),
      p.status === "on_site"
        ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: fix(p.userId, "check_out") }, t("Check out"))
        : h("button", { class: "btn plain small", type: "button", onClick: fix(p.userId, "check_in") }, t("Mark here"))))) : empty(t("No one assigned or checked in. Assign people under Crews."))));
  scheduleRefresh(20000);
});

on(/^\/sites\/([a-f0-9-]{36})\/summary$/, async (siteId) => {
  const since = new Date(); since.setHours(0, 0, 0, 0);
  const sinceIso = since.toISOString();
  const [{ jobsite }, roster, open, all] = await Promise.all([
    api.get("/jobsites/" + siteId),
    api.get("/jobsites/" + siteId + "/roster?since=" + encodeURIComponent(sinceIso)),
    api.get("/hazards?status=open&jobsiteId=" + siteId),
    api.get("/hazards?jobsiteId=" + siteId),
  ]);
  const today = all.hazards.filter((x) => x.reportedAt >= sinceIso);
  const alertsToday = state.alerts.filter((a) => a.jobsiteId === siteId && a.createdAt >= sinceIso);
  const text = [
    "JORDAN daily summary · " + jobsite.name + " · " + new Date().toLocaleDateString(),
    "Crew: " + roster.counts.onSite + " on site now, " + roster.counts.expected + " expected, " + roster.counts.missing + " not checked in.",
    "Hazards reported today: " + today.length + ". Open hazards carried forward: " + open.hazards.length + ".",
    ...open.hazards.map((x) => "- [" + x.severity + "] " + x.category + ": " + x.note.slice(0, 120) + (x.assignedName ? " (owner " + x.assignedName + ")" : "")),
    "Alerts sent today: " + alertsToday.length + ".",
  ].join("\n");
  paint(screen({ title: t("Daily summary"), back: "/sites/" + siteId },
    h("div", { class: "stats" },
      h("div", { class: "stat" }, h("strong", {}, roster.counts.onSite), h("span", {}, t("On site"))),
      h("div", { class: "stat" }, h("strong", {}, today.length), h("span", {}, t("Reported today"))),
      h("div", { class: "stat" + (open.hazards.length ? " is-alert" : "") }, h("strong", {}, open.hazards.length), h("span", {}, t("Open, carried forward")))),
    h("h2", {}, t("Open hazards")),
    open.hazards.length ? h("div", { class: "list" }, open.hazards.map(hazardRow)) : empty(t("No open hazard reports. Keep inspecting.")),
    h("h2", {}, t("Not checked in")),
    roster.people.filter((p) => p.status === "not_checked_in").length
      ? h("div", { class: "list" }, roster.people.filter((p) => p.status === "not_checked_in").map((p) => row({ title: p.name, detail: p.crewName })))
      : empty(t("Everyone expected has checked in today.")),
    h("button", { class: "btn plain block", type: "button", style: "margin-top:16px", onClick: async () => {
      if (navigator.share) await navigator.share({ title: "JORDAN daily summary", text }).catch(() => {});
      else { await navigator.clipboard?.writeText(text); toast(t("Summary copied.")); }
    } }, t("Share summary"))));
});

// ---- Safety operations overview (works on desktop and tablets) --------------------

on(/^\/ops$/, async () => {
  if (!isSupervisor()) return go("/home");
  const ops = await api.get("/operations");
  const total = (site) => Object.values(site.openHazards).reduce((a, b) => a + b, 0);
  const sites = ops.jobsites.map((site) => h("div", { class: site.emergency ? "stop-sign" : "plate" },
    h("p", { class: "sign-title" }, site.name),
    site.emergency ? h("p", { style: "margin:0 0 8px;font-weight:900" }, (site.emergency.drill ? t("Drill") + ": " : "") + t(site.emergency.typeLabel) + " · " + when(site.emergency.declaredAt)) : null,
    h("div", { class: "row-actions" },
      h("span", { class: "badge status" }, t("On site") + " " + site.onSite),
      ["critical", "high", "medium", "low"].filter((k) => site.openHazards[k]).map((k) => badge("sev", k, t(SEVERITY_LABEL[k]) + " " + site.openHazards[k])),
      !total(site) ? h("span", { class: "badge status" }, t("No open reports")) : null,
      site.unacknowledgedAlerts ? h("span", { class: "badge sev-warning" }, t("{n} unacknowledged", { n: site.unacknowledgedAlerts })) : null),
    h("div", { class: "row-actions", style: "margin-top:10px" },
      site.emergency ? h("a", { class: "btn plain small", href: "#/emergency/" + site.emergency.id }, t("Roll call")) : null,
      h("a", { class: "btn plain small", href: "#/sites/" + site.id + "/roster" }, t("Roster")),
      h("a", { class: "btn plain small", href: "#/hazards?view=open" }, t("Hazards")))));
  paint(screen({ title: t("Safety operations"), back: "/home", lead: t("All active jobsites. Updated {time}. Refreshes every 30 seconds.", { time: when(ops.generatedAt) }) },
    h("div", { class: "grid-2" }, sites.length ? sites : empty(t("No active jobsites."))),
    h("h2", {}, t("Overdue corrective actions")),
    ops.overdueActions.length ? h("div", { class: "list" }, ops.overdueActions.map((x) => row({ title: t(x.category) + " · " + x.jobsiteName, detail: t("Due") + " " + when(x.dueAt) + (x.ownerName ? " · " + x.ownerName : ""), href: "#/hazards/" + x.id }))) : empty(t("None overdue.")),
    h("h2", {}, t("Alerts waiting for acknowledgment")),
    ops.unacknowledgedAlerts.length ? h("div", { class: "list" }, ops.unacknowledgedAlerts.map((x) => row({ title: x.title, detail: t("{n} unacknowledged", { n: x.waiting }), href: "#/alerts/" + x.id }))) : empty(t("None waiting."))));
  scheduleRefresh(30000);
});

// ---- Crews and team -----------------------------------------------------------

on(/^\/crews$/, async () => {
  const [{ crews }, sites] = await Promise.all([api.get("/crews"), jobsiteOptions()]);
  paint(screen({ title: t("Crews"), back: "/sites" },
    isSupervisor() ? h("a", { class: "btn block", href: "#/crews/new", style: "margin-bottom:14px" }, t("New crew")) : null,
    crews.length ? h("div", { class: "list" }, crews.map((c) => row({
      title: c.name, detail: [sites.find((s) => s.id === c.jobsiteId)?.name ?? t("No jobsite"), c.foremanName ? t("Foreman") + ": " + c.foremanName : null, t("{n} people", { n: c.members.length })].filter(Boolean).join(" · "),
      href: isSupervisor() ? "#/crews/" + c.id : null,
    }))) : empty(t("No crews yet."))));
});

on(/^\/crews\/(new|[a-f0-9-]{36})$/, async (crewId) => {
  if (!isSupervisor()) return go("/crews");
  const [{ crews }, sites, { members }] = await Promise.all([api.get("/crews"), jobsiteOptions(), api.get("/company/members")]);
  const crew = crews.find((c) => c.id === crewId) ?? { members: [] };
  const active = members.filter((m) => m.status === "active");
  const form = h("form", { class: "plate" },
    field(t("Crew name"), input("name", { required: true, maxlength: 80, value: crew.name ?? "" })),
    field(t("Jobsite"), select("jobsiteId", [["", t("None")], ...sites.map((s) => [s.id, s.name])], crew.jobsiteId)),
    field(t("Foreman"), select("foremanUserId", [["", t("None")], ...active.filter((m) => m.role !== "worker").map((m) => [m.id, m.name])], crew.foremanUserId)),
    h("fieldset", { style: "border:0;padding:0" }, h("legend", { class: "label" }, t("Crew members")),
      active.map((m) => h("label", { class: "check" }, h("input", { type: "checkbox", name: "member", value: m.id, checked: crew.members.some((x) => x.id === m.id) }), h("span", {}, m.name + " · " + t(m.role))))),
    h("button", { class: "btn block big", type: "submit" }, t("Save crew")));
  submitter(form, async (data) => {
    const memberIds = [...form.querySelectorAll('input[name="member"]:checked')].map((el) => el.value);
    const body = { name: data.name, jobsiteId: data.jobsiteId || null, foremanUserId: data.foremanUserId || null, memberIds };
    crewId === "new" ? await api.post("/crews", body) : await api.put("/crews/" + crewId, body);
    toast(t("Crew saved."));
    go("/crews");
  });
  paint(screen({ title: crewId === "new" ? t("New crew") : t("Edit crew"), back: "/crews" }, form));
});

on(/^\/team$/, async () => {
  const [{ company, role }, { members }] = await Promise.all([api.get("/company"), api.get("/company/members")]);
  const joinUrl = window.JORDAN.publicUrl("/").href + "#/join?code=" + company.joinCode;
  const parts = [];
  if (company.joinCode) {
    parts.push(h("div", { class: "guide" },
      h("p", { class: "sign-title" }, t("Add your crew")),
      h("p", {}, t("Workers create an account, then enter this code. Or they scan the QR code with their phone camera.")),
      h("p", { class: "code" }, company.joinCode),
      qrSvg(joinUrl),
      h("div", { class: "row-actions", style: "margin-top:12px" },
        h("button", { class: "btn plain small", type: "button", onClick: async () => {
          const text = t("Join {company} on JORDAN: {url}", { company: company.name, url: joinUrl });
          if (navigator.share) await navigator.share({ text }).catch(() => {});
          else { await navigator.clipboard?.writeText(text); toast(t("Invite copied.")); }
        } }, t("Share invite")),
        role === "admin" ? h("button", { class: "btn ghost small", type: "button", style: "color:#fff;border-color:#fff", onClick: async () => {
          if (!confirm(t("Make a new code? The old code stops working."))) return;
          await api.post("/company/join-code"); render();
        } }, t("New code")) : null)));
  }
  parts.push(h("a", { class: "btn plain block", href: "#/team/invite", style: "margin-top:14px" }, t("Invite people or import a spreadsheet")));
  parts.push(h("h2", {}, t("People ({n})", { n: members.length })),
    h("div", { class: "list" }, members.map((m) => {
      if (role !== "admin") return row({ title: m.name, detail: t(m.role) + (m.status !== "active" ? " · " + t("Deactivated") : "") });
      const roleSelect = select("role", [["worker", t("worker")], ["foreman", t("foreman")], ["admin", t("admin")]], m.role, { "aria-label": t("Role for {name}", { name: m.name }) });
      const statusSelect = select("status", [["active", t("Active")], ["deactivated", t("Deactivated")]], m.status, { "aria-label": t("Access for {name}", { name: m.name }) });
      const save = async () => {
        try { await api.patch("/company/members/" + m.id, { role: roleSelect.value, status: statusSelect.value }); toast(t("Saved.")); }
        catch (error) { toast(error.message); render(); }
      };
      roleSelect.addEventListener("change", save);
      statusSelect.addEventListener("change", save);
      return h("div", { class: "plate" }, h("strong", {}, m.name), h("p", { class: "muted", style: "margin:2px 0 8px" }, [m.email, m.phone].filter(Boolean).join(" · ")),
        h("div", { class: "grid-2" }, roleSelect, statusSelect));
    })));
  paint(screen({ title: company.name, back: "/sites" }, parts));
});

// ---- Me -------------------------------------------------------------------------

on(/^\/me$/, async () => {
  const { user, memberships } = state.me;
  const form = h("form", { class: "plate" },
    field(t("Name"), input("name", { required: true, maxlength: 80, value: user.name, autocomplete: "name" })),
    field(t("Phone"), input("phone", { type: "tel", maxlength: 30, value: user.phone ?? "", autocomplete: "tel" }), t("Supervisors in your company can see it.")),
    field(t("Language"), select("language", [["en", "English"], ["es", "Español"]], user.language)),
    field(t("Emergency contact name"), input("emergencyContactName", { maxlength: 80, value: user.emergencyContactName ?? "" })),
    field(t("Emergency contact phone"), input("emergencyContactPhone", { type: "tel", maxlength: 30, value: user.emergencyContactPhone ?? "" })),
    h("button", { class: "btn block", type: "submit" }, t("Save profile")));
  submitter(form, async (data) => {
    state.me = await api.patch("/me", data);
    setLanguage(data.language);
    toast(t("Profile saved."));
    render();
  });
  let appearance = "road";
  try { appearance = localStorage.getItem("jordan.appearance") || "road"; } catch {}
  const look = h("div", { class: "segmented", role: "group", "aria-label": t("Appearance") },
    [["road", "Road (dark)"], ["sunlight", "Sunlight (high contrast)"]].map(([key, label]) => h("button", {
      type: "button", "aria-pressed": String(appearance === key),
      onClick: () => { try { localStorage.setItem("jordan.appearance", key); } catch {} applyAppearance(); render(); },
    }, t(label))));
  paint(screen({ title: user.name, lead: user.email + " · " + t(state.me.role) },
    form,
    h("h2", {}, t("Appearance")), look,
    h("h2", {}, t("Company")),
    h("div", { class: "list" },
      row({ title: memberships.find((m) => m.companyId === state.me.companyId)?.companyName ?? "", detail: memberships.length > 1 ? t("Switch or join another company") : t("Join another company"), href: "#/company" }),
      isSupervisor() ? row({ title: t("Team and join code"), href: "#/team" }) : null,
      row({ title: t("Notifications"), detail: t("Choose which routine updates you get"), href: "#/me/notifications" }),
      row({ title: t("My attendance"), href: "#/me/attendance" }),
      row({ title: t("Training and certifications"), href: "#/training" }),
      row({ title: t("Security"), detail: t("Two-step sign-in and app lock"), href: "#/me/security" }),
      row({ title: t("Signed-in devices"), detail: t("See and sign out other phones"), href: "#/me/devices" }),
      row({ title: t("Waiting to send"), detail: t("{n} items", { n: outbox().length }), href: "#/me/outbox" })),
    h("h2", {}, t("Help")),
    h("div", { class: "list" },
      row({ title: t("What JORDAN can and cannot do"), href: "#/limits" }),
      row({ title: t("Help and support"), href: "#/help" }),
      row({ title: t("Help tickets"), detail: t("Ask JORDAN support and see replies"), href: "#/support" }),
      row({ title: t("Service status"), href: "#/status" }),
      row({ title: t("Send feedback or report a bug"), href: "#/feedback" }),
      row({ title: t("What's new"), href: "#/releases" }),
      row({ title: t("Privacy Policy"), href: "/apps/jordan/privacy.html" }),
      row({ title: t("Terms"), href: "/apps/jordan/terms.html" })),
    h("div", { class: "stack", style: "margin-top:22px" },
      h("button", { class: "btn plain block", type: "button", onClick: signOut }, t("Sign out")),
      h("a", { class: "btn ghost block", href: "#/me/delete" }, t("Delete my account")))));
});

on(/^\/me\/devices$/, async () => {
  const { sessions } = await api.get("/me/sessions");
  paint(screen({ title: t("Signed-in devices"), back: "/me" },
    h("div", { class: "list" }, sessions.map((s) => row({
      title: (s.device || t("Unknown device")) + (s.current ? " · " + t("This device") : ""),
      detail: t("Last used {time}", { time: when(s.lastSeenAt) }),
      badge: s.current ? h("span") : h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: async () => { await api.del("/me/sessions/" + s.id); render(); } }, t("Sign out")),
    }))),
    window.JORDAN?.isNative ? pushTest() : null));
});

// Checks that push notifications reach this phone.
function pushTest() {
  const status = h("div", { "aria-live": "polite" });
  const button = h("button", { class: "btn plain block", type: "button", style: "margin-top:14px", onClick: async () => {
    button.disabled = true;
    status.replaceChildren();
    try {
      const r = await api.post("/me/devices/test");
      status.replaceChildren(message(r.sent ? "notice" : "error",
        !r.configured ? t("Push is not set up yet. Alerts appear while JORDAN is open.")
          : r.sent ? t("Test sent. It should arrive in a few seconds.")
          : r.error ? t("The test did not go out: {reason}", { reason: r.error })
          : t("This phone is not registered for push yet. Allow notifications for JORDAN in your phone settings.")));
    } catch (error) { status.replaceChildren(message("error", error.message)); }
    button.disabled = false;
  } }, t("Send a test notification"));
  return [button, status];
}

on(/^\/me\/outbox$/, () => {
  const items = outbox();
  const photos = queuedUploads();
  paint(screen({ title: t("Waiting to send"), back: "/me", lead: t("These are saved on this phone and have NOT reached JORDAN yet. They send automatically when you have signal.") },
    h("button", { class: "btn block", type: "button", style: "margin-bottom:14px", onClick: async () => { await flush(); render(); } }, t("Try sending now")),
    items.length ? h("div", { class: "list" }, items.map((i) => row({
      title: i.label,
      detail: i.conflict ? t("Someone changed this first: {reason}", { reason: i.failed }) : i.failed ? t("Not accepted: {reason}", { reason: i.failed }) : t("Saved {time}", { time: when(i.queuedAt) }),
      badge: i.failed ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: () => { dropFailed(i.id); render(); } }, t("Remove")) : h("span"),
    }))) : photos.length ? null : empty(t("Nothing waiting. Everything has been sent.")),
    photos.length ? [h("h2", {}, t("Photos and files")), h("div", { class: "list" }, photos.map((p) => row({
      title: t(p.entity === "hazard" ? "Hazard report photo" : p.entity === "incident" ? "Incident record file" : "Checklist photo") + (p.phase ? " · " + t(p.phase === "after" ? "After" : "Before") : ""),
      detail: p.failed ? t("Not accepted: {reason}", { reason: p.failed }) : p.waitingForStorage ? t("Saved on this phone. Photo storage is not switched on yet.") : t("Saved {time}", { time: when(p.queuedAt) }),
      badge: p.failed ? h("button", { class: "btn ghost small", type: "button", style: "color:var(--plate-ink)", onClick: async () => { await dropUpload(p.id); render(); } }, t("Remove")) : h("span"),
    })))] : null));
});

on(/^\/me\/delete$/, () => {
  const form = h("form", { class: "plate" },
    h("p", { style: "margin-top:0" }, t("This deletes your JORDAN account, profile, emergency contact, check-ins and device sign-ins. Hazard reports you filed stay with your company as safety records, without your name.")),
    field(t("Type your password to confirm"), input("password", { type: "password", required: true, autocomplete: "current-password" })),
    h("button", { class: "btn stop block", type: "submit" }, t("Delete my account")));
  submitter(form, async (data) => {
    await api.post("/me/delete", data);
    session.set(null);
    forgetAll();
    state.me = null;
    toast(t("Your account was deleted."));
    go("/welcome");
  });
  paint(screen({ title: t("Delete account"), back: "/me" }, form));
});

async function signOut() {
  try { await api.post("/auth/logout"); } catch {}
  session.set(null);
  forgetAll();
  state.me = null;
  state.alerts = [];
  go("/welcome");
}

// ---- Help and limits --------------------------------------------------------------

on(/^\/limits$/, () => {
  const item = (title, text) => h("div", { class: "plate" }, h("p", { class: "sign-title" }, t(title)), h("p", { style: "margin-bottom:0" }, t(text)));
  paint(screen({ title: t("What JORDAN can and cannot do"), back: session.token ? "/me" : "/welcome", tabs: Boolean(session.token) },
    item("JORDAN does not detect vehicles", "JORDAN has no radar, camera or sensor connection today. It cannot see a vehicle coming. Vehicle intrusion alerts come from people pressing a button."),
    item("Alerts can be late or missed", "Alerts reach phones that have JORDAN open and, once push notifications are turned on, phones that allow notifications. Phones that are off, out of signal, silenced or in Do Not Disturb may not get them. Keep using radios, horns, spotters and your site's warning procedures."),
    item("No alert does not mean safe", "JORDAN never shows that you are safe. If you have not received an alert, that does not mean there is no danger."),
    item("Location is only shared when you choose", "JORDAN reads your location once when you add it to a check-in, a hazard report or an emergency answer. It does not track you in the background or off duty."),
    item("Offline", "Reports, check-ins and roll-call answers made without signal are saved on your phone and sent later. JORDAN shows them as waiting until the server accepts them. They do not reach anyone until then."),
    item("JORDAN supports, it does not replace", "JORDAN supports traffic control plans, barriers, flaggers, training and emergency procedures. It is not a certified safety system and has not been independently validated."),
    h("p", {}, h("a", { href: "tel:911", class: "btn stop block" }, t("In an emergency, call 911")))));
});

on(/^\/help$/, () => {
  paint(screen({ title: t("Help and support"), back: session.token ? "/me" : "/welcome", tabs: Boolean(session.token) },
    h("div", { class: "plate" },
      h("p", { class: "sign-title" }, t("Workers")),
      h("p", {}, t("1. Create your account. 2. Enter your company's join code. 3. Check in when you arrive. 4. Report hazards with the orange button. 5. When an alert appears, read it and press I got this alert.")),
      h("p", { class: "sign-title" }, t("Foremen")),
      h("p", {}, t("1. Create your company or get promoted by your admin. 2. Add a jobsite with its pin, hours and assembly point. 3. Share the join code. 4. Build crews and assign the jobsite. 5. Watch the roster, review hazards, and send alerts.")),
      h("p", { class: "sign-title" }, t("Contact")),
      h("p", { style: "margin-bottom:0" }, t("Support and bug reports: see the support page."), " ",
        h("a", { href: "/apps/jordan/support.html" }, t("Support page"))))));
});

// ---- Start --------------------------------------------------------------------------

registerWorkday({ on, go, render, paint, screen, state, isSupervisor, jobsiteOptions, showMap, leaflet, scheduleRefresh });
registerCompany({ on, go, render, paint, screen, state, isSupervisor, jobsiteOptions });
launch();
ready.then(render);
setInterval(() => { if (!document.hidden) pollAlerts(); }, 15000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { pollAlerts(); flush(); } });
window.JORDAN_APP = { go, render, state };
