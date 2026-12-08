// English is written in the code. Spanish lives in es.js, keyed by the
// English text. Anything without a translation falls back to English.
import { es } from "./es.js";

let language = "en";
try { language = localStorage.getItem("jordan.language") || (navigator.language?.startsWith("es") ? "es" : "en"); } catch {}
document.documentElement.lang = language;

export function getLanguage() { return language; }

export function setLanguage(next) {
  language = next === "es" ? "es" : "en";
  document.documentElement.lang = language;
  try { localStorage.setItem("jordan.language", language); } catch {}
}

export function t(text, vars) {
  let out = (language === "es" && es[text]) || text;
  if (vars) for (const [key, value] of Object.entries(vars)) out = out.replaceAll("{" + key + "}", value);
  return out;
}
