const params = new URLSearchParams(
  window.location.hash.slice(1)
);

const $ = (selector) => document.querySelector(selector);

function formatDate(date, time) {
  if (!date || !time) return "Not provided";

  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const value = new Date(year, month - 1, day, hour, minute);

  if (Number.isNaN(value.getTime())) return "Not provided";

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeStyle: "short"
  }).format(value);
}

function loadWorksite() {
  const name = params.get("name");

  if (!name) {
    $("#crew-name").textContent = "Worksite unavailable";
    return;
  }

  $("#crew-name").textContent = name;

  $("#crew-date").textContent = formatDate(
    params.get("date"),
    params.get("time")
  );

  $("#crew-location").textContent =
    params.get("location") || "Not provided";

  $("#crew-instructions").textContent =
    params.get("instructions") || "Contact your crew lead.";

  $("#crew-contact").textContent =
    params.get("contact") || "Not provided";

  const lat = params.get("latitude");
  const lng = params.get("longitude");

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
}

loadWorksite();
