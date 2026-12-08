const params = new URLSearchParams(
  window.location.hash.slice(1)
);

const $ = (selector) => document.querySelector(selector);
const worksiteId = new URLSearchParams(window.location.search).get("id");
const hazardForm = $("#hazard-form");
const hazardSubmit = hazardForm.querySelector('button[type="submit"]');
const hazardMessage = $("#hazard-message");
let reportId;

function formatDate(date, time) {
  if (!date || !time) return "Not provided";

  const value = new Date(date + "T" + time + ":00Z");

  if (Number.isNaN(value.getTime())) return "Not provided";

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(value);
}

async function loadWorksite() {
  let details;
  if (worksiteId !== null) {
    try {
      const response = await fetch(JORDAN.api("/api/worksites/" + encodeURIComponent(worksiteId)));
      if (!response.ok) throw new Error();
      ({ details } = await response.json());
      const loadedAt = new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(new Date());
      $("#crew-status").textContent =
        "Live link. Loaded at " + loadedAt + ". Reload to check for changes.";
      $("#crew-status").dataset.state = "live";
    } catch {
      $("#crew-name").textContent = "Worksite unavailable";
      $("#crew-status").textContent = "Check the link or ask your crew lead for arrival details.";
      $("#crew-status").dataset.state = "error";
      return;
    }
  } else {
    details = Object.fromEntries(params);
    if (details.name) {
      $("#crew-status").textContent =
        "This link contains a snapshot. Ask your crew lead to confirm current arrival details.";
      $("#crew-status").dataset.state = "snapshot";
    }
  }
  const { name } = details;

  if (!name) {
    $("#crew-name").textContent = "Worksite unavailable";
    return;
  }

  $("#crew-name").textContent = name;

  $("#crew-date").textContent = formatDate(
    details.date,
    details.time
  );

  $("#crew-location").textContent =
    details.location || "Not provided";

  $("#crew-instructions").textContent =
    details.instructions || "Contact your crew lead.";

  $("#crew-contact").textContent =
    details.contact || "Not provided";

  const lat = details.latitude;
  const lng = details.longitude;

  if (lat !== null && lng !== null && lat !== "" && lng !== "") {
    const latitude = Number(lat);
    const longitude = Number(lng);

    if (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      latitude >= -90 && latitude <= 90 &&
      longitude >= -180 && longitude <= 180
    ) {
      const destination = encodeURIComponent(
        `${latitude},${longitude}`
      );

      $("#crew-directions").href =
        `https://www.google.com/maps/dir/?api=1&destination=${destination}`;

      $("#crew-apple").href =
        `https://maps.apple.com/?daddr=${destination}&dirflg=d`;
      $("#crew-waze").href =
        `https://www.waze.com/ul?ll=${destination}&navigate=yes`;

      $("#crew-directions").hidden = false;
      $("#crew-apple").hidden = false;
      $("#crew-waze").hidden = false;
    }
  }

  $("#crew-content").hidden = false;
  $("#crew-hazard-panel").hidden = !worksiteId;
}

hazardForm.addEventListener("input", () => {
  reportId = undefined;
  hazardMessage.textContent = "";
});

hazardForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!worksiteId || hazardSubmit.disabled) return;

  reportId ??= crypto.randomUUID();
  const report = {
    id: reportId,
    category: $("#hazard-category").value,
    urgency: $("#hazard-urgency").value,
    note: $("#hazard-note").value,
  };

  const controls = [...hazardForm.elements];
  controls.forEach((control) => { control.disabled = true; });
  hazardMessage.textContent = "Submitting report…";
  try {
    const response = await fetch(JORDAN.api("/api/worksites/" + encodeURIComponent(worksiteId) + "/hazard-reports"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.id !== report.id) {
      throw new Error(result?.error || "Could not submit the report. Try again.");
    }

    hazardForm.reset();
    reportId = undefined;
    hazardMessage.textContent = "Report submitted for this worksite.";
  } catch (error) {
    hazardMessage.textContent = error instanceof TypeError
      ? "Could not reach the worksite service. Try again."
      : error.message;
  } finally {
    controls.forEach((control) => { control.disabled = false; });
  }
});

loadWorksite();
