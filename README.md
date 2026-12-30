# AI Video Studio

A starter **AI video generation app** built as one system with two switchable engines:

- 🖥️ **Local engine** — [ComfyUI](https://github.com/comfyanonymous/ComfyUI) running open video models
  (Wan 2.2, LTX-Video, HunyuanVideo, CogVideoX) on your own PC. Free per clip, private, offline.
- ☁️ **Cloud engine** — hosted APIs (Replicate, Runway, Luma, Pika). No GPU needed, shareable
  with anyone, pay per generation.

> **Honest status:** this is a working prototype of the studio — prompt composer, prompt
> enhancement, engine/model switching, generation settings, animated preview, saved gallery,
> and copy-ready job payloads. **The render itself is simulated** until you connect ComfyUI
> locally or add a cloud API key. The exact spots to wire the real engines are marked
> `TODO` in [`server.js`](server.js).

## Architecture

```
┌─────────────────────────────┐
│  Browser app (this repo)    │
│  index.html · styles.css    │
│  app.js                     │
│  prompt → settings → job    │
└──────────────┬──────────────┘
               │ POST /api/generate
┌──────────────▼──────────────┐
│  Backend (server.js)        │
│  Node.js stdlib only,       │
│  zero dependencies          │
└──────┬───────────────┬──────┘
       │               │
┌──────▼──────┐ ┌──────▼───────────────┐
│ Local       │ │ Cloud                │
│ ComfyUI     │ │ Replicate / Runway / │
│ 127.0.0.1   │ │ Luma / Pika APIs     │
│ :8188       │ │ (key from .env)      │
│ Wan 2.2 etc │ │                      │
└─────────────┘ └──────────────────────┘
```

The app stays the same whichever engine renders — a job is just a JSON payload
(prompt, model, aspect ratio, duration, camera motion, style, steps, CFG, seed),
and the backend routes it to the chosen engine.

## Run it

No build step, no dependencies to install.

**Option A — with the backend (recommended):**

```bash
node server.js
# open http://127.0.0.1:3000
```

**Option B — front-end only:**

Open `index.html` directly in a browser. Everything works except the backend
calls, which fall back to in-browser simulation.

Requires Node.js 18+ for Option A (only for the built-in `fetch` you'll use
when wiring the real engines; the prototype itself runs on older Node too).

## Connect the local engine (ComfyUI)

1. Install [ComfyUI](https://github.com/comfyanonymous/ComfyUI) and confirm it
   opens at <http://127.0.0.1:8188>.
2. Download a first video model. Rough VRAM guide:
   - **Wan 2.2 5B** — best first model; fits about 8 GB VRAM with ComfyUI offloading (slow).
   - **LTX** — fast, but recent versions need a large GPU.
   - **Wan 2.2** — best open quality; ~16–24 GB VRAM ideal, quantized builds run on less (slower).
   - **HunyuanVideo** — strong motion, heavy; ~24 GB+ VRAM territory.
   - **CogVideoX** — smaller models, good for learning the pipeline.
3. Generate one clip by hand inside ComfyUI. When it looks right, export the
   workflow in **API format** (Settings → enable Dev mode → "Save (API Format)").
4. In `server.js`, follow the `TODO(local engine)` block: load the workflow
   JSON, inject the job's prompt/seed/steps/CFG/resolution into its nodes,
   `POST` it to `${COMFYUI_URL}/prompt`, poll `/history/<prompt_id>`, and
   download the finished video from `/view`.
5. If ComfyUI runs somewhere other than the default, set `COMFYUI_URL` in `.env`.

## Connect a cloud engine

1. Copy the example env file and fill in the key(s) you have:

   ```bash
   cp .env.example .env
   ```

   ```ini
   REPLICATE_API_TOKEN=your-token-here
   RUNWAY_API_KEY=
   LUMA_API_KEY=
   PIKA_API_KEY=
   COMFYUI_URL=http://127.0.0.1:8188
   ```

   [Replicate](https://replicate.com) is the easiest start — many video models
   behind one API. Expect roughly ₹20–100+ per short clip depending on model
   and length; check current pricing before wiring a key in.
2. In `server.js`, follow the `TODO(cloud engine)` block to forward the job
   payload to the provider and poll for the result.
3. **Never commit `.env`** — it's already in `.gitignore`. Keys live only in
   the backend's environment and are never sent to the browser.

## What's in the prototype

- Prompt composer with example prompts and one-click prompt enhancement
  (template-based for now; swap in a real LLM call via the backend later)
- Engine switch: Local (ComfyUI models) / Cloud (API providers), with
  VRAM and cost notes per model
- Settings: aspect ratio (16:9, 9:16, 1:1, 4:3), duration, camera motion,
  style, steps, CFG, seed
- Simulated generation with progress, an animated canvas preview that follows
  the chosen camera motion, poster-frame download
- Gallery saved in `localStorage`, with favorites, re-preview and delete
- The exact job payload for every generation, viewable and copyable as JSON
- Engine guide and a 9-step build roadmap checklist that remembers progress
- Backend stub: `GET /api/health`, `POST /api/generate` (returns the queued
  job; clearly marked TODOs for both real engines)

## Roadmap

- [ ] Check hardware (GPU model, VRAM, RAM) and pick a realistic first local model
- [ ] Install ComfyUI; confirm it serves at `http://127.0.0.1:8188`
- [ ] Download a first model (Wan 2.2 5B); generate one clip by hand
- [ ] Export the working ComfyUI workflow in API format
- [ ] Connect the app to ComfyUI (`TODO(local engine)` in `server.js`)
- [ ] Add a cloud fallback (Replicate token in `.env`, `TODO(cloud engine)`)
- [ ] Add the special feature that makes it yours (e.g. Malayalam prompts, product ads, reels maker)
- [ ] Polish: accounts, generation limits/credits, error handling, mobile layout
- [ ] Deploy the backend and share it

## Project layout

```
ai-video-app/
├── index.html      # studio UI
├── styles.css      # styles (no framework)
├── app.js          # composer, preview, gallery, roadmap
├── server.js       # zero-dependency Node backend + engine TODOs
├── package.json    # npm start → node server.js
├── .env.example    # copy to .env and fill in keys (never commit .env)
├── .gitignore
├── LICENSE         # MIT
└── README.md
```

## License

MIT — see [LICENSE](LICENSE).
