// Runs the JORDAN Worker on plain Node for browser tests: the same code as
// production, with an in-memory database and file store. No Cloudflare
// account needed. Usage: node e2e/serve.mjs [port]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../apps/worksite-link/backend/worker.mjs";
import { createD1 } from "../apps/worksite-link/backend/test/d1-shim.mjs";
import { createR2 } from "../apps/worksite-link/backend/test/r2-shim.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.argv[2] || process.env.PORT || 8788);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ico": "image/x-icon", ".txt": "text/plain" };

const assets = {
  async fetch(request) {
    const path = normalize(decodeURIComponent(new URL(request.url).pathname)).replace(/^(\.\.[/\\])+/, "");
    if (path.split(/[/\\]/).some((p) => p.startsWith(".") && p.length > 1)) return new Response("Not found", { status: 404 });
    for (const candidate of [path, path.endsWith("/") ? path + "index.html" : null].filter(Boolean)) {
      try {
        const body = await readFile(join(root, candidate));
        return new Response(body, { headers: { "Content-Type": TYPES[extname(candidate)] ?? "application/octet-stream" } });
      } catch {}
    }
    return new Response("Not found", { status: 404 });
  },
};

const env = {
  DB: createD1(), FILES: createR2(), ASSETS: assets, WEATHER: "off",
  MFA_KEY: Buffer.alloc(32, 7).toString("base64"),
  PLATFORM_STAFF_EMAILS: "staff@example.test",
};

createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const request = new Request("http://127.0.0.1:" + port + req.url, {
    method: req.method, headers: Object.entries(req.headers).filter(([, v]) => typeof v === "string"),
    body: ["GET", "HEAD"].includes(req.method) ? undefined : body,
  });
  try {
    const response = await worker.fetch(request, env, { waitUntil() {} });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end(String(error.stack ?? error));
  }
}).listen(port, "127.0.0.1", () => console.log("JORDAN test server on http://127.0.0.1:" + port));
