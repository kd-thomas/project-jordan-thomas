import { handlePlatform, runAutomations } from "./platform.mjs";
import { createPushSender } from "./push.mjs";

// Push turns on by itself once the Apple or Firebase secrets are set (see push.mjs).
function withPush(env) {
  if (env.PUSH === undefined) env.PUSH = createPushSender(env);
  return env;
}

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const fieldLimits = {
  name: 100,
  location: 180,
  instructions: 2000,
  contact: 120,
};
const fields = [
  ...Object.keys(fieldLimits), "date", "time", "latitude", "longitude",
];
const hazardCategories = new Set([
  "Vehicle Intrusion", "Dangerous Driver", "Near Miss", "Crash",
  "Worker Injury", "Unsafe Condition", "Other",
]);
const reportColumns = "id, category, urgency, note, created_at AS createdAt, " +
  "acknowledged_at AS acknowledgedAt, resolved_at AS resolvedAt, resolution_note AS resolutionNote";

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function error(message, status) {
  return json({ error: message }, status);
}

function hex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function hashKey(key) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return hex(new Uint8Array(digest));
}

async function getEditorHash(request) {
  const key = request.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  return key ? hashKey(key) : null;
}

async function canEditWorksite(request, db, worksiteId) {
  const keyHash = await getEditorHash(request);
  return keyHash && await db.prepare(
    "SELECT 1 FROM worksites WHERE id = ? AND edit_key_hash = ?"
  ).bind(worksiteId, keyHash).first();
}

function validateDetails(input) {
  if (!input || typeof input !== "object") return null;

  const details = {};
  for (const field of fields) {
    if (typeof input[field] !== "string") return null;
    details[field] = input[field].trim();
    if (details[field].length > (fieldLimits[field] ?? 32)) return null;
  }

  if (!details.name || !details.location) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(details.date)) return null;
  const date = new Date(details.date);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== details.date) {
    return null;
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(details.time)) return null;

  for (const [field, limit] of [["latitude", 90], ["longitude", 180]]) {
    const value = details[field];
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ||
        !Number.isFinite(Number(value)) || Math.abs(Number(value)) > limit) {
      return null;
    }
  }
  return details;
}

async function handleHazardReports(request, db, worksiteId) {
  if (!idPattern.test(worksiteId)) return error("Worksite unavailable.", 404);

  if (request.method === "GET") {
    if (!await canEditWorksite(request, db, worksiteId)) return error("Edit link is invalid.", 403);

    const { results } = await db.prepare(
      "SELECT " + reportColumns + " FROM worksite_hazard_reports " +
      "WHERE worksite_id = ? ORDER BY created_at DESC, id DESC"
    ).bind(worksiteId).all();
    return json({ reports: results });
  }

  if (request.method !== "POST") return error("Method unavailable.", 405);
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return error("Send the hazard report as JSON.", 415);
  }

  const input = await request.json().catch(() => null);
  const { id, category, urgency, note } = input ?? {};
  if (typeof id !== "string" || !idPattern.test(id) || !hazardCategories.has(category) ||
      !["active", "document"].includes(urgency) ||
      typeof note !== "string" || note.length > 1000) {
    return error("Check the category, urgency, and report details.", 400);
  }

  const text = note.trim();
  const saved = await db.prepare(
    "INSERT INTO worksite_hazard_reports (worksite_id, id, category, urgency, note, created_at) " +
    "SELECT id, ?, ?, ?, ?, ? FROM worksites WHERE id = ? " +
    "ON CONFLICT(worksite_id, id) DO NOTHING RETURNING id"
  ).bind(id, category, urgency, text, new Date().toISOString(), worksiteId).first();
  if (saved) return json({ id }, 201);

  const existing = await db.prepare(
    "SELECT category, urgency, note FROM worksite_hazard_reports WHERE worksite_id = ? AND id = ?"
  ).bind(worksiteId, id).first();
  if (!existing) return error("Worksite unavailable.", 404);
  if (existing.category !== category || existing.urgency !== urgency || existing.note !== text) {
    return error("This report was already submitted with different details.", 409);
  }
  return json({ id });
}

async function updateHazardReport(request, db, worksiteId, reportId) {
  if (!idPattern.test(worksiteId) || !idPattern.test(reportId)) return error("Report unavailable.", 404);
  if (request.method !== "PATCH") return error("Method unavailable.", 405);
  if (!await canEditWorksite(request, db, worksiteId)) return error("Edit link is invalid.", 403);
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return error("Send the report action as JSON.", 415);
  }

  const input = await request.json().catch(() => null);
  const action = input?.action;
  const note = typeof input?.resolutionNote === "string" ? input.resolutionNote.trim() : "";
  const now = new Date().toISOString();
  let update;

  if (action === "acknowledge") {
    update = db.prepare(
      "UPDATE worksite_hazard_reports SET acknowledged_at = ? " +
      "WHERE worksite_id = ? AND id = ? AND acknowledged_at IS NULL AND resolved_at IS NULL " +
      "RETURNING " + reportColumns
    ).bind(now, worksiteId, reportId);
  } else if (action === "resolve") {
    if (!note || note.length > 1000) return error("Enter what was done in 1–1000 characters.", 400);
    update = db.prepare(
      "UPDATE worksite_hazard_reports SET resolved_at = ?, resolution_note = ? " +
      "WHERE worksite_id = ? AND id = ? AND resolved_at IS NULL RETURNING " + reportColumns
    ).bind(now, note, worksiteId, reportId);
  } else {
    return error("Choose a valid report action.", 400);
  }

  const changed = await update.first();
  if (changed) return json({ report: changed });

  const current = await db.prepare(
    "SELECT " + reportColumns + " FROM worksite_hazard_reports WHERE worksite_id = ? AND id = ?"
  ).bind(worksiteId, reportId).first();
  if (!current) return error("Report unavailable.", 404);
  if (action === "resolve" && current.resolutionNote !== note) {
    return error("This report was already resolved with a different note. Go back and refresh the reports.", 409);
  }
  return json({ report: current });
}

async function handleApi(request, db, pathname) {
  const reportsMatch = /^\/api\/worksites\/([^/]+)\/hazard-reports(?:\/([^/]+))?$/.exec(pathname);
  if (reportsMatch) {
    const [, worksiteId, reportId] = reportsMatch;
    return reportId
      ? updateHazardReport(request, db, worksiteId, reportId)
      : handleHazardReports(request, db, worksiteId);
  }

  const match = /^\/api\/worksites(?:\/([^/]+)(\/edit)?)?$/.exec(pathname);
  if (!match) return error("Worksite unavailable.", 404);

  const [, id, edit] = match;
  if (id && !idPattern.test(id)) return error("Worksite unavailable.", 404);

  if (request.method === "GET" && id && !edit) {
    const row = await db.prepare("SELECT details FROM worksites WHERE id = ?")
      .bind(id).first();
    return row ? json({ details: JSON.parse(row.details) }) : error("Worksite unavailable.", 404);
  }

  const create = request.method === "POST" && !id;
  const update = request.method === "PUT" && edit;
  const readEditor = request.method === "GET" && edit;
  if (!create && !update && !readEditor) return error("Method unavailable.", 405);

  let keyHash;
  if (!create) {
    keyHash = await getEditorHash(request);
    if (!keyHash) return error("Edit link is invalid.", 403);
  }

  if (readEditor) {
    const row = await db.prepare(
      "SELECT details, revision FROM worksites WHERE id = ? AND edit_key_hash = ?"
    ).bind(id, keyHash).first();
    return row ? json({ id, details: JSON.parse(row.details), revision: row.revision })
      : error("Edit link is invalid.", 403);
  }

  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return error("Send worksite details as JSON.", 415);
  }
  const input = await request.json().catch(() => null);
  const details = validateDetails(input?.details);
  if (!details) return error("Check the required details and arrival coordinates.", 400);

  if (create) {
    const newId = crypto.randomUUID();
    const editKey = hex(crypto.getRandomValues(new Uint8Array(32)));
    await db.prepare("INSERT INTO worksites (id, edit_key_hash, details) VALUES (?, ?, ?)")
      .bind(newId, await hashKey(editKey), JSON.stringify(details)).run();
    return json({ id: newId, editKey, details, revision: 1 }, 201);
  }

  if (!Number.isSafeInteger(input.revision) || input.revision < 1) {
    return error("A worksite revision is required.", 400);
  }

  const saved = await db.prepare(
    "UPDATE worksites SET details = ?, revision = revision + 1 " +
    "WHERE id = ? AND edit_key_hash = ? AND revision = ? RETURNING revision"
  ).bind(JSON.stringify(details), id, keyHash, input.revision).first();
  if (saved) return json({ id, details, revision: saved.revision });

  const owned = await db.prepare("SELECT 1 FROM worksites WHERE id = ? AND edit_key_hash = ?")
    .bind(id, keyHash).first();
  return owned ? error("Someone already saved an update. Reload the edit link before trying again.", 409)
    : error("Edit link is invalid.", 403);
}

const worksiteDirectory = "/apps/worksite-link";
const worksiteFiles = new Set(["app.js", "styles.css", "crew.js", "crew.html"]);

function assetPath(pathname, searchParams) {
  if (pathname === "/" || pathname === "/index.html") {
    return "/apps/jordan/index.html";
  }
  if (pathname === "/preview/" || pathname === "/preview") {
    return worksiteDirectory + "/preview.html";
  }
  if (pathname === "/worksite/") {
    const page = searchParams.get("panel") === "editor" ? "index.html" : "preview.html";
    return worksiteDirectory + "/" + page;
  }
  if (pathname === "/crew" || pathname === "/crew.html") {
    return worksiteDirectory + "/crew.html";
  }
  if (pathname === "/sw.js" || pathname === "/manifest.webmanifest") {
    return worksiteDirectory + pathname;
  }

  const file = pathname.replace(/^\/(?:worksite\/)?/, "");
  if (worksiteFiles.has(file)) return worksiteDirectory + "/" + file;

  return pathname;
}

// The iOS and Android apps load their pages from the device and call the
// hosted API from these origins.
const appOrigins = new Set(["capacitor://localhost", "https://localhost", "http://localhost"]);

function withHeaders(response, request) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
  if (!headers.has("X-Frame-Options")) headers.set("X-Frame-Options", "SAMEORIGIN");
  const origin = request.headers.get("Origin");
  if (origin && appOrigins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function preflight(request) {
  const origin = request.headers.get("Origin");
  if (!origin || !appOrigins.has(origin)) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    },
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return preflight(request);
    withPush(env);
    return withHeaders(await route(request, env), request);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runAutomations(withPush(env), new Date(event.scheduledTime)));
  },
};

// App links: let iOS and Android open JORDAN links in the app. Both need
// values from the Apple and Google developer accounts, set as Worker variables.
function appLinks(pathname, env) {
  if (pathname === "/.well-known/apple-app-site-association" && env.APPLE_TEAM_ID) {
    return Response.json({
      applinks: { details: [{ appIDs: [env.APPLE_TEAM_ID + ".com.projectjordanthomas.jordan"], components: [{ "/": "/*" }] }] },
    });
  }
  if (pathname === "/.well-known/assetlinks.json" && env.ANDROID_CERT_SHA256) {
    return Response.json([{
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: "com.projectjordanthomas.jordan", sha256_cert_fingerprints: env.ANDROID_CERT_SHA256.split(",") },
    }]);
  }
  return null;
}

async function route(request, env) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (pathname.startsWith("/.well-known/")) return appLinks(pathname, env) ?? new Response("Not found", { status: 404 });

  if (["/worksite", worksiteDirectory, worksiteDirectory + "/",
    worksiteDirectory + "/index.html"].includes(pathname)) {
    url.pathname = "/worksite/";
    return Response.redirect(url, 307);
  }
  if (!pathname.startsWith("/api/")) {
    url.pathname = assetPath(pathname, url.searchParams);
    return env.ASSETS.fetch(new Request(url, request));
  }

  if (pathname.startsWith("/api/v1/")) return handlePlatform(request, env, url);

  try {
    return await handleApi(request, env.DB, pathname);
  } catch {
    return error("Could not reach the worksite service. Try again.", 500);
  }
}

export { route, assetPath };
