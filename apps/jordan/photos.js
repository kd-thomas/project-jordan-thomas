// Photos and files on hazard reports, incident records and checklist items.
//
// A photo is saved on the phone first, then sent. Without signal it waits
// in an encrypted queue and sends by itself, the same way the outbox does.
// Photos are resized and re-encoded before they are saved, which also
// removes the location and camera details stored inside the original file.

import { api, session, ApiError, afterFlush, onForget, sealBytes, unsealBytes, ready, emit } from "./api.js";
import { h, message } from "./ui.js";
import { t } from "./i18n.js";

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_EDGE = 1600;
// The record a photo belongs to may still be waiting in the outbox on this
// phone. Keep trying for three days before calling it refused.
const NOT_FOUND_GRACE_MS = 3 * 24 * 3600 * 1000;

// ---- Queue on the phone (IndexedDB) -----------------------------------------

let dbPromise = null;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error("unavailable"));
    const open = indexedDB.open("jordan-uploads", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("queue", { keyPath: "id" });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  return dbPromise;
}
function tx(mode, work) {
  return db().then((d) => new Promise((resolve, reject) => {
    const store = d.transaction("queue", mode).objectStore("queue");
    const req = work(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
const all = () => tx("readonly", (s) => s.getAll()).catch(() => []);
const putItem = (item) => tx("readwrite", (s) => s.put(item));
const removeItem = (id) => tx("readwrite", (s) => s.delete(id)).catch(() => {});

let cached = [];
async function refreshCache() { cached = (await all()).map(({ data, ...meta }) => meta); emit(); }
// Photos on a form that was never sent (the app closed, or the person left
// the screen) are held, never sent, and cleared here.
async function dropHeld() {
  for (const item of await all()) if (item.held) await removeItem(item.id);
  await refreshCache();
}
ready.then(dropHeld);
window.addEventListener("hashchange", () => { if (cached.some((q) => q.held)) dropHeld(); });

// Called when the form is sent (or saved to the outbox): its photos may go.
export async function releaseUploads(entity, entityId) {
  for (const item of await all()) if (item.held && item.entity === entity && item.entityId === entityId) await putItem({ ...item, held: false });
  await refreshCache();
  flushUploads();
}

// Queued photos without their bytes, for counts and lists.
export function queuedUploads() { return cached; }

async function readBlob(item) {
  const full = await tx("readonly", (s) => s.get(item.id));
  if (!full) return null;
  const bytes = full.sealed ? await unsealBytes(full.data) : full.data;
  return new Blob([bytes], { type: full.type });
}

onForget(() => { tx("readwrite", (s) => s.clear()).catch(() => {}); cached = []; });

// ---- Preparing a photo ------------------------------------------------------

async function prepare(file) {
  if (file.type === "application/pdf") {
    if (file.size > MAX_BYTES) throw new Error(t("Files must be 10 MB or smaller."));
    return file;
  }
  if (!file.type.startsWith("image/")) throw new Error(t("Send a photo (JPEG, PNG or WebP) or a PDF."));
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { bitmap = null; }
  if (!bitmap) throw new Error(t("This phone could not open that photo. Use Take photo, or choose a JPEG."));
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  if (!blob) throw new Error(t("This phone could not open that photo. Use Take photo, or choose a JPEG."));
  return blob;
}

// Saves a photo for a record and tries to send it right away.
export async function queuePhoto(file, { entity, entityId, phase = null, itemId = null, caption = null, held = false }) {
  await ready;
  const blob = await prepare(file);
  const buffer = await blob.arrayBuffer();
  const sealed = await sealBytes(buffer).catch(() => null);
  const item = {
    id: crypto.randomUUID(), entity, entityId, phase, itemId, caption, type: blob.type, size: blob.size,
    queuedAt: new Date().toISOString(), attempts: 0, failed: null, waitingForStorage: false, held,
    sealed: Boolean(sealed), data: sealed ?? buffer,
  };
  await putItem(item);
  await refreshCache();
  flushUploads();
  return item.id;
}

export async function dropUpload(id) { await removeItem(id); await refreshCache(); }

// ---- Sending ----------------------------------------------------------------

async function put(item, blob) {
  const query = new URLSearchParams({ entity: item.entity, entityId: item.entityId });
  if (item.phase) query.set("phase", item.phase);
  if (item.itemId) query.set("itemId", item.itemId);
  if (item.caption) query.set("caption", item.caption);
  let response;
  try {
    response = await fetch(window.JORDAN.api("/api/v1/attachments/" + item.id + "?" + query), {
      method: "PUT", headers: { Authorization: "Bearer " + session.token, "Content-Type": blob.type }, body: blob,
    });
  } catch {
    throw new ApiError(0, t("No connection to JORDAN. Check your signal."));
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error || t("JORDAN could not complete that. Try again."));
  return data;
}

let sending = null;
export function flushUploads() {
  sending ??= (async () => {
    await ready;
    if (!session.token) return;
    for (const meta of await all()) {
      if (meta.failed || meta.held) continue;
      try {
        const blob = await readBlob(meta);
        if (!blob) continue;
        await put(meta, blob);
        await removeItem(meta.id);
      } catch (error) {
        if (error.status === 0) break; // Still offline.
        if (error.status === 503) { // Storage is not switched on yet: keep everything.
          await putItem({ ...meta, waitingForStorage: true });
          break;
        }
        const attempts = (meta.attempts ?? 0) + 1;
        if (error.status === 404 && Date.now() - Date.parse(meta.queuedAt) < NOT_FOUND_GRACE_MS) { await putItem({ ...meta, attempts }); continue; }
        await putItem({ ...meta, attempts, failed: error.message || t("Not accepted.") });
      }
    }
  })().finally(async () => { sending = null; await refreshCache(); });
  return sending;
}
afterFlush(flushUploads);

// ---- Screens ----------------------------------------------------------------

// Fetches a file with the session token and returns an object URL for it.
// URLs are released when the screen changes.
const openUrls = new Set();
window.addEventListener("hashchange", () => { for (const u of openUrls) URL.revokeObjectURL(u); openUrls.clear(); });
async function fileUrl(attachmentId) {
  const response = await fetch(window.JORDAN.api("/api/v1/attachments/" + attachmentId), { headers: { Authorization: "Bearer " + session.token } });
  if (!response.ok) throw new Error("not available");
  const url = URL.createObjectURL(await response.blob());
  openUrls.add(url);
  return url;
}
function localUrl(blob) { const url = URL.createObjectURL(blob); openUrls.add(url); return url; }

function tile({ img, label, note, alt, onOpen, onRemove, pending }) {
  return h("li", { class: "photo-tile" + (pending ? " is-pending" : "") },
    h("button", { type: "button", class: "photo-open", onClick: onOpen, "aria-label": alt },
      img ?? h("span", { class: "photo-doc" }, label)),
    note ? h("small", {}, note) : null,
    onRemove ? h("button", { type: "button", class: "btn ghost small photo-remove", onClick: onRemove }, t("Remove")) : null);
}

// Shows the photos on a record and lets people add more.
//   entity, entityId   which record
//   phase              "before" or "after" (before also shows photos with no phase)
//   itemId             one checklist item
//   remote             false for a form whose record is not sent yet: its
//                      photos are held until releaseUploads() is called
//   admin              admins can remove anyone's file
//   locked             files on the server cannot be removed (legal hold)
//   title              heading over the grid
// Returns an element with a count() method (photos saved or waiting).
export function photoPicker({ entity, entityId, phase, itemId, remote = true, admin = false, title = null, readOnly = false, locked = false }) {
  const grid = h("ul", { class: "photo-grid" });
  const status = h("div", { "aria-live": "polite" });
  let shown = 0;
  const matches = (a) => (itemId === undefined || (a.itemId ?? null) === itemId)
    && (phase === undefined || (phase === "before" ? a.phase !== "after" : a.phase === phase));

  const draw = async () => {
    const server = remote ? await api.get("/attachments?entity=" + entity + "&entityId=" + entityId).catch(() => null) : null;
    const local = queuedUploads().filter((q) => q.entity === entity && q.entityId === entityId && matches(q));
    const tiles = [];
    for (const a of (server?.attachments ?? []).filter(matches)) {
      const isImage = a.contentType.startsWith("image/");
      let img = null;
      if (isImage && a.available) {
        img = h("img", { alt: "", loading: "lazy" });
        fileUrl(a.id).then((u) => { img.src = u; }).catch(() => { img.replaceWith(h("span", { class: "photo-doc" }, t("Photo"))); });
      }
      tiles.push(tile({
        img, label: a.available ? "PDF" : t("Held"),
        alt: (isImage ? t("Open photo") : t("Open file")) + (a.uploadedBy ? " · " + a.uploadedBy : ""),
        note: [a.uploadedBy, a.available ? null : t("Held by the virus check")].filter(Boolean).join(" · ") || null,
        onOpen: a.available ? async () => { try { window.open(await fileUrl(a.id), "_blank", "noopener"); } catch { status.replaceChildren(message("error", t("Could not open that file."))); } } : undefined,
        onRemove: !readOnly && !locked && (a.mine || admin) ? async () => {
          try { await api.del("/attachments/" + a.id); draw(); } catch (error) { status.replaceChildren(message("error", error.message)); }
        } : null,
      }));
    }
    for (const q of local) {
      const blob = await readBlob(q).catch(() => null);
      const img = blob && q.type.startsWith("image/") ? h("img", { alt: "", src: localUrl(blob) }) : null;
      tiles.push(tile({
        img, label: "PDF", pending: true, alt: t("Photo waiting to send"),
        note: q.held ? t("Sends with the form.") : q.failed ? t("Not accepted: {reason}", { reason: q.failed }) : q.waitingForStorage ? t("Saved on this phone. Photo storage is not switched on yet.") : t("Saved on this phone. Not sent yet."),
        onOpen: blob ? () => window.open(localUrl(blob), "_blank", "noopener") : undefined,
        onRemove: async () => { await dropUpload(q.id); draw(); },
      }));
    }
    shown = tiles.length;
    grid.replaceChildren(...tiles);
    if (!tiles.length && readOnly) grid.replaceChildren(h("li", { class: "muted" }, t("No photos.")));
  };

  const pick = (props, label) => {
    const fileInput = h("input", { type: "file", class: "visually-hidden", ...props });
    fileInput.addEventListener("change", async () => {
      status.replaceChildren();
      for (const file of fileInput.files) {
        try { await queuePhoto(file, { entity, entityId, phase: phase ?? null, itemId: itemId ?? null, held: !remote }); }
        catch (error) { status.replaceChildren(message("error", error.message)); }
      }
      fileInput.value = "";
      await draw();
      await flushUploads();
      draw();
    });
    return h("label", { class: "btn plain small photo-add" }, label, fileInput);
  };

  const el = h("div", { class: "photo-picker" },
    title ? h("p", { class: "label" }, title) : null,
    grid,
    readOnly ? null : h("div", { class: "row-actions" },
      pick({ accept: "image/*", capture: "environment" }, t("Take photo")),
      pick({ accept: "image/jpeg,image/png,image/webp,application/pdf", multiple: true }, t("Choose file"))),
    status);
  el.count = () => shown;
  draw();
  return el;
}
