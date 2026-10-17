const STORAGE_KEY = "jordan-worksite-link-v1";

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

  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const local = new Date(year, month - 1, day, hour, minute);

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(local);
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

form.addEventListener("submit", (event) => {
  event.preventDefault();

  if (!form.reportValidity()) return;

  const data = readForm();

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    renderWorksite(data);
    saveMessage.textContent = "Worksite saved on this device.";
  } catch {
    saveMessage.textContent =
      "Unable to save. Check browser storage settings.";
  }
});

try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    const data = JSON.parse(saved);
    fillForm(data);
    renderWorksite(data);
  }
} catch {
  saveMessage.textContent =
    "Previous worksite could not be loaded.";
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
    saveMessage.textContent =
      "Arrival point changed. Save to keep your updates.";
  }

  arrivalMap.on("click", updateFromMap);

  const savedLat = fields.latitude.value;
  const savedLng = fields.longitude.value;

  if (savedLat !== "" && savedLng !== "") {
    updateArrivalMarker(savedLat, savedLng, true);
  } else {
    arrivalMap.setView([39.5, -98.35], 4);
  }

  function updateFromCoordinates() {
    const lat = fields.latitude.value;
    const lng = fields.longitude.value;

    if (lat !== "" && lng !== "") {
      updateArrivalMarker(lat, lng, true);
    }
  }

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

/* =====================================
   Generate read-only crew arrival links
   ===================================== */

const shareButton = document.querySelector("#share-worksite");
const shareResult = document.querySelector("#share-result");
const shareUrl = document.querySelector("#share-url");
const shareMessage = document.querySelector("#share-message");
const copyButton = document.querySelector("#copy-link");
const crewPreviewLink = document.querySelector("#open-crew-view");

shareButton.addEventListener("click", () => {
  const saved = localStorage.getItem(STORAGE_KEY);

  if (!saved) {
    shareMessage.textContent =
      "Please save a worksite before generating a link.";
    return;
  }

  let data;

  try {
    data = JSON.parse(saved);
  } catch {
    shareMessage.textContent =
      "Saved worksite could not be read.";
    return;
  }

  const link = new URL("crew.html", window.location.href);
  link.search = "";
  link.hash = new URLSearchParams(data).toString();

  shareUrl.value = link.href;
  crewPreviewLink.href = link.href;
  shareResult.hidden = false;

  shareMessage.textContent =
    "Link generated. It contains a snapshot of the saved details.";
});

copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shareUrl.value);
    shareMessage.textContent = "Link copied!";
  } catch {
    shareUrl.focus();
    shareUrl.select();
    shareMessage.textContent =
      "Select and copy the link manually.";
  }
});

form.addEventListener("input", () => {
  shareResult.hidden = true;
  shareMessage.textContent = "";
});

arrivalMapFixNotice();

function arrivalMapFixNotice() {
  shareMessage.textContent = "";
}
