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
function emit() { for (const fn of listeners) fn(); }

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

// ---- Offline cache for reading -------------------------------------------

export function remember(key, value) {
  try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ savedAt: new Date().toISOString(), value })); } catch {}
}
export function recall(key) {
  try { return JSON.parse(localStorage.getItem(CACHE_PREFIX + key)); } catch { return null; }
}
export function forgetAll() {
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
  try { return JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]"); } catch { return []; }
}
function writeOutbox(items) {
  try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(items)); } catch {}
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

let flushing = false;
export async function flush() {
  if (flushing || !session.token) return;
  flushing = true;
  try {
    for (const item of readOutbox()) {
      try {
        await request(item.method, item.path, item.body);
        writeOutbox(readOutbox().filter((i) => i.id !== item.id));
      } catch (error) {
        if (error.status === 0) break; // Still offline.
        // Refused by the server (for example a closed emergency): keep a record, stop retrying.
        writeOutbox(readOutbox().map((i) => (i.id === item.id ? { ...i, failed: error.message } : i)));
      }
    }
  } finally {
    flushing = false;
  }
}
export function dropFailed(id) { writeOutbox(readOutbox().filter((i) => i.id !== id)); }

setInterval(flush, 20000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });
