const draftKey = "jordan-worksite-link-v1";
const editParams = new URLSearchParams(window.location.hash.slice(1));
const editId = editParams.get("id");
let editKey = editParams.get("key");
let worksiteId = null;
let revision = null;
let syncArrivalPoint = () => {};

const submitButton = document.querySelector("#save-worksite");
const heading = document.querySelector(".page-heading h1");
const shareResult = document.querySelector("#share-result");
const shareUrl = document.querySelector("#share-url");
const shareMessage = document.querySelector("#share-message");
const editUrl = document.querySelector("#edit-url");
const crewPreviewLink = document.querySelector("#open-crew-view");
const reportsPanel = document.querySelector("#worksite-reports");
const reportsRefresh = document.querySelector("#refresh-hazard-reports");
const reportsMessage = document.querySelector("#hazard-reports-message");
const reportsCount = document.querySelector("#hazard-report-count");
const reportsList = document.querySelector("#hazard-report-list");
const worksiteSegments = document.querySelector("#worksite-segments");
const worksiteDetails = document.querySelector("#worksite-details");
const reportsSegment = document.querySelector("#show-worksite-reports");
const detailsSegment = document.querySelector("#show-worksite-details");
let resizeArrivalMap = () => {};
const worksiteEditor = document.querySelector("#worksite-editor");
const hazardDetail = document.querySelector("#hazard-detail");
const hazardDetailTitle = document.querySelector("#hazard-detail-title");
const hazardDetailWorksite = document.querySelector("#hazard-detail-worksite");
const hazardDetailUrgency = document.querySelector("#hazard-detail-urgency");
const hazardDetailTime = document.querySelector("#hazard-detail-time");
const hazardDetailNote = document.querySelector("#hazard-detail-note");
const hazardDetailStatus = document.querySelector("#hazard-detail-status");
const hazardBack = document.querySelector("#back-to-hazard-reports");
const hazardActions = document.querySelector("#hazard-actions");
const acknowledgeHazard = document.querySelector("#acknowledge-hazard");
const resolveHazard = document.querySelector("#resolve-hazard");
const resolveHazardForm = document.querySelector("#resolve-hazard-form");
const hazardResolutionNote = document.querySelector("#hazard-resolution-note");
const hazardResolution = document.querySelector("#hazard-resolution");
const hazardResolutionTime = document.querySelector("#hazard-resolution-time");
const hazardResolutionText = document.querySelector("#hazard-resolution-text");
const hazardActionMessage = document.querySelector("#hazard-action-message");
let reports = [];
let selectedReport;
let reportUpdateVersion = 0;
let reportListScroll = 0;
const reportDateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const form = document.querySelector("#worksite-form");
const saveMessage = document.querySelector("#save-message");
const directionsLink = document.querySelector("#directions-link");
const appleLink = document.querySelector("#apple-directions");
const wazeLink = document.querySelector("#waze-directions");

const fields = {
  name: document.querySelector("#job-name"),
  date: document.querySelector("#report-date"),
  time: document.querySelector("#report-time"),
  location: document.querySelector("#location-name"),
  latitude: document.querySelector("#latitude"),
  longitude: document.querySelector("#longitude"),
  instructions: document.querySelector("#instructions"),
  contact: document.querySelector("#contact"),
};

const preview = {
  name: document.querySelector("#preview-name"),
  date: document.querySelector("#preview-date"),
  location: document.querySelector("#preview-location"),
  instructions: document.querySelector("#preview-instructions"),
  contact: document.querySelector("#preview-contact"),
};

function formatReportTime(date, time) {
  if (!date || !time) return "Not set";

  const value = new Date(date + "T" + time + ":00Z");
  if (Number.isNaN(value.getTime())) return "Not set";

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(value);
}

function renderWorksite(data) {
  preview.name.textContent = data.name || "No worksite saved yet";
  preview.date.textContent = formatReportTime(data.date, data.time);
  preview.location.textContent = data.location || "Not set";
  preview.instructions.textContent =
    data.instructions || "Not provided";
  preview.contact.textContent = data.contact || "Not provided";

  const latitude = Number(data.latitude);
  const longitude = Number(data.longitude);

  if (
    data.latitude !== "" &&
    data.longitude !== "" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 &&
    longitude >= -180 && longitude <= 180
  ) {
    const destination = encodeURIComponent(
      `${latitude},${longitude}`
    );

    directionsLink.href =
      `https://www.google.com/maps/dir/?api=1&destination=${destination}`;

    appleLink.href =
      `https://maps.apple.com/?daddr=${destination}&dirflg=d`;
    wazeLink.href =
      `https://www.waze.com/ul?ll=${destination}&navigate=yes`;

    directionsLink.hidden = false;
    appleLink.hidden = false;
    wazeLink.hidden = false;
  } else {
    for (const link of [directionsLink, appleLink, wazeLink]) {
      link.hidden = true;
      link.removeAttribute("href");
    }
  }
}

function readForm() {
  return Object.fromEntries(
    Object.entries(fields).map(([key, element]) => [
      key, element.value.trim()
    ])
  );
}

function fillForm(data) {
  for (const [key, element] of Object.entries(fields)) {
    element.value = data[key] ?? "";
  }
}

async function requestWorksite(path, options) {
  const response = await fetch(JORDAN.api(path), options);
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.error || "Could not reach the worksite service. Try again.");
  }
  return result;
}

function setReportUrgency(element, urgency) {
  const isActive = urgency === "active";
  element.classList.toggle("report-urgency-active", isActive);
  element.textContent = isActive ? "Happening now" : "Documented";
}

function setReportTime(element, timestamp) {
  element.dateTime = timestamp;
  element.textContent = reportDateFormat.format(new Date(timestamp));
}

function setReportStatus(element, report) {
  const status = report.resolvedAt ? "Resolved" : report.acknowledgedAt ? "Acknowledged" : "New";
  element.textContent = status;
  element.dataset.status = status.toLowerCase();
}

function renderHazardDetail(report) {
  hazardDetailTitle.textContent = report.category;
  hazardDetailWorksite.textContent = preview.name.textContent;
  setReportStatus(hazardDetailStatus, report);
  setReportUrgency(hazardDetailUrgency, report.urgency);
  setReportTime(hazardDetailTime, report.createdAt);
  hazardDetailNote.textContent = report.note || "No notes provided.";
  hazardActions.hidden = Boolean(report.resolvedAt);
  acknowledgeHazard.hidden = Boolean(report.acknowledgedAt);
  resolveHazard.hidden = false;
  resolveHazardForm.hidden = true;
  hazardResolution.hidden = !report.resolvedAt;
  if (report.resolvedAt) {
    setReportTime(hazardResolutionTime, report.resolvedAt);
    hazardResolutionText.textContent = report.resolutionNote;
  }
}

function openHazardDetail(report) {
  selectedReport = report;
  reportListScroll = window.scrollY;
  resolveHazardForm.reset();
  hazardActionMessage.textContent = "";
  renderHazardDetail(report);
  worksiteEditor.hidden = true;
  hazardDetail.hidden = false;
  hazardDetailTitle.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

hazardBack.addEventListener("click", () => {
  hazardDetail.hidden = true;
  worksiteEditor.hidden = false;
  window.scrollTo(0, reportListScroll);
  const reportButton = reportsList.querySelector('[data-report-id="' + selectedReport.id + '"]');
  (reportButton || reportsRefresh).focus({ preventScroll: true });
});

function renderHazardReports() {
  reportsCount.textContent = String(reports.length);
  reportsList.replaceChildren();
  for (const report of reports) {
    const row = document.createElement("li");
    const button = document.createElement("button");
    const summary = document.createElement("span");
    const category = document.createElement("strong");
    const time = document.createElement("time");
    const urgency = document.createElement("span");
    const status = document.createElement("span");
    const chevron = document.createElement("span");
    button.type = "button";
    button.className = "hazard-report-button";
    button.dataset.reportId = report.id;
    summary.className = "hazard-report-summary";
    category.textContent = report.category;
    urgency.className = "report-urgency";
    setReportUrgency(urgency, report.urgency);
    setReportTime(time, report.createdAt);
    status.className = "report-status";
    setReportStatus(status, report);
    chevron.className = "hazard-report-chevron";
    chevron.setAttribute("aria-hidden", "true");
    button.addEventListener("click", () => openHazardDetail(report));
    summary.append(category, urgency, status, time);
    button.append(summary, chevron);
    row.append(button);
    reportsList.append(row);
  }
  reportsMessage.textContent = reports.length ? "" : "No hazard reports for this worksite yet.";
}

function hazardReportsPath() {
  return "/api/worksites/" + encodeURIComponent(worksiteId) + "/hazard-reports";
}

async function saveHazardAction(action, resolutionNote) {
  if (hazardBack.disabled) return;
  const controls = [hazardBack, acknowledgeHazard, resolveHazard, ...resolveHazardForm.elements];
  controls.forEach((control) => { control.disabled = true; });
  hazardActionMessage.textContent = "Saving…";
  let focus;
  try {
    const { report } = await requestWorksite(hazardReportsPath() + "/" + encodeURIComponent(selectedReport.id), {
      method: "PATCH",
      headers: { Authorization: "Bearer " + editKey, "Content-Type": "application/json" },
      body: JSON.stringify({ action, resolutionNote }),
    });
    reportUpdateVersion += 1;
    selectedReport = report;
    reports = reports.map((item) => item.id === report.id ? report : item);
    renderHazardDetail(report);
    renderHazardReports();
    hazardActionMessage.textContent = report.resolvedAt ? "Resolution saved." : "Report acknowledged.";
    focus = report.resolvedAt ? document.querySelector("#hazard-resolution-title") : resolveHazard;
  } catch (error) {
    hazardActionMessage.textContent = error instanceof TypeError
      ? "Could not reach the worksite service. Try again."
      : error.message;
  } finally {
    controls.forEach((control) => { control.disabled = false; });
    focus?.focus();
  }
}

acknowledgeHazard.addEventListener("click", () => saveHazardAction("acknowledge"));
resolveHazard.addEventListener("click", () => {
  acknowledgeHazard.hidden = true;
  resolveHazard.hidden = true;
  resolveHazardForm.hidden = false;
  hazardResolutionNote.focus();
});
document.querySelector("#cancel-hazard-resolution").addEventListener("click", () => {
  acknowledgeHazard.hidden = Boolean(selectedReport.acknowledgedAt);
  resolveHazardForm.hidden = true;
  resolveHazard.hidden = false;
  resolveHazard.focus();
});
resolveHazardForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const note = hazardResolutionNote.value.trim();
  if (!note) {
    hazardActionMessage.textContent = "Enter what was done before resolving the report.";
    hazardResolutionNote.focus();
    return;
  }
  saveHazardAction("resolve", note);
});

async function loadHazardReports() {
  if (!worksiteId || reportsRefresh.disabled) return;

  reportsRefresh.disabled = true;
  reportsMessage.textContent = "Loading hazard reports…";
  const version = reportUpdateVersion;
  try {
    const result = await requestWorksite(hazardReportsPath(), {
      headers: { Authorization: "Bearer " + editKey },
    });
    if (version !== reportUpdateVersion) return;
    reports = result.reports;
    renderHazardReports();
  } catch {
    reportsMessage.textContent = "Could not load hazard reports. Select Refresh reports to try again.";
  } finally {
    reportsRefresh.disabled = false;
  }
}

reportsRefresh.addEventListener("click", loadHazardReports);
reportsPanel.addEventListener("toggle", () => {
  if (reportsPanel.open) loadHazardReports();
});

function showWorksiteSection(showReports) {
  reportsSegment.setAttribute("aria-pressed", String(showReports));
  detailsSegment.setAttribute("aria-pressed", String(!showReports));
  reportsPanel.hidden = !showReports;
  worksiteDetails.hidden = showReports;
  if (showReports) {
    reportsPanel.open = true;
    loadHazardReports();
  } else {
    requestAnimationFrame(resizeArrivalMap);
  }
}

reportsSegment.addEventListener("click", () => showWorksiteSection(true));
detailsSegment.addEventListener("click", () => showWorksiteSection(false));

function showLinks(worksiteName) {
  const crewLink = JORDAN.publicUrl("/worksite/crew.html");
  crewLink.searchParams.set("id", worksiteId);
  const editorLink = JORDAN.publicUrl("/worksite/");
  editorLink.hash = new URLSearchParams({ id: worksiteId, key: editKey });

  shareUrl.value = crewLink.href;
  crewPreviewLink.href = crewLink.href;
  editUrl.value = editorLink.href;
  shareResult.hidden = false;
  heading.textContent = "Update worksite";
  document.querySelector("#worksite-heading-context").textContent = worksiteName;
  submitButton.textContent = "Save changes";
  if (window.parent !== window) {
    if (worksiteSegments.hidden) {
      worksiteSegments.hidden = false;
      showWorksiteSection(Boolean(editId));
      loadHazardReports();
    }
  } else if (reportsPanel.hidden) {
    reportsPanel.hidden = false;
    loadHazardReports();
  }
  if (window.parent !== window) {
    window.parent.postMessage({
      type: "jordan-worksite-saved",
      editUrl: editorLink.href,
      name: worksiteName,
    }, window.location.origin);
  }
}

function apiPath(id) {
  return "/api/worksites" + (id ? "/" + encodeURIComponent(id) + "/edit" : "");
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (submitButton.disabled || !form.reportValidity()) return;

  submitButton.disabled = true;
  saveMessage.textContent = "Saving worksite…";
  const isUpdate = Boolean(worksiteId);
  const headers = { "Content-Type": "application/json" };
  if (isUpdate) headers.Authorization = "Bearer " + editKey;

  try {
    const saved = await requestWorksite(apiPath(worksiteId), {
      method: isUpdate ? "PUT" : "POST",
      headers,
      body: JSON.stringify({ details: readForm(), revision }),
    });
    worksiteId = saved.id;
    editKey = saved.editKey ?? editKey;
    revision = saved.revision;
    renderWorksite(saved.details);
    showLinks(saved.details.name);

    if (!isUpdate) {
      const current = new URL(window.location.href);
      current.hash = new URL(editUrl.value).hash;
      history.replaceState(null, "", current);
    }
    saveMessage.textContent = isUpdate
      ? "Changes saved. The crew can use the same link."
      : "Worksite saved. Your crew link is ready to share.";
  } catch (error) {
    saveMessage.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

async function initializeWorksite() {
  if (editId || editKey) {
    submitButton.disabled = true;
    saveMessage.textContent = "Loading worksite…";
    try {
      const saved = await requestWorksite(apiPath(editId), {
        headers: { Authorization: "Bearer " + editKey },
      });
      worksiteId = saved.id;
      revision = saved.revision;
      fillForm(saved.details);
      renderWorksite(saved.details);
      syncArrivalPoint();
      showLinks(saved.details.name);
      saveMessage.textContent = "";
      submitButton.disabled = false;
    } catch (error) {
      saveMessage.textContent = error.message;
    }
    return;
  }

  try {
    const draft = localStorage.getItem(draftKey);
    if (draft) {
      const details = JSON.parse(draft);
      fillForm(details);
      renderWorksite(details);
      syncArrivalPoint();
      saveMessage.textContent = "Previous draft loaded. Save to make a crew link.";
    }
  } catch {
    saveMessage.textContent = "Previous draft could not be loaded.";
  }
}

/* =========================================
   Interactive arrival-point location picker
   ========================================= */

const mapStatus = document.querySelector("#map-status");

if (typeof L !== "undefined") {
  const arrivalMap = L.map("arrival-map", {
    scrollWheelZoom: false
  });

  L.tileLayer(
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      maxZoom: 19,
      referrerPolicy: "strict-origin-when-cross-origin",
      attribution: "&copy; OpenStreetMap contributors"
    }
  ).addTo(arrivalMap);

  let arrivalMarker = null;

  function updateArrivalMarker(lat, lng, zoomToPoint = false) {
    const latitude = Number(lat);
    const longitude = Number(lng);

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 ||
      longitude < -180 || longitude > 180
    ) {
      return;
    }

    const point = [latitude, longitude];

    if (arrivalMarker) {
      arrivalMarker.setLatLng(point);
    } else {
      arrivalMarker = L.marker(point).addTo(arrivalMap);
    }

    mapStatus.textContent =
      "Selected: " +
      latitude.toFixed(6) + ", " +
      longitude.toFixed(6);

    if (zoomToPoint) {
      arrivalMap.setView(point, 16);
    }
  }

  function updateFromMap(event) {
    const lat = event.latlng.lat;
    const lng = event.latlng.lng;

    fields.latitude.value = lat.toFixed(6);
    fields.longitude.value = lng.toFixed(6);

    updateArrivalMarker(lat, lng);
    if (!submitButton.disabled) {
      saveMessage.textContent = "Arrival point changed. Save to keep your updates.";
    }
  }

  arrivalMap.on("click", updateFromMap);

  arrivalMap.setView([39.5, -98.35], 4);

  function updateFromCoordinates() {
    const lat = fields.latitude.value;
    const lng = fields.longitude.value;

    if (lat !== "" && lng !== "") {
      updateArrivalMarker(lat, lng, true);
    }
  }

  syncArrivalPoint = updateFromCoordinates;
  resizeArrivalMap = () => arrivalMap.invalidateSize();

  fields.latitude.addEventListener(
    "change", updateFromCoordinates
  );

  fields.longitude.addEventListener(
    "change", updateFromCoordinates
  );

  document.querySelector(
    ".advanced-location"
  ).addEventListener("toggle", () => {
    arrivalMap.invalidateSize();
  });

  setTimeout(() => arrivalMap.invalidateSize(), 100);
} else {
  mapStatus.textContent =
    "Map unavailable. Use Advanced coordinates instead.";
  document.querySelector(
    ".advanced-location"
  ).open = true;
}

for (const [button, field, message] of [
  ["#copy-link", shareUrl, "Crew link copied."],
  ["#copy-edit-link", editUrl, "Private edit link copied."],
]) {
  document.querySelector(button).addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      shareMessage.textContent = message;
    } catch {
      field.focus();
      field.select();
      shareMessage.textContent = "Select and copy the link manually.";
    }
  });
}

initializeWorksite();
