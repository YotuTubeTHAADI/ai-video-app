/*
 * AI Video Studio — front-end prototype.
 *
 * What is real here: the full composer UI, prompt enhancement (template-based
 * for now), job payload construction, gallery + roadmap persistence.
 * What is simulated: the render itself. The preview is an animated canvas
 * stand-in until a real engine is connected:
 *   - Local: ComfyUI running on your PC (default http://127.0.0.1:8188)
 *   - Cloud: Replicate / Runway / Luma / Pika via the backend in server.js
 * See README.md for how to wire either engine in.
 */
"use strict";

/* ------------------------------------------------------------------ data */

const MODELS = {
  local: [
    { id: "wan-2.2", label: "Wan 2.2 (ComfyUI)", note: "Best open quality. ~16–24 GB VRAM ideal; quantized builds run on less, slower." },
    { id: "ltx-video", label: "LTX (ComfyUI)", note: "Fast, but recent versions need a large GPU. Check the VRAM requirement first." },
    { id: "hunyuan-video", label: "HunyuanVideo (ComfyUI)", note: "Strong motion, heavy model. ~24 GB+ VRAM territory." },
    { id: "cogvideox", label: "CogVideoX (ComfyUI)", note: "Smaller models, great for learning the pipeline end to end." },
  ],
  cloud: [
    { id: "replicate", label: "Replicate", note: "Many video models behind one API. Easiest cloud start; pay per generation." },
    { id: "runway", label: "Runway", note: "Polished quality and camera controls. Pay per generation." },
    { id: "luma", label: "Luma", note: "Strong realism and image-to-video. Pay per generation." },
    { id: "pika", label: "Pika", note: "Fun effects, social-first clips. Pay per generation." },
  ],
};

const PROMPT_IDEAS = [
  "A silver sports car drifting through a neon-lit Tokyo street at night",
  "Waves crashing on a Kerala beach at golden hour, drone shot",
  "A robot learning to dance in a cozy workshop",
  "Mist rolling over green hills at sunrise, timelapse",
];

const NEGATIVE_PROMPT =
  "blurry, low quality, distorted hands, extra fingers, watermark, text artifacts, flickering, morphing faces";

const ROADMAP = [
  ["Check your hardware", "Note your GPU model, VRAM and RAM — that decides which local model is realistic."],
  ["Install ComfyUI", "Clone ComfyUI, install dependencies, confirm it opens at http://127.0.0.1:8188."],
  ["Download a first model", "Start with Wan 2.2 5B; generate one clip by hand in ComfyUI."],
  ["Save a working workflow", "Export the ComfyUI workflow JSON that produced a good clip — the app will reuse it."],
  ["Connect the app to ComfyUI", "Replace the simulated render with a POST to ComfyUI's /prompt endpoint (see server.js TODO)."],
  ["Add a cloud fallback", "Create a Replicate account, put the token in .env, wire POST /api/generate to it."],
  ["Add your special feature", "The twist that makes it yours — e.g. Malayalam prompts, product ads, reels maker."],
  ["Polish the product", "Accounts, generation limits/credits, error handling, mobile layout."],
  ["Ship it", "Deploy the backend, share the link, watch real users break it, iterate."],
];

const LS = {
  gallery: "aivideo.gallery.v1",
  roadmap: "aivideo.roadmap.v1",
  settings: "aivideo.settings.v1",
};

/* ------------------------------------------------------------- dom helpers */

const $ = (id) => document.getElementById(id);
const els = {
  prompt: $("prompt"),
  ideas: $("prompt-ideas"),
  enhanceBtn: $("enhance-btn"),
  enhancedBox: $("enhanced-box"),
  enhancedText: $("enhanced-text"),
  negativeText: $("negative-text"),
  useEnhancedBtn: $("use-enhanced-btn"),
  model: $("model"),
  modelNote: $("model-note"),
  aspect: $("aspect"),
  duration: $("duration"),
  camera: $("camera"),
  style: $("style"),
  seed: $("seed"),
  steps: $("steps"),
  stepsOut: $("steps-out"),
  cfg: $("cfg"),
  cfgOut: $("cfg-out"),
  localSettings: $("local-settings"),
  cloudSettings: $("cloud-settings"),
  comfyUrl: $("comfy-url"),
  generateBtn: $("generate-btn"),
  serverStatus: $("server-status"),
  stageFrame: $("stage-frame"),
  canvas: $("preview-canvas"),
  stageEmpty: $("stage-empty"),
  stageProgress: $("stage-progress"),
  progressBar: $("progress-bar"),
  progressLabel: $("progress-label"),
  jobMeta: $("job-meta"),
  playBtn: $("play-btn"),
  timecode: $("timecode"),
  downloadPosterBtn: $("download-poster-btn"),
  payloadView: $("payload-view"),
  copyPayloadBtn: $("copy-payload-btn"),
  galleryGrid: $("gallery-grid"),
  favoritesOnly: $("favorites-only"),
  clearGalleryBtn: $("clear-gallery-btn"),
  roadmap: $("roadmap"),
  roadmapCount: $("roadmap-count"),
};

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    /* storage full / unavailable — prototype keeps working in-memory */
    return false;
  }
}

/* ------------------------------------------------------------------ state */

let gallery = loadJSON(LS.gallery, []);
let roadmapDone = loadJSON(LS.roadmap, []);
let currentJob = null;
let enhancedPrompt = "";
let animating = false;
let animStart = 0;
let pausedAt = null;

/* ------------------------------------------------------- prompt enhancing */
/* Template-based for the prototype. TODO: swap for a real LLM call via the
 * backend (never put an LLM API key in the browser). */

const STYLE_PHRASES = {
  cinematic: "cinematic lighting, shallow depth of field, film grain, anamorphic look",
  photoreal: "photorealistic, ultra-detailed, natural lighting, sharp focus",
  anime: "anime style, vibrant colours, clean line art, expressive motion",
  "3d-render": "polished 3D render, soft studio lighting, smooth materials",
  "retro-film": "retro film look, warm tones, slight grain, nostalgic colour grade",
};
const CAMERA_PHRASES = {
  static: "locked-off static shot",
  "push-in": "slow cinematic push-in",
  "pan-left": "smooth pan to the left",
  "pan-right": "smooth pan to the right",
  orbit: "slow orbit around the subject",
  handheld: "subtle handheld camera movement",
};

function enhancePrompt(raw, style, camera) {
  const base = raw.trim().replace(/\s+/g, " ").replace(/\.+$/, "");
  if (!base) return "";
  const capitalised = base.charAt(0).toUpperCase() + base.slice(1);
  return `${capitalised}. ${STYLE_PHRASES[style] || STYLE_PHRASES.cinematic}, ` +
    `${CAMERA_PHRASES[camera] || CAMERA_PHRASES["push-in"]}, ` +
    `rich detail, coherent motion, high quality, ${els.duration.value}-second clip.`;
}

/* ------------------------------------------------------------ job payload */

function currentEngine() {
  return document.querySelector('input[name="engine"]:checked').value;
}

function resolutionFor(aspect) {
  return {
    "16:9": { width: 1280, height: 720 },
    "9:16": { width: 720, height: 1280 },
    "1:1": { width: 960, height: 960 },
    "4:3": { width: 1152, height: 864 },
  }[aspect] || { width: 1280, height: 720 };
}

function buildJob() {
  const engine = currentEngine();
  const seedInput = els.seed.value.trim();
  const seed = seedInput === "" ? Math.floor(Math.random() * 2 ** 31) : Number(seedInput);
  const prompt = els.prompt.value.trim();
  const job = {
    id: `job-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    status: "queued",
    engine,
    model: els.model.value,
    prompt,
    /* If "Use this" already put an enhanced prompt in the box, don't enhance it again. */
    enhancedPrompt: /\d+-second clip\.$/.test(prompt)
      ? prompt.replace(/\d+-second clip\.$/, `${els.duration.value}-second clip.`)
      : enhancePrompt(prompt, els.style.value, els.camera.value),
    negativePrompt: NEGATIVE_PROMPT,
    aspectRatio: els.aspect.value,
    resolution: resolutionFor(els.aspect.value),
    durationSeconds: Number(els.duration.value),
    fps: 24,
    cameraMotion: els.camera.value,
    style: els.style.value,
    steps: Number(els.steps.value),
    cfg: Number(els.cfg.value),
    seed,
  };
  job.payload = engine === "local" ? comfyPayload(job) : cloudPayload(job);
  return job;
}

/* Shape of what will be POSTed to ComfyUI's /prompt endpoint. The workflow
 * graph itself is exported from ComfyUI once a real workflow exists. */
function comfyPayload(job) {
  return {
    target: `${els.comfyUrl.value.replace(/\/$/, "")}/prompt`,
    note: "TODO: replace `workflow` with the API-format graph exported from ComfyUI; inject prompt/seed/steps/cfg into its nodes.",
    workflow: null,
    inputs: {
      model: job.model,
      positive_prompt: job.enhancedPrompt,
      negative_prompt: job.negativePrompt,
      width: job.resolution.width,
      height: job.resolution.height,
      frames: job.durationSeconds * job.fps,
      fps: job.fps,
      steps: job.steps,
      cfg: job.cfg,
      seed: job.seed,
    },
  };
}

/* Shape of what the backend will forward to the cloud provider. Keys stay
 * server-side in .env — they are never part of this payload. */
function cloudPayload(job) {
  return {
    target: "/api/generate",
    provider: job.model,
    note: "TODO: backend forwards this to the provider API using the key from .env.",
    input: {
      prompt: job.enhancedPrompt,
      negative_prompt: job.negativePrompt,
      aspect_ratio: job.aspectRatio,
      duration: job.durationSeconds,
      camera_motion: job.cameraMotion,
      seed: job.seed,
    },
  };
}

/* --------------------------------------------------------- canvas preview */
/* Animated stand-in for the real render: a seeded procedural scene with the
 * chosen camera motion, so the studio flow can be tested end to end. */

function seededRandom(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function paletteFor(prompt) {
  const p = prompt.toLowerCase();
  if (/night|neon|tokyo|city|cyber/.test(p)) return { sky: ["#0b1030", "#3b1d6e", "#ff2e88"], ground: "#0a0a18", glow: "#ffd166" };
  if (/beach|ocean|sea|wave|kerala|sunset|golden/.test(p)) return { sky: ["#2b4c7e", "#e8845c", "#ffd9a0"], ground: "#14424e", glow: "#fff3b0" };
  if (/forest|hill|mist|mountain|green|sunrise/.test(p)) return { sky: ["#274156", "#7fb069", "#e8f3d8"], ground: "#1d3524", glow: "#fff8d6" };
  if (/space|star|galaxy|planet/.test(p)) return { sky: ["#050510", "#1b1b4b", "#5f4bb6"], ground: "#0d0d24", glow: "#cfe8ff" };
  return { sky: ["#1c2a4a", "#4a6fa5", "#c9d6ea"], ground: "#16202e", glow: "#ffe9b8" };
}

function drawScene(ctx, w, h, t, job) {
  const rand = seededRandom(job.seed);
  const pal = paletteFor(job.prompt);
  const stars = Array.from({ length: 90 }, () => [rand(), rand() * 0.6, rand()]);
  const ridges = [0.55, 0.68, 0.8].map((base) =>
    Array.from({ length: 9 }, (_, i) => [i / 8, base - rand() * 0.16])
  );
  const particles = Array.from({ length: 40 }, () => [rand(), rand(), 0.5 + rand()]);

  ctx.save();
  /* camera motion */
  const cx = w / 2, cy = h / 2;
  ctx.translate(cx, cy);
  if (job.cameraMotion === "push-in") { const s = 1 + t * 0.18; ctx.scale(s, s); }
  if (job.cameraMotion === "orbit") { const s = 1.08; ctx.scale(s, s); ctx.translate(Math.sin(t * Math.PI * 2) * w * 0.03, 0); }
  if (job.cameraMotion === "pan-left") ctx.translate((0.5 - t) * w * 0.08, 0);
  if (job.cameraMotion === "pan-right") ctx.translate((t - 0.5) * w * 0.08, 0);
  if (job.cameraMotion === "handheld") ctx.translate(Math.sin(t * 40) * 3, Math.cos(t * 34) * 3);
  ctx.translate(-cx, -cy);

  /* sky */
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, pal.sky[0]);
  sky.addColorStop(0.6, pal.sky[1]);
  sky.addColorStop(1, pal.sky[2]);
  ctx.fillStyle = sky;
  ctx.fillRect(-w * 0.15, -h * 0.15, w * 1.3, h * 1.3);

  /* stars / sparkle */
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  for (const [x, y, r] of stars) {
    ctx.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(t * 6 + r * 9));
    ctx.beginPath();
    ctx.arc(x * w, y * h, 1 + r * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  /* sun / moon with glow, drifting slowly */
  const sunX = w * (0.68 + Math.sin(t * Math.PI * 2) * 0.02);
  const sunY = h * 0.34;
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, h * 0.45);
  glow.addColorStop(0, pal.glow);
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.fillStyle = pal.glow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, h * 0.07, 0, Math.PI * 2);
  ctx.fill();

  /* layered ridges */
  ridges.forEach((points, layer) => {
    ctx.fillStyle = layer === ridges.length - 1 ? pal.ground : `rgba(10,14,24,${0.35 + layer * 0.22})`;
    ctx.beginPath();
    ctx.moveTo(-w * 0.15, h * 1.15);
    for (const [x, y] of points) ctx.lineTo(x * w * 1.3 - w * 0.15, y * h);
    ctx.lineTo(w * 1.15, h * 1.15);
    ctx.closePath();
    ctx.fill();
  });

  /* drifting particles (rain / dust / embers depending on palette) */
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  for (const [x, y, speed] of particles) {
    const py = ((y + t * 0.25 * speed) % 1) * h;
    const px = ((x + t * 0.05 * speed) % 1) * w;
    ctx.beginPath();
    ctx.arc(px, py, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  /* letterbox hint + prototype watermark */
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(10, h - 34, 218, 24);
  ctx.fillStyle = "#fff";
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.fillText("SIMULATED PREVIEW", 20, h - 18);
}

function formatTime(seconds) {
  const m = String(Math.floor(seconds / 60)).padStart(2, "0");
  const s = (seconds % 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
}

function startPreview(job) {
  currentJob = job;
  els.stageEmpty.classList.add("hidden");
  els.playBtn.disabled = false;
  els.downloadPosterBtn.disabled = false;
  els.playBtn.textContent = "⏸ Pause";
  pausedAt = null;
  animStart = performance.now();
  if (!animating) {
    animating = true;
    requestAnimationFrame(tickPreview);
  }
}

function tickPreview(now) {
  if (!currentJob) { animating = false; return; }
  const durationMs = currentJob.durationSeconds * 1000;
  const elapsed = pausedAt !== null ? pausedAt : (now - animStart) % durationMs;
  const t = elapsed / durationMs;
  const { width, height } = els.canvas;
  drawScene(els.canvas.getContext("2d"), width, height, t, currentJob);
  els.timecode.textContent = `${formatTime(elapsed / 1000)} / ${formatTime(currentJob.durationSeconds)}`;
  if (pausedAt === null) requestAnimationFrame(tickPreview);
  else animating = false;
}

function posterDataUrl(job) {
  const off = document.createElement("canvas");
  const scale = 640 / job.resolution.width;
  off.width = 640;
  off.height = Math.round(job.resolution.height * scale);
  drawScene(off.getContext("2d"), off.width, off.height, 0.35, job);
  return off.toDataURL("image/jpeg", 0.82);
}

/* -------------------------------------------------------------- generation */

const PROGRESS_STEPS = [
  [0.05, "Queued…"],
  [0.2, "Loading model…"],
  [0.45, "Diffusing frames…"],
  [0.75, "Upscaling & smoothing motion…"],
  [0.92, "Encoding video…"],
  [1, "Done (simulated)"],
];

async function submitToBackend(job) {
  /* When served by server.js this returns the queued-job stub response.
   * When opened as a file:// page it simply fails and we simulate locally. */
  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(job),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function generate() {
  const prompt = els.prompt.value.trim();
  if (!prompt) {
    els.prompt.focus();
    els.prompt.placeholder = "Describe your video first — e.g. a drone shot over misty hills at sunrise";
    return;
  }

  const job = buildJob();
  els.generateBtn.disabled = true;
  els.generateBtn.textContent = "Generating…";
  els.stageEmpty.classList.add("hidden");
  els.stageProgress.classList.remove("hidden");
  setStageAspect(job.aspectRatio);
  els.jobMeta.textContent = `${job.id} · ${job.engine} · ${job.model}`;
  showPayload(job);

  const backendReply = await submitToBackend(job);

  /* Simulated render progress (~3.2s). TODO: replace with real polling of
   * ComfyUI /history or the cloud provider's job status. */
  const started = performance.now();
  const totalMs = 3200;
  await new Promise((resolve) => {
    const step = (now) => {
      const p = Math.min(1, (now - started) / totalMs);
      els.progressBar.style.width = `${Math.round(p * 100)}%`;
      const label = [...PROGRESS_STEPS].reverse().find(([at]) => p >= at);
      els.progressLabel.textContent = label ? label[1] : "Queued…";
      if (p < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });

  job.status = "simulated-complete";
  job.backend = backendReply
    ? { queued: true, message: backendReply.message }
    : { queued: false, message: "No backend reached (file:// mode) — simulated in browser." };
  job.poster = posterDataUrl(job);
  job.favorite = false;

  gallery.unshift(job);
  if (!saveJSON(LS.gallery, gallery)) {
    els.jobMeta.textContent = "Could not save the gallery: delete some items. This job will be lost on reload.";
  }
  renderGallery();
  showPayload(job);
  startPreview(job);

  els.stageProgress.classList.add("hidden");
  els.progressBar.style.width = "0%";
  els.generateBtn.disabled = false;
  els.generateBtn.textContent = "Generate video";
}

function setStageAspect(aspect) {
  els.stageFrame.className = `stage-frame ratio-${aspect.replace(":", "-")}`;
  const res = resolutionFor(aspect);
  els.canvas.width = res.width;
  els.canvas.height = res.height;
}

function showPayload(job) {
  const { poster, ...rest } = job; /* poster data URL would flood the view */
  els.payloadView.textContent = JSON.stringify(rest, null, 2);
  els.copyPayloadBtn.disabled = false;
}

/* ---------------------------------------------------------------- gallery */

function renderGallery() {
  const showFavs = els.favoritesOnly.checked;
  const items = gallery.filter((j) => !showFavs || j.favorite);
  els.galleryGrid.replaceChildren();

  if (items.length === 0) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = showFavs
      ? "No favorites yet — star a job to pin it here."
      : "Nothing here yet — your generated jobs are saved in this browser.";
    els.galleryGrid.append(p);
    return;
  }

  for (const job of items) {
    const card = document.createElement("article");
    card.className = "card";

    const img = document.createElement("img");
    img.src = job.poster || "";
    img.alt = `Poster frame for: ${job.prompt}`;
    card.append(img);

    const body = document.createElement("div");
    body.className = "card-body";

    const promptEl = document.createElement("p");
    promptEl.className = "card-prompt";
    promptEl.textContent = job.prompt;
    promptEl.title = job.prompt;

    const meta = document.createElement("p");
    meta.className = "card-meta";
    meta.textContent =
      `${job.engine === "local" ? "🖥️ Local" : "☁️ Cloud"} · ${job.model} · ` +
      `${job.aspectRatio} · ${job.durationSeconds}s · seed ${job.seed}`;

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const loadBtn = document.createElement("button");
    loadBtn.className = "btn btn-ghost btn-small";
    loadBtn.textContent = "Preview";
    loadBtn.addEventListener("click", () => {
      setStageAspect(job.aspectRatio);
      els.jobMeta.textContent = `${job.id} · ${job.engine} · ${job.model}`;
      showPayload(job);
      startPreview(job);
      els.stageFrame.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    const starBtn = document.createElement("button");
    starBtn.className = "btn btn-ghost btn-small star-btn";
    starBtn.textContent = job.favorite ? "★" : "☆";
    starBtn.setAttribute("aria-pressed", String(Boolean(job.favorite)));
    starBtn.title = "Toggle favorite";
    starBtn.addEventListener("click", () => {
      job.favorite = !job.favorite;
      saveJSON(LS.gallery, gallery);
      renderGallery();
    });

    const delBtn = document.createElement("button");
    delBtn.className = "btn btn-ghost btn-small";
    delBtn.textContent = "Delete";
    delBtn.addEventListener("click", () => {
      gallery = gallery.filter((j) => j.id !== job.id);
      saveJSON(LS.gallery, gallery);
      renderGallery();
    });

    actions.append(loadBtn, starBtn, delBtn);
    body.append(promptEl, meta, actions);
    card.append(body);
    els.galleryGrid.append(card);
  }
}

/* ---------------------------------------------------------------- roadmap */

function renderRoadmap() {
  els.roadmap.replaceChildren();
  ROADMAP.forEach(([title, detail], i) => {
    const li = document.createElement("li");
    if (roadmapDone.includes(i)) li.className = "done";
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = roadmapDone.includes(i);
    box.addEventListener("change", () => {
      roadmapDone = box.checked
        ? [...roadmapDone, i]
        : roadmapDone.filter((n) => n !== i);
      saveJSON(LS.roadmap, roadmapDone);
      renderRoadmap();
    });
    const text = document.createElement("span");
    const strong = document.createElement("strong");
    strong.textContent = `${i + 1}. ${title}`;
    const small = document.createElement("small");
    small.textContent = detail;
    text.append(strong, small);
    label.append(box, text);
    li.append(label);
    els.roadmap.append(li);
  });
  els.roadmapCount.textContent = `— ${roadmapDone.length}/${ROADMAP.length} done`;
}

/* ------------------------------------------------------------------ wiring */

function refreshModels() {
  const engine = currentEngine();
  els.model.replaceChildren(
    ...MODELS[engine].map((m) => {
      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.label;
      return opt;
    })
  );
  els.localSettings.classList.toggle("hidden", engine !== "local");
  els.cloudSettings.classList.toggle("hidden", engine !== "cloud");
  refreshModelNote();
}

function refreshModelNote() {
  const found = MODELS[currentEngine()].find((m) => m.id === els.model.value);
  els.modelNote.textContent = found ? found.note : "";
}

async function checkBackend() {
  try {
    const res = await fetch("/api/health");
    if (!res.ok) throw new Error("not ok");
    const data = await res.json();
    els.serverStatus.textContent = `backend: online · cloud key ${data.cloudKeyConfigured ? "set" : "not set"}`;
    els.serverStatus.classList.add("pill-ok");
  } catch {
    els.serverStatus.textContent = "backend: offline (file mode)";
  }
}

function init() {
  /* settings */
  const settings = loadJSON(LS.settings, {});
  if (settings.comfyUrl) els.comfyUrl.value = settings.comfyUrl;
  els.comfyUrl.addEventListener("change", () => {
    saveJSON(LS.settings, { comfyUrl: els.comfyUrl.value.trim() });
  });

  /* prompt ideas */
  for (const idea of PROMPT_IDEAS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = idea.length > 42 ? `${idea.slice(0, 42)}…` : idea;
    chip.title = idea;
    chip.addEventListener("click", () => { els.prompt.value = idea; els.prompt.focus(); });
    els.ideas.append(chip);
  }

  /* enhance */
  els.enhanceBtn.addEventListener("click", () => {
    enhancedPrompt = enhancePrompt(els.prompt.value, els.style.value, els.camera.value);
    if (!enhancedPrompt) { els.prompt.focus(); return; }
    els.enhancedText.textContent = enhancedPrompt;
    els.negativeText.textContent = NEGATIVE_PROMPT;
    els.enhancedBox.classList.remove("hidden");
  });
  els.useEnhancedBtn.addEventListener("click", () => {
    if (enhancedPrompt) els.prompt.value = enhancedPrompt;
  });

  /* engine + model */
  document.querySelectorAll('input[name="engine"]').forEach((radio) =>
    radio.addEventListener("change", refreshModels)
  );
  els.model.addEventListener("change", refreshModelNote);
  refreshModels();

  /* sliders */
  els.steps.addEventListener("input", () => { els.stepsOut.textContent = els.steps.value; });
  els.cfg.addEventListener("input", () => { els.cfgOut.textContent = Number(els.cfg.value).toFixed(1); });

  /* aspect preview frame follows the selector even before generating */
  els.aspect.addEventListener("change", () => {
    if (!currentJob) setStageAspect(els.aspect.value);
  });

  /* generate + transport */
  els.generateBtn.addEventListener("click", generate);
  els.playBtn.addEventListener("click", () => {
    if (!currentJob) return;
    if (pausedAt === null) {
      pausedAt = (performance.now() - animStart) % (currentJob.durationSeconds * 1000);
      els.playBtn.textContent = "▶ Play";
    } else {
      animStart = performance.now() - pausedAt;
      pausedAt = null;
      els.playBtn.textContent = "⏸ Pause";
      if (!animating) { animating = true; requestAnimationFrame(tickPreview); }
    }
  });
  els.downloadPosterBtn.addEventListener("click", () => {
    if (!currentJob) return;
    const a = document.createElement("a");
    a.href = currentJob.poster || posterDataUrl(currentJob);
    a.download = `${currentJob.id}-poster.jpg`;
    a.click();
  });
  els.copyPayloadBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(els.payloadView.textContent);
      els.copyPayloadBtn.textContent = "Copied ✓";
    } catch {
      els.copyPayloadBtn.textContent = "Copy failed";
    }
    setTimeout(() => { els.copyPayloadBtn.textContent = "Copy JSON"; }, 1600);
  });

  /* gallery */
  els.favoritesOnly.addEventListener("change", renderGallery);
  els.clearGalleryBtn.addEventListener("click", () => {
    gallery = [];
    saveJSON(LS.gallery, gallery);
    renderGallery();
  });
  renderGallery();
  renderRoadmap();
  checkBackend();
}

init();
