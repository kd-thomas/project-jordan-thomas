// Small DOM helpers. Text is always set with textContent, never parsed as HTML.
import { t } from "./i18n.js";

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "text") el.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "dataset") Object.assign(el.dataset, value);
    else if (key === "style") el.style.cssText = value;
    else if (value === true) el.setAttribute(key, "");
    else el.setAttribute(key, value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function field(label, input, hint) {
  const inputId = input.id || "f-" + Math.random().toString(36).slice(2, 9);
  input.id = inputId;
  const hintEl = hint ? h("p", { class: "hint", id: inputId + "-hint" }, hint) : null;
  if (hintEl) input.setAttribute("aria-describedby", hintEl.id);
  return h("div", { class: "field" }, h("label", { for: inputId }, label), input, hintEl);
}

export function input(name, props = {}) {
  return h("input", { name, type: "text", autocomplete: "off", ...props });
}

export function select(name, options, value, props = {}) {
  const el = h("select", { name, ...props });
  for (const [optionValue, label] of options) {
    const option = h("option", { value: optionValue }, label);
    if (String(optionValue) === String(value ?? "")) option.selected = true;
    el.append(option);
  }
  return el;
}

export function check(name, label, checked) {
  return h("label", { class: "check" }, h("input", { type: "checkbox", name, checked: Boolean(checked) }), h("span", {}, label));
}

export function row({ title, detail, badge, href, onClick, icon }) {
  const content = [
    icon ? h("span", { class: "badge " + icon.class }, icon.text) : null,
    h("span", {}, h("strong", {}, title), detail ? h("small", {}, detail) : null),
    badge ?? (href || onClick ? h("span", { class: "chev", "aria-hidden": "true" }) : h("span")),
  ];
  const cls = "row" + (icon ? "" : " no-icon");
  if (href) return h("a", { class: cls, href }, content);
  if (onClick) return h("button", { class: cls, type: "button", onClick }, content);
  return h("div", { class: cls }, content);
}

export function badge(kind, value, label) {
  return h("span", { class: "badge " + kind + "-" + value }, label);
}

export function empty(text) {
  return h("p", { class: "empty" }, text);
}

export function skeleton(n = 3) {
  return Array.from({ length: n }, () => h("div", { class: "skeleton", "aria-hidden": "true" }));
}

export function message(kind, text) {
  return h("p", { class: kind, role: kind === "error" ? "alert" : "status" }, text);
}

let toastTimer;
export function toast(text) {
  document.querySelector(".toast")?.remove();
  const el = h("div", { class: "toast", role: "status" }, text);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 4000);
}

export function formData(form) {
  const data = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === "checkbox") data[el.name] = el.checked;
    else if (el.type === "radio") { if (el.checked) data[el.name] = el.value; }
    else data[el.name] = el.value;
  }
  return data;
}

// Runs an async submit with a busy button and an error line.
export function submitter(form, handler) {
  const status = h("div", { "aria-live": "polite" });
  form.append(status);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    if (button?.disabled) return;
    if (button) button.disabled = true;
    status.replaceChildren();
    try {
      await handler(formData(form), status);
    } catch (error) {
      status.replaceChildren(message("error", error.message));
    } finally {
      if (button) button.disabled = false;
    }
  });
  return form;
}

const timeFormat = () => new Intl.DateTimeFormat(document.documentElement.lang || undefined, { hour: "numeric", minute: "2-digit" });
const dateTimeFormat = () => new Intl.DateTimeFormat(document.documentElement.lang || undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function when(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  const today = new Date();
  return date.toDateString() === today.toDateString() ? timeFormat().format(date) : dateTimeFormat().format(date);
}

export function ago(iso) {
  if (!iso) return "";
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 1) return t("just now");
  if (minutes < 60) return t("{n} min ago", { n: minutes });
  return when(iso);
}

// Press and hold to confirm, so an emergency is not started by a pocket tap.
export function holdButton(label, className, onConfirm, ms = 2000) {
  const fill = h("span", { class: "hold-fill", "aria-hidden": "true" });
  const button = h("button", { type: "button", class: "btn block big hold " + className, style: "--hold-ms:" + ms + "ms" }, fill, h("span", {}, label));
  button.setAttribute("aria-description", t("Press and hold for 2 seconds. With a screen reader, double-tap and confirm."));
  let timer;
  const start = (event) => {
    if (event.type === "keydown" && event.key !== " " && event.key !== "Enter") return;
    if (event.type === "keydown") event.preventDefault();
    if (timer) return;
    button.classList.add("is-holding");
    timer = setTimeout(() => { stop(); onConfirm(); }, ms);
  };
  const stop = () => { clearTimeout(timer); timer = null; button.classList.remove("is-holding"); };
  button.addEventListener("pointerdown", start);
  button.addEventListener("keydown", start);
  for (const type of ["pointerup", "pointerleave", "pointercancel", "keyup", "blur"]) button.addEventListener(type, stop);
  // Screen readers send a click without a press: ask for confirmation instead.
  button.addEventListener("click", (event) => {
    if (event.detail === 0 && confirm(label + "?")) onConfirm();
  });
  return button;
}

export function qrSvg(text) {
  if (typeof window.qrcode !== "function") return h("p", {}, text);
  const qr = window.qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const wrap = h("div", { class: "qr", role: "img", "aria-label": t("QR code") });
  // createSvgTag returns trusted markup generated from our own string.
  const template = document.createElement("template");
  template.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  wrap.append(template.content);
  return wrap;
}

export async function currentPosition(timeout = 10000) {
  const native = window.Capacitor?.Plugins?.Geolocation;
  try {
    const position = native
      ? await native.getCurrentPosition({ enableHighAccuracy: true, timeout })
      : await new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error("unavailable"));
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout, maximumAge: 30000 });
      });
    return { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: Math.round(position.coords.accuracy) };
  } catch {
    return null;
  }
}

export function vibrate(pattern) {
  try {
    const haptics = window.Capacitor?.Plugins?.Haptics;
    if (haptics) haptics.vibrate({ duration: Array.isArray(pattern) ? pattern[0] : pattern });
    else navigator.vibrate?.(pattern);
  } catch {}
}

let audio;
export function alarm(severity) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const tones = severity === "emergency" ? [[960, 0], [720, .35], [960, .7], [720, 1.05], [960, 1.4], [720, 1.75]] : [[880, 0], [880, .3]];
    for (const [freq, at] of tones) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "square";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(.25, audio.currentTime + at);
      gain.gain.setValueAtTime(0, audio.currentTime + at + .3);
      osc.connect(gain).connect(audio.destination);
      osc.start(audio.currentTime + at);
      osc.stop(audio.currentTime + at + .32);
    }
  } catch {}
}

// Speak instead of type. Uses the phone's speech recognition where the
// browser offers it; otherwise points to the keyboard's microphone key,
// which every phone has. Nothing is recorded or sent to JORDAN as audio.
export function dictation(textarea, labels) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return h("p", { class: "hint" }, labels.fallback);
  const status = h("span", { class: "hint", "aria-live": "polite" });
  let listening = null;
  const button = h("button", { class: "btn plain small", type: "button", "aria-pressed": "false" }, labels.start);
  button.addEventListener("click", () => {
    if (listening) { listening.stop(); return; }
    const r = new Recognition();
    r.lang = document.documentElement.lang === "es" ? "es-US" : "en-US";
    r.interimResults = false;
    r.continuous = false;
    const before = textarea.value;
    r.onresult = (e) => {
      const said = [...e.results].map((x) => x[0].transcript).join(" ").trim();
      textarea.value = (before ? before.trimEnd() + " " : "") + said;
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    };
    r.onerror = (e) => { status.textContent = e.error === "not-allowed" ? labels.denied : labels.failed; };
    r.onend = () => { listening = null; button.textContent = labels.start; button.setAttribute("aria-pressed", "false"); };
    listening = r;
    button.textContent = labels.stop;
    button.setAttribute("aria-pressed", "true");
    status.textContent = "";
    r.start();
  });
  return h("div", { class: "row-actions" }, button, status);
}
