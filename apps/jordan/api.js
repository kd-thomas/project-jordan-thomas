// JORDAN service client: session, requests, and an outbox that keeps
// hazard reports, check-ins and roll-call answers on the phone until they
// reach the server. Queued items are never shown as sent.

const TOKEN_KEY = "jordan.session";
const OUTBOX_KEY = "jordan.outbox";
const CACHE_PREFIX = "jordan.cache.";

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emit() { for (const fn of listeners) fn(); }

export const session = {
  get token() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set(token) { try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch {} },
};

export const net = {
  online: navigator.onLine,
  lastContact: null,
};
window.addEventListener("online", () => { net.online = true; emit(); flush(); });
window.addEventListener("offline", () => { net.online = false; emit(); });

function deviceLabel() {
  const ua = navigator.userAgent;
  const kind = /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android" : "Browser";
  return (window.JORDAN?.isNative ? "JORDAN app on " : "Web on ") + kind;
}

export async function request(method, path, body) {
  const headers = {};
  const token = session.token;
  if (token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(window.JORDAN.api("/api/v1" + path), {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    net.online = false;
    emit();
    throw new ApiError(0, "No connection to JORDAN. Check your signal.");
  }
  if (!net.online) { net.online = true; emit(); }
  net.lastContact = new Date();
  const data = await response.json().catch(() => null);
  if (response.status === 401 && token) {
    session.set(null);
    emit();
  }
  if (!response.ok) throw new ApiError(response.status, data?.error || "JORDAN could not complete that. Try again.");
  return data;
}

export const api = {
  get: (path) => request("GET", path),
  post: (path, body = {}) => request("POST", path, body),
  put: (path, body) => request("PUT", path, body),
  patch: (path, body) => request("PATCH", path, body),
  del: (path) => request("DELETE", path),
  register: (body) => request("POST", "/auth/register", { ...body, device: deviceLabel() }),
  login: (body) => request("POST", "/auth/login", { ...body, device: deviceLabel() }),
};

// Downloads a CSV or JSON export with the session token and hands it to the
// share sheet on phones, or saves it in a browser.
export async function download(path) {
  const response = await fetch(window.JORDAN.api("/api/v1" + path), { headers: { Authorization: "Bearer " + session.token } })
    .catch(() => { throw new ApiError(0, "No connection to JORDAN. Check your signal."); });
  if (!response.ok) throw new ApiError(response.status, (await response.json().catch(() => null))?.error || "Export failed.");
  const name = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] || "jordan-export";
  const blob = await response.blob();
  const file = new File([blob], name, { type: blob.type });
  if (window.JORDAN?.isNative && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: name }).catch(() => {});
    return name;
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return name;
}

// ---- Encrypted storage on the phone -----------------------------------------
//
// Cached screens and the outbox are encrypted with AES-GCM before they are
// written to storage. The key is created on the phone, kept in IndexedDB and
// marked non-extractable, so a copy of the stored data alone cannot be read.
// Reads come from memory, filled once at start-up (see ready).

const ENC = "enc1:";
const memory = new Map();
let cryptoKey = null;
let writes = Promise.resolve();

function openKey() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB || !crypto?.subtle) return reject(new Error("unavailable"));
    const open = indexedDB.open("jordan-keys", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const get = db.transaction("keys").objectStore("keys").get("local");
      get.onerror = () => reject(get.error);
      get.onsuccess = async () => {
        if (get.result) return resolve(get.result);
        try {
          const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
          const put = db.transaction("keys", "readwrite").objectStore("keys").put(key, "local");
          put.onsuccess = () => resolve(key);
          put.onerror = () => reject(put.error);
        } catch (error) { reject(error); }
      };
    };
  });
}

const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function seal(value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, new TextEncoder().encode(JSON.stringify(value))));
  const out = new Uint8Array(iv.length + data.length);
  out.set(iv); out.set(data, iv.length);
  let text = "";
  for (let i = 0; i < out.length; i += 8190) text += toB64(out.subarray(i, i + 8190)); // 8190 is a multiple of 3: no padding mid-string.
  return ENC + text;
}

// Byte versions for photos waiting to upload: iv followed by ciphertext.
export async function sealBytes(buffer) {
  if (!cryptoKey) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, buffer));
  const out = new Uint8Array(iv.length + data.length);
  out.set(iv); out.set(data, iv.length);
  return out.buffer;
}
export async function unsealBytes(buffer) {
  const bytes = new Uint8Array(buffer);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, cryptoKey, bytes.subarray(12));
}

async function unseal(raw) {
  const bytes = fromB64(raw.slice(ENC.length));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, cryptoKey, bytes.subarray(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

function persist(key, value) {
  if (!cryptoKey) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} return; }
  writes = writes.then(async () => {
    if (memory.get(key) !== value) return; // A newer write is on its way.
    try { localStorage.setItem(key, await seal(value)); } catch {}
  });
}
function store(key, value) { memory.set(key, value); persist(key, value); }
function stored(key) { return memory.has(key) ? memory.get(key) : null; }
function drop(key) { memory.delete(key); try { localStorage.removeItem(key); } catch {} }

// Resolves once stored data is loaded. Older plain copies are encrypted now.
export const ready = (async () => {
  try { cryptoKey = await openKey(); } catch { cryptoKey = null; }
  let keys = [];
  try { keys = Object.keys(localStorage).filter((k) => k === OUTBOX_KEY || k.startsWith(CACHE_PREFIX)); } catch {}
  for (const key of keys) {
    const raw = localStorage.getItem(key);
    let value = null;
    try { value = raw.startsWith(ENC) ? (cryptoKey ? await unseal(raw) : null) : JSON.parse(raw); } catch { value = null; }
    if (value === null) { drop(key); continue; }
    memory.set(key, value);
    if (!raw.startsWith(ENC)) persist(key, value);
  }
})();
export const storageEncrypted = () => Boolean(cryptoKey);

// ---- Offline cache for reading -------------------------------------------

export function remember(key, value) {
  store(CACHE_PREFIX + key, { savedAt: new Date().toISOString(), value });
}
export function recall(key) {
  return stored(CACHE_PREFIX + key);
}
const forgetHooks = new Set();
export function onForget(fn) { forgetHooks.add(fn); }
export function forgetAll() {
  for (const fn of forgetHooks) { try { fn(); } catch {} }
  for (const key of [...memory.keys()]) drop(key);
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(CACHE_PREFIX) || key === OUTBOX_KEY) localStorage.removeItem(key);
    }
  } catch {}
}

// Read with a cached fallback. Returns { data, savedAt, stale }.
export async function load(key, path) {
  try {
    const data = await api.get(path);
    remember(key, data);
    return { data, savedAt: new Date().toISOString(), stale: false };
  } catch (error) {
    const cached = recall(key);
    if (error.status === 0 && cached) return { data: cached.value, savedAt: cached.savedAt, stale: true };
    throw error;
  }
}

// ---- Outbox ---------------------------------------------------------------

function readOutbox() {
  return stored(OUTBOX_KEY) ?? [];
}
function writeOutbox(items) {
  store(OUTBOX_KEY, items);
  emit();
}
export function outbox() { return readOutbox(); }

// Sends now if possible; otherwise keeps it and retries. Resolves with
// { sent: true, data } or { sent: false } when queued.
export async function send(kind, method, path, body, label) {
  const item = { id: crypto.randomUUID(), kind, method, path, body, label, queuedAt: new Date().toISOString(), attempts: 0 };
  try {
    const data = await request(method, path, body);
    return { sent: true, data };
  } catch (error) {
    if (error.status !== 0) throw error; // A real refusal: show it, do not queue.
    writeOutbox([...readOutbox(), item]);
    return { sent: false };
  }
}

// Work that must wait until queued records reach the server (for example
// photos of a hazard report that was itself waiting to send).
const flushHooks = new Set();
export function afterFlush(fn) { flushHooks.add(fn); }

let flushing = false;
export async function flush() {
  await ready;
  if (flushing || !session.token) return;
  flushing = true;
  try {
    for (const item of readOutbox()) {
      try {
        await request(item.method, item.path, item.body);
        writeOutbox(readOutbox().filter((i) => i.id !== item.id));
      } catch (error) {
        if (error.status === 0) break; // Still offline.
        // Refused by the server: keep a record, stop retrying. A 409 means
        // someone changed the same record first (for example a foreman closed
        // the emergency or resolved the hazard), so it is shown as a conflict.
        writeOutbox(readOutbox().map((i) => (i.id === item.id ? { ...i, failed: error.message, conflict: error.status === 409, failedAt: new Date().toISOString() } : i)));
      }
    }
  } finally {
    flushing = false;
  }
  for (const fn of flushHooks) { try { await fn(); } catch {} }
}
export function dropFailed(id) { writeOutbox(readOutbox().filter((i) => i.id !== id)); }

setInterval(() => { if (!document.hidden) flush(); }, 20000);
// After a restart the outbox is still on the phone: send it once loaded.
ready.then(() => { emit(); flush(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });
