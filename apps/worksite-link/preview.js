const roles = {
  crew: {
    label: "Crew",
    title: "Crew overview",
    description: "Get to your worksite, report hazards, and see crew activity.",
    tools: [
      ["Arrival brief", "Report time, staging pin, and directions", "arrival", "arrival"],
      ["Work zone & alerts", "See the current work zone and latest alert", "foreman", "/prototype/index.html"],
      ["Report a hazard", "Open the worker reporting flow", "alert", "/prototype/index.html#report"],
      ["Safety reports", "Review reports, alerts, and outcomes", "reports", "/prototype/reports.html"],
      ["My crew", "Crew roster and alert status", "crew", "/prototype/crew.html"],
    ],
  },
  foreman: {
    label: "Foreman",
    title: "Foreman overview",
    description: "Set up the worksite and track your crew’s safety reports.",
    tools: [
      ["Worksite Link", "Saved worksites, arrival details, and hazard reports", "arrival", "worksites"],
      ["Foreman dashboard", "Review active incidents and record a response", "foreman", "/prototype/foreman.html"],
      ["Safety reports demo", "Try report filters and incident details", "reports", "/prototype/foreman-reports.html"],
      ["Crew status", "View the roster, alerts, and acknowledgements", "crew", "/prototype/foreman-crew.html"],
    ],
  },
};
const demoPassword = "JordanDemo26";
const roleStorageKey = "jordan-preview-role";
const legacyEditorStorageKey = "jordan-preview-editor";
const worksitesStorageKey = "jordan-preview-worksites";
const worksiteIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const editKeyPattern = /^[a-f0-9]{64}$/;
const screens = [...document.querySelectorAll(".phone-content > section")];
const get = (id) => document.getElementById(id);
const frame = get("feature-frame");
const phone = document.querySelector(".phone");
const dock = get("app-dock");
const password = get("demo-password");
const passwordToggle = get("toggle-password");
let role = sessionStorage.getItem(roleStorageKey);
let selectedRole;
let featureReturnScreen = "overview";
let featureTab = "home";
let worksitesTab = "site";
let pendingEditor;
let savedWorksites = readSavedWorksites();

function show(screenId, focus = true) {
  phone.dataset.screen = screenId;
  for (const screen of screens) {
    screen.hidden = screen.id !== screenId;
  }
  const active = get(screenId);
  const tab = { feature: featureTab, arrival: "site", worksites: worksitesTab }[screenId] || "home";
  dock.hidden = !Object.hasOwn(roles, role) || ["welcome", "login"].includes(screenId);
  for (const button of dock.querySelectorAll("button")) {
    if (button.dataset.tab === tab) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  active.scrollTop = 0;
  if (focus) active.querySelector("h1")?.focus({ preventScroll: true });
}

function accountEmail(roleId) {
  return roleId + "@jordan.demo";
}

function selectRole(id) {
  selectedRole = id;
  const account = accountEmail(id);
  get("login-title").textContent = roles[id].label + " sign-in";
  get("login-role-icon").className = "icon icon-" + id;
  get("demo-account").textContent = account;
  get("demo-code").textContent = demoPassword;
  get("login-form").reset();
  setPasswordVisibility(false);
  get("login-error").hidden = true;
  show("login");
}

function setPasswordVisibility(visible) {
  password.type = visible ? "text" : "password";
  passwordToggle.textContent = visible ? "Hide password" : "Show password";
  passwordToggle.setAttribute("aria-pressed", String(visible));
}

function configureEmbeddedPage() {
  const location = frame.contentWindow.location;
  if (location.origin !== window.location.origin) return;
  const doc = frame.contentDocument;

  if (location.pathname.startsWith("/worksite/")) {
    doc.body.classList.add("app-embedded");

    const crewPreview = doc.getElementById("open-crew-view");
    crewPreview?.addEventListener("click", (event) => {
      event.preventDefault();
      const url = new URL(crewPreview.href);
      openFeature("Crew arrival preview", url.pathname + url.search, "worksites");
    });
  }

  if (location.pathname.startsWith("/prototype/")) {
    doc.documentElement.classList.add("jordan-preview");
    const theme = doc.createElement("link");
    theme.rel = "stylesheet";
    theme.href = "/apps/worksite-link/preview-legacy.css";
    doc.head.append(theme);

    for (const anchor of doc.querySelectorAll("a")) {
      if (/worker view/i.test(anchor.textContent)) {
        anchor.closest("nav")?.style.setProperty("grid-template-columns", "repeat(3, 1fr)");
        anchor.remove();
      }
    }

    if (location.hash === "#report") doc.getElementById("reportHazardButton")?.click();
  }
}

function openFeature(title, path, returnScreen = "overview") {
  featureReturnScreen = returnScreen;
  if (returnScreen === "worksites") featureTab = worksitesTab;
  else if (path.startsWith("/worksite/") || /\/crew(?:\.html)?[?#]/.test(path)) featureTab = "site";
  else if (/reports\.html|#report/.test(path)) featureTab = "reports";
  else if (/crew\.html/.test(path)) featureTab = "crew";
  else featureTab = "home";
  get("feature-title").textContent = title;
  get("feature-back").textContent = returnScreen === "worksites"
    ? (worksitesTab === "reports" ? "Reports" : "Worksites")
    : "Overview";
  frame.title = title;
  frame.src = path;
  show("feature");
}

function closeFeature() {
  frame.removeAttribute("src");
  if (featureReturnScreen === "worksites") {
    if (parseEditorLink(window.location.href)) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    renderWorksites(worksitesTab);
    return;
  }
  show(featureReturnScreen);
}

function parseEditorLink(value) {
  if (!value || typeof value !== "string") return null;

  let url;
  try {
    url = new URL(value, window.location.origin);
  } catch {
    return null;
  }
  if (!JORDAN.trustedOrigins.includes(url.origin) ||
      !["/", "/index.html", "/worksite", "/worksite/"].includes(url.pathname)) return null;

  const params = new URLSearchParams(url.hash.slice(1));
  const id = params.get("id");
  const key = params.get("key");
  return id && key && worksiteIdPattern.test(id) && editKeyPattern.test(key) ? { id, key } : null;
}

function editorPath(editor) {
  const query = JORDAN.page("editor");
  return editor ? query + "#" + new URLSearchParams(editor) : query;
}

function readSavedWorksites() {
  try {
    const saved = JSON.parse(localStorage.getItem(worksitesStorageKey) || "[]");
    return Array.isArray(saved)
      ? saved.filter((item) => typeof item?.name === "string" && parseEditorLink(item.editUrl))
      : [];
  } catch {
    return [];
  }
}

function saveWorksiteLink(editUrl, name) {
  const editor = parseEditorLink(editUrl);
  if (!editor) return;
  savedWorksites = [
    { editUrl, name },
    ...savedWorksites.filter((item) => parseEditorLink(item.editUrl).id !== editor.id),
  ];
  try {
    localStorage.setItem(worksitesStorageKey, JSON.stringify(savedWorksites));
  } catch {
    // The list can still be used for the remainder of this preview session.
  }
}

function openWorksite(editor) {
  openFeature(editor ? "Worksite Link" : "New worksite", editorPath(editor), "worksites");
}

function createToolCard(label, detail, icon) {
  const button = document.createElement("button");
  button.className = "tool-card";
  button.type = "button";
  const symbol = document.createElement("span");
  symbol.className = "icon icon-" + icon;
  symbol.setAttribute("aria-hidden", "true");
  const copy = document.createElement("span");
  const title = document.createElement("strong");
  const description = document.createElement("small");
  title.textContent = label;
  description.textContent = detail;
  copy.append(title, description);
  const chevron = document.createElement("span");
  chevron.className = "chevron";
  chevron.setAttribute("aria-hidden", "true");
  button.append(symbol, copy, chevron);
  return button;
}

function renderWorksites(tab = "site") {
  worksitesTab = tab;
  const review = tab === "reports";
  get("worksites-title").textContent = review ? "Hazard reports" : "Worksites";
  get("worksites-description").textContent = review
    ? "Choose a worksite to review crew reports."
    : "Open a saved worksite to see arrival details and hazard reports.";
  get("new-worksite").hidden = review;
  const legacyLink = sessionStorage.getItem(legacyEditorStorageKey);
  const legacyEditor = parseEditorLink(legacyLink);
  if (legacyEditor && !savedWorksites.some((item) => parseEditorLink(item.editUrl).id === legacyEditor.id)) {
    saveWorksiteLink(legacyLink, "Saved worksite");
  }

  const list = get("saved-worksites");
  list.replaceChildren();
  get("saved-worksites-empty").hidden = savedWorksites.length > 0;
  for (const { editUrl, name } of savedWorksites) {
    const item = createToolCard(name, review ? "Review hazard reports" : "Arrival details and hazard reports", review ? "reports" : "arrival");
    item.addEventListener("click", () => openWorksite(parseEditorLink(editUrl)));
    list.append(item);
  }

  get("worksite-link-error").hidden = true;
  show("worksites");
}

function openTool(label, path) {
  if (path === "arrival" || path === "worksites") {
    frame.removeAttribute("src");
    if (path === "worksites") renderWorksites();
    else {
      get("arrival-error").hidden = true;
      show("arrival");
    }
    return;
  }
  openFeature(label, path);
}

function renderDock(config) {
  dock.replaceChildren();
  const site = config.tools[0];
  const reports = config.tools.find((tool) => /reports\.html$/.test(tool[3]));
  const crew = config.tools.find((tool) => /crew\.html$/.test(tool[3]));
  const tabs = [
    ["home", "Home", "home", () => {
      frame.removeAttribute("src");
      show("overview");
    }],
    ["site", role === "foreman" ? "Worksites" : "Arrival", site[2], () => openTool(site[0], site[3])],
    ["reports", "Reports", reports[2], () => {
      if (role === "foreman") {
        frame.removeAttribute("src");
        renderWorksites("reports");
      } else openTool(reports[0], reports[3]);
    }],
    ["crew", "Crew", crew[2], () => openTool(crew[0], crew[3])],
  ];
  for (const [tab, label, icon, go] of tabs) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.tab = tab;
    button.setAttribute("aria-label", label + " tab");
    const symbol = document.createElement("span");
    symbol.className = "icon icon-" + icon;
    symbol.setAttribute("aria-hidden", "true");
    button.append(symbol, label);
    button.addEventListener("click", go);
    dock.append(button);
  }
}

function renderOverview(focus = true) {
  const config = roles[role];
  const overview = get("overview");
  overview.dataset.role = role;
  get("overview-role").textContent = config.label;
  get("overview-title").textContent = config.title;
  get("overview-description").textContent = config.description;
  const tools = get("tools");
  const featured = get("primary-tool");
  tools.replaceChildren();
  featured.replaceChildren();

  for (const [index, [label, detail, icon, path]] of config.tools.entries()) {
    const button = createToolCard(label, detail, icon);
    button.addEventListener("click", () => openTool(label, path));
    (index === 0 ? featured : tools).append(button);
  }

  renderDock(config);
  show("overview", focus);
}

for (const button of document.querySelectorAll("[data-role]")) {
  button.addEventListener("click", () => selectRole(button.dataset.role));
}

get("login-back").addEventListener("click", () => show("welcome"));
passwordToggle.addEventListener("click", () => setPasswordVisibility(password.type === "password"));
get("fill-demo").addEventListener("click", () => {
  get("demo-email").value = accountEmail(selectedRole);
  get("demo-password").value = demoPassword;
  get("login-error").hidden = true;
});
get("login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const matches = get("demo-email").value.trim().toLowerCase() === accountEmail(selectedRole)
    && get("demo-password").value === demoPassword;
  if (!matches) {
    get("login-error").textContent = "Use the demo email and password shown below.";
    get("login-error").hidden = false;
    return;
  }
  role = selectedRole;
  sessionStorage.setItem(roleStorageKey, role);
  get("login-form").reset();
  if (role === "foreman" && pendingEditor) {
    renderOverview(false);
    openWorksite(pendingEditor);
    pendingEditor = undefined;
  } else if (role === "foreman" && window.location.pathname === "/worksite/") {
    renderOverview(false);
    renderWorksites();
  } else {
    renderOverview();
  }
});
get("sign-out").addEventListener("click", () => {
  sessionStorage.removeItem(roleStorageKey);
  role = undefined;
  get("arrival-form").reset();
  show("welcome");
});
get("arrival-back").addEventListener("click", () => show("overview"));
get("arrival-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const url = new URL(get("arrival-url").value);
  const isCrewPath = ["/crew", "/crew.html", "/worksite/crew.html", "/apps/worksite-link/crew.html"].includes(url.pathname);
  const snapshot = new URLSearchParams(url.hash.slice(1));
  if (!JORDAN.trustedOrigins.includes(url.origin) ||
      !isCrewPath || !(url.searchParams.has("id") || snapshot.has("name"))) {
    get("arrival-error").textContent = "Paste a crew arrival link from this preview.";
    get("arrival-error").hidden = false;
    return;
  }
  openFeature("Arrival brief", url.pathname + url.search + url.hash);
});
get("example-arrival").addEventListener("click", () => {
  const nextShift = new Date();
  nextShift.setDate(nextShift.getDate() + 1);
  const details = new URLSearchParams({
    name: "US-30 pavement repairs",
    date: nextShift.toLocaleDateString("en-CA"),
    time: "07:00",
    location: "North staging gate",
    instructions: "Park in the marked crew area and check in with the foreman.",
    contact: "Crew lead on radio channel 2",
    latitude: "40.7867",
    longitude: "-82.5554",
  });
  openFeature("Arrival brief", "/worksite/crew.html#" + details);
});
get("feature-back").addEventListener("click", closeFeature);
get("new-worksite").addEventListener("click", () => openWorksite());
get("worksites-back").addEventListener("click", () => show("overview"));
get("worksite-link-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const editor = parseEditorLink(get("worksite-edit-url").value.trim());
  if (editor) {
    get("worksite-link-form").reset();
    openWorksite(editor);
    return;
  }

  get("worksite-link-error").textContent = "Paste the private edit link for a worksite from this preview.";
  get("worksite-link-error").hidden = false;
});

window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin || event.source !== frame.contentWindow ||
      role !== "foreman" || event.data?.type !== "jordan-worksite-saved" ||
      typeof event.data.name !== "string") return;
  saveWorksiteLink(event.data.editUrl, event.data.name);
});

window.addEventListener("storage", (event) => {
  if (event.key !== worksitesStorageKey) return;
  savedWorksites = readSavedWorksites();
  if (!get("worksites").hidden) renderWorksites(worksitesTab);
});

frame.addEventListener("load", configureEmbeddedPage);

get("device-time").textContent = new Intl.DateTimeFormat(undefined, {
  hour: "numeric", minute: "2-digit", hour12: false,
}).format(new Date());

function openRequestedWorksite() {
  const editor = parseEditorLink(window.location.href);
  if (!editor) return false;

  if (role === "foreman") {
    renderOverview(false);
    openWorksite(editor);
  } else {
    pendingEditor = editor;
    selectRole("foreman");
  }
  return true;
}

window.addEventListener("hashchange", openRequestedWorksite);
if (!openRequestedWorksite() && Object.hasOwn(roles, role)) {
  renderOverview(false);
  if (role === "foreman" && window.location.pathname === "/worksite/") renderWorksites();
}

// Launch: plays once per session on the sign-in screen. Tap or Skip ends it.
(function playLaunch() {
  const launch = get("launch");
  const welcome = get("welcome");
  let seen = false;
  try { seen = sessionStorage.getItem("jordan-launch-seen") === "1"; } catch {}
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!launch || seen || reduced || phone.dataset.screen !== "welcome") return;
  try { sessionStorage.setItem("jordan-launch-seen", "1"); } catch {}

  let done = false;
  const finish = (skipped) => {
    if (done) return;
    done = true;
    launch.classList.add("is-leaving");
    welcome.classList.add("is-arriving");
    setTimeout(() => {
      launch.hidden = true;
      welcome.querySelector("h1")?.focus({ preventScroll: true });
    }, skipped ? 300 : 0);
    setTimeout(() => welcome.classList.remove("is-arriving"), 2200);
  };
  launch.hidden = false;
  launch.addEventListener("click", () => finish(true));
  launch.addEventListener("animationend", (event) => {
    if (event.target === launch && event.animationName === "launch-exit") finish(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || event.key === "Enter" || event.key === " ") finish(true);
  }, { once: true });
  get("launch-skip").focus({ preventScroll: true });
})();
