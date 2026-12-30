/*
 * AI Video Studio — tiny backend, Node.js standard library only.
 *
 * Run:  node server.js        (then open http://127.0.0.1:3000)
 *
 * Endpoints:
 *   GET  /api/health    -> service status (never exposes secret values)
 *   POST /api/generate  -> accepts a job from the front-end, returns it queued
 *
 * Generation is NOT wired up yet. The two TODO blocks in handleGenerate()
 * mark exactly where the real engines plug in:
 *   1. Local:  ComfyUI on this PC (default http://127.0.0.1:8188)
 *   2. Cloud:  Replicate / Runway / Luma / Pika, key from environment only
 *
 * Secrets: copy .env.example to .env and fill it in. .env is gitignored.
 * Keys are read from process.env and are never sent to the browser.
 */
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

/* ------------------------------------------------------------ .env loader */
/* Minimal loader so the project needs zero dependencies. Real environment
 * variables always win over .env values. */
function loadDotEnv(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return; // no .env yet — fine, defaults apply
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (key && !(key in process.env)) process.env[key] = value;
  }
}
loadDotEnv(path.join(__dirname, ".env"));

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const COMFYUI_URL = (process.env.COMFYUI_URL || "http://127.0.0.1:8188").replace(/\/$/, "");

/* Presence only — values are never logged or returned. */
const cloudKeys = {
  replicate: Boolean(process.env.REPLICATE_API_TOKEN),
  runway: Boolean(process.env.RUNWAY_API_KEY),
  luma: Boolean(process.env.LUMA_API_KEY),
  pika: Boolean(process.env.PIKA_API_KEY),
};

/* ------------------------------------------------------------- static web */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

/* Only these files are public. Everything else (including .env) 404s. */
const PUBLIC_FILES = new Set(["index.html", "styles.css", "app.js", "README.md", "LICENSE"]);

function serveStatic(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    return sendJson(res, 400, { error: "bad url" });
  }
  const name = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  if (!PUBLIC_FILES.has(name)) return sendJson(res, 404, { error: "not found" });
  fs.readFile(path.join(__dirname, name), (err, data) => {
    if (err) return sendJson(res, 404, { error: "not found" });
    res.writeHead(200, { "Content-Type": MIME[path.extname(name)] || "application/octet-stream" });
    res.end(data);
  });
}

/* ------------------------------------------------------------------- api */

function sendJson(res, status, body) {
  const text = JSON.stringify(body, null, 2);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(text);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

/* Block other websites from submitting jobs through the user's browser. */
function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // curl and other non-browser clients
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

async function handleGenerate(req, res) {
  if (!isSameOrigin(req)) return sendJson(res, 403, { error: "cross-origin request refused" });
  if (!String(req.headers["content-type"] || "").startsWith("application/json")) {
    return sendJson(res, 415, { error: "Content-Type must be application/json" });
  }
  let job;
  try {
    job = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  if (!job || typeof job.prompt !== "string" || !job.prompt.trim()) {
    return sendJson(res, 400, { error: "job.prompt is required" });
  }
  if (!["local", "cloud"].includes(job.engine)) {
    return sendJson(res, 400, { error: "job.engine must be 'local' or 'cloud'" });
  }

  /*
   * TODO(local engine): send the job to ComfyUI.
   *   1. Export a working workflow from ComfyUI in API format and save it as
   *      workflows/<model>.json in this repo.
   *   2. Load it here, inject job.enhancedPrompt / negativePrompt / seed /
   *      steps / cfg / resolution into the right node inputs.
   *   3. POST it:  fetch(`${COMFYUI_URL}/prompt`, { method: "POST",
   *        headers: { "Content-Type": "application/json" },
   *        body: JSON.stringify({ prompt: workflow }) })
   *   4. Poll `${COMFYUI_URL}/history/<prompt_id>` until outputs appear,
   *      then download the video from `${COMFYUI_URL}/view?filename=...`
   *      into outputs/ and return its URL.
   *
   * TODO(cloud engine): forward the job to the chosen provider.
   *   - Replicate: POST https://api.replicate.com/v1/predictions with
   *     header `Authorization: Bearer ${process.env.REPLICATE_API_TOKEN}`
   *     and { version: "<model version>", input: job.payload.input },
   *     then poll the returned prediction URL until status = succeeded.
   *   - Runway / Luma / Pika: same shape, provider-specific endpoints and
   *     the matching *_API_KEY from the environment.
   *   Never accept keys from the request body or return them in a response.
   */

  return sendJson(res, 202, {
    ok: true,
    status: "queued",
    simulated: true,
    message:
      job.engine === "local"
        ? `Job queued (simulated). Wire ComfyUI at ${COMFYUI_URL} in server.js to render for real.`
        : `Job queued (simulated). Add a ${job.model} API key to .env and wire the provider call in server.js to render for real.`,
    job: {
      id: job.id || null,
      engine: job.engine,
      model: job.model || null,
      prompt: job.prompt,
      enhancedPrompt: job.enhancedPrompt || null,
      aspectRatio: job.aspectRatio || null,
      durationSeconds: job.durationSeconds || null,
      seed: job.seed ?? null,
    },
    engineReady:
      job.engine === "local"
        ? { comfyuiUrl: COMFYUI_URL, note: "not probed in prototype" }
        : { provider: job.model || null, keyConfigured: Boolean(cloudKeys[job.model]) },
  });
}

const server = http.createServer((req, res) => {
  const urlPath = new URL(req.url, "http://localhost").pathname;

  if (req.method === "GET" && urlPath === "/api/health") {
    return sendJson(res, 200, {
      ok: true,
      service: "ai-video-studio",
      simulated: true,
      comfyuiUrl: COMFYUI_URL,
      cloudKeyConfigured: Object.values(cloudKeys).some(Boolean),
      cloudKeys, // booleans only, never values
    });
  }
  if (req.method === "POST" && urlPath === "/api/generate") {
    handleGenerate(req, res).catch((err) => {
      console.error("generate failed:", err);
      if (!res.headersSent) sendJson(res, 500, { error: "internal error" });
    });
    return;
  }
  if (req.method === "GET") return serveStatic(req, res);
  return sendJson(res, 405, { error: "method not allowed" });
});

server.listen(PORT, HOST, () => {
  console.log(`AI Video Studio running at http://${HOST}:${PORT}`);
  console.log(`ComfyUI endpoint (local engine): ${COMFYUI_URL}`);
  console.log(
    "Cloud keys configured:",
    Object.entries(cloudKeys).filter(([, v]) => v).map(([k]) => k).join(", ") || "none yet (see .env.example)"
  );
});
