import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { localize } from "../localize.mjs";
import { es } from "../../../jordan/es.js";
import { STARTER_CHECKLISTS } from "../starter-content.mjs";
import worker from "../worker.mjs";
import { createD1 } from "./d1-shim.mjs";

test("server messages read in Spanish, with categories translated and names kept", () => {
  assert.equal(localize("es", "Your report was acknowledged: Barrier or traffic-control failure"), "Su reporte fue confirmado: " + es["Barrier or traffic-control failure"]);
  assert.equal(localize("es", "Check in at SR-315 bridge deck"), "Registre su llegada en SR-315 bridge deck");
  assert.equal(localize("es", "Due 2026-12-10 14:00 UTC. Barrel line down"), "Vence 2026-12-10 14:00 UTC. Barrel line down");
  assert.equal(localize("es", "Shift handoff for Route 9"), "Entrega de turno de Route 9");
  assert.equal(localize("en", "Check in at Route 9"), "Check in at Route 9");
  assert.equal(localize("es", "Something a person typed."), "Something a person typed.");
});

test("every fixed sentence in a notification has a Spanish version", () => {
  // Bodies and titles that are plain string literals in notify(...) calls.
  const dir = new URL("../", import.meta.url);
  const missing = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".mjs"))) {
    const src = readFileSync(new URL(file, dir), "utf8");
    for (const m of src.matchAll(/notify\([^;]*?\{[^;]*?\}/gs)) {
      for (const lit of m[0].matchAll(/(?:title|body): "([^"]+)"\s*[,}]/g)) {
        if (localize("es", lit[1]) === lit[1]) missing.push(file + ": " + lit[1]);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test("starter checklists have Spanish for every name and question", () => {
  const missing = [];
  for (const c of STARTER_CHECKLISTS) for (const text of [c.name, ...c.items.map((i) => i.text)]) if (!es[text]) missing.push(text);
  assert.deepEqual(missing, []);
});

test("a Spanish-speaking worker gets the notification in Spanish, an English one in English", async () => {
  const env = { DB: createD1(), ASSETS: { fetch: async () => new Response("asset") }, WEATHER: "off" };
  const call = async (method, path, token, body) => {
    const r = await worker.fetch(new Request("https://app.test/api/v1" + path, { method, headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
    return r.json();
  };
  const person = async (name, language) => { const r = await call("POST", "/auth/register", null, { name, email: name.toLowerCase().replace(/\s/g, ".") + "@example.test", password: "correct horse battery", acceptTerms: true, language }); return { token: r.token, id: r.user.id }; };
  const admin = await person("Ana Admin", "en");
  await call("POST", "/companies", admin.token, { name: "Ana Paving" });
  const code = (await call("GET", "/company", admin.token)).company.joinCode;
  const rosa = await person("Rosa Ruiz", "es");
  const ed = await person("Ed Evans", "en");
  for (const w of [rosa, ed]) await call("POST", "/companies/join", w.token, { code });
  const site = (await call("POST", "/jobsites", admin.token, { name: "Route 9", latitude: 40.1, longitude: -83.2 })).jobsite;
  await call("POST", "/crews", admin.token, { name: "Deck", jobsiteId: site.id, foremanUserId: admin.id, memberIds: [rosa.id, ed.id] });
  const titles = Object.fromEntries(env.DB.raw.prepare("SELECT user_id, title FROM notifications WHERE kind = 'crew.assigned'").all().map((r) => [r.user_id, r.title]));
  assert.equal(titles[rosa.id], "Lo agregaron a Deck");
  assert.equal(titles[ed.id], "You were added to Deck");
});
