// JORDAN photos and files.
//
// Photos and PDFs attached to hazard reports (with "before" and "after"
// evidence for fixes), incident records and checklists. The bytes go to
// Cloudflare R2 (binding FILES); the database keeps who, what and where.
//
// Uploads are idempotent: the phone picks the id, so a retry after a lost
// connection never makes a second copy. The file type is checked from its
// first bytes, not from what the phone says. If a scanning service is set
// up (SCAN_URL), every file is checked before anyone else can open it.
// Without FILES set, uploads answer 503 and the app keeps them on the phone.

import { fail, now, json, text, oneOf, id, requireCompany, audit, companyRow, sha256, SUPERVISORS } from "./platform.mjs";
import { canSeeIncident } from "./workday.mjs";

const rows = async (env, sql, ...values) => (await env.DB.prepare(sql).bind(...values).all()).results;
const one = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).first();
const run = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).run();

export const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PER_RECORD = 12;
const TYPES = {
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  "image/webp": (b) => ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP",
  "application/pdf": (b) => ascii(b, 0, 5) === "%PDF-",
};
const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));
const isImage = (type) => type.startsWith("image/");

export function sniff(bytes) {
  for (const [type, test] of Object.entries(TYPES)) if (bytes.length >= 12 && test(bytes)) return type;
  return null;
}

// Who may see and add files on a record. Returns the row, or fails as if it
// did not exist, so people cannot learn about records they cannot open.
async function target(env, ctx, entity, entityId) {
  if (entity === "hazard") return companyRow(env.DB, ctx, "hazards", entityId, "Report");
  if (entity === "incident") {
    const row = await one(env, "SELECT * FROM incidents WHERE id = ? AND company_id = ?", id(entityId), ctx.companyId);
    if (!row || !canSeeIncident(row, ctx)) fail(404, "Incident not found.");
    return row;
  }
  const row = await one(env, "SELECT * FROM checklist_runs WHERE id = ? AND company_id = ?", id(entityId), ctx.companyId);
  if (!row || (!SUPERVISORS.includes(ctx.role) && row.user_id !== ctx.userId)) fail(404, "Checklist not found.");
  return row;
}

function present(a) {
  return {
    id: a.id, entity: a.entity, entityId: a.entity_id, itemId: a.item_id, phase: a.phase, contentType: a.content_type, size: a.size,
    caption: a.caption, scanStatus: a.scan_status, uploadedBy: a.uploader_name ?? null, mine: undefined, createdAt: a.created_at,
    // Files that a scanner flagged, or that are still waiting for one, are not offered for opening.
    available: a.scan_status === "clean" || a.scan_status === "not_scanned",
  };
}

async function scan(env, bytes, contentType) {
  if (!env.SCAN_URL) return "not_scanned";
  try {
    const response = await (env.SCAN_FETCH ?? fetch)(env.SCAN_URL, {
      method: "POST", headers: { "Content-Type": contentType, ...(env.SCAN_TOKEN ? { Authorization: "Bearer " + env.SCAN_TOKEN } : {}) }, body: bytes,
    });
    if (!response.ok) return "failed";
    const result = await response.json().catch(() => null);
    return result?.clean === true ? "clean" : result?.clean === false ? "infected" : "failed";
  } catch {
    return "failed";
  }
}

async function upload(request, env, url, ctx, attachmentId) {
  requireCompany(ctx);
  const fileId = id(attachmentId, "File id");
  const entity = oneOf(url.searchParams.get("entity"), ["hazard", "incident", "checklist_run"], "Record");
  const record = await target(env, ctx, entity, url.searchParams.get("entityId"));
  const existing = await one(env, "SELECT * FROM attachments WHERE id = ?", fileId);
  if (existing) {
    // A retry of an upload that already arrived.
    if (existing.company_id === ctx.companyId && existing.uploaded_by === ctx.userId && existing.entity_id === record.id) return json({ attachment: present(existing) });
    fail(409, "That file id is already used.");
  }
  if (!env.FILES) fail(503, "Photo storage is not set up yet. JORDAN keeps the photo on this phone and sends it once storage is ready.");
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_BYTES) fail(413, "Files must be 10 MB or smaller.");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length) fail(400, "The file is empty.");
  if (bytes.length > MAX_BYTES) fail(413, "Files must be 10 MB or smaller.");
  const contentType = sniff(bytes);
  if (!contentType) fail(415, "Send a photo (JPEG, PNG or WebP) or a PDF.");
  const count = await one(env, "SELECT COUNT(*) AS n FROM attachments WHERE company_id = ? AND entity = ? AND entity_id = ? AND deleted_at IS NULL", ctx.companyId, entity, record.id);
  if (count.n >= MAX_PER_RECORD) fail(409, "This record already has " + MAX_PER_RECORD + " files.");
  const phase = url.searchParams.get("phase") ? oneOf(url.searchParams.get("phase"), ["before", "after"], "Before or after") : null;
  const itemId = url.searchParams.get("itemId") ? text(url.searchParams.get("itemId"), 60) : null;
  const caption = url.searchParams.get("caption") ? text(url.searchParams.get("caption"), 200) : null;
  const hash = await sha256(bytes);
  const key = ctx.companyId + "/" + entity + "/" + record.id + "/" + fileId;
  const scanStatus = await scan(env, bytes, contentType);
  if (scanStatus !== "infected") await env.FILES.put(key, bytes, { httpMetadata: { contentType }, customMetadata: { company: ctx.companyId, sha256: hash } });
  const stamp = now();
  await run(env,
    "INSERT INTO attachments (id, company_id, entity, entity_id, item_id, phase, content_type, size, sha256, storage_key, caption, scan_status, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    fileId, ctx.companyId, entity, record.id, itemId, phase, contentType, bytes.length, hash, key, caption, scanStatus, ctx.userId, stamp);
  await audit(env.DB, ctx, "file.added", entity, record.id, (phase ? phase + " " : "") + contentType + " " + bytes.length + " bytes");
  if (scanStatus === "infected") fail(422, "This file was flagged by the virus scanner and was not saved.");
  const row = await one(env, "SELECT a.*, u.name AS uploader_name FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by WHERE a.id = ?", fileId);
  return json({ attachment: present(row) }, 201);
}

async function list(url, env, ctx) {
  requireCompany(ctx);
  const entity = oneOf(url.searchParams.get("entity"), ["hazard", "incident", "checklist_run"], "Record");
  const record = await target(env, ctx, entity, url.searchParams.get("entityId"));
  const found = await rows(env,
    "SELECT a.*, u.name AS uploader_name FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by WHERE a.company_id = ? AND a.entity = ? AND a.entity_id = ? AND a.deleted_at IS NULL ORDER BY a.created_at",
    ctx.companyId, entity, record.id);
  // A confidential report's photos follow the report: the reporter's name stays hidden from other workers.
  const hideNames = entity === "hazard" && record.confidential && !SUPERVISORS.includes(ctx.role);
  return json({
    storage: Boolean(env.FILES), scanning: Boolean(env.SCAN_URL),
    attachments: found.map((a) => ({ ...present(a), uploadedBy: hideNames ? null : a.uploader_name, mine: a.uploaded_by === ctx.userId })),
  });
}

async function download(env, ctx, attachmentId) {
  requireCompany(ctx);
  const a = await one(env, "SELECT * FROM attachments WHERE id = ? AND company_id = ? AND deleted_at IS NULL", id(attachmentId), ctx.companyId);
  if (!a) fail(404, "File not found.");
  await target(env, ctx, a.entity, a.entity_id);
  if (a.scan_status === "infected" || a.scan_status === "failed") fail(403, "This file did not pass the virus check.");
  if (!env.FILES) fail(503, "Photo storage is not set up yet.");
  const object = await env.FILES.get(a.storage_key);
  if (!object) fail(404, "File not found.");
  return new Response(object.body, {
    headers: {
      "Content-Type": a.content_type,
      "Content-Disposition": (isImage(a.content_type) ? "inline" : "attachment") + `; filename="jordan-${a.entity}-${a.id.slice(0, 8)}.${a.content_type.split("/")[1].replace("jpeg", "jpg")}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

async function remove(env, ctx, attachmentId) {
  requireCompany(ctx);
  const a = await one(env, "SELECT * FROM attachments WHERE id = ? AND company_id = ? AND deleted_at IS NULL", id(attachmentId), ctx.companyId);
  if (!a) fail(404, "File not found.");
  await target(env, ctx, a.entity, a.entity_id);
  if (a.uploaded_by !== ctx.userId && ctx.role !== "admin") fail(403, "Only the person who added it, or an admin, can remove it.");
  if (a.entity === "incident") {
    const inc = await one(env, "SELECT legal_hold FROM incidents WHERE id = ?", a.entity_id);
    if (inc?.legal_hold) fail(409, "This incident is under legal hold. Its files cannot be removed.");
  }
  await run(env, "UPDATE attachments SET deleted_at = ? WHERE id = ?", now(), a.id);
  if (env.FILES) await env.FILES.delete(a.storage_key);
  await audit(env.DB, ctx, "file.removed", a.entity, a.entity_id, a.content_type);
  return json({ removed: true });
}

export async function handleFiles(request, env, url, ctx, path, method) {
  let m;
  if (path === "/attachments" && method === "GET") return list(url, env, ctx);
  if ((m = path.match(/^\/attachments\/([^/]+)$/))) {
    if (method === "PUT") return upload(request, env, url, ctx, m[1]);
    if (method === "GET") return download(env, ctx, m[1]);
    if (method === "DELETE") return remove(env, ctx, m[1]);
  }
  return null;
}
