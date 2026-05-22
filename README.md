# llm-on-demand

An on-demand, self-hosted LLM chat interface. Spin up a GPU pod on RunPod, chat through a private web app, shut it down when done. You control the hardware, the data, and the safety layer.

## What this project does

Most AI services are always-on and expensive. This project flips that: the chat frontend lives on a cheap always-on VPS (via CapRover), but the actual GPU inference runs on a RunPod community cloud pod — only when you need it. You spin it up, use it, spin it down. You pay for minutes of GPU time, not a monthly subscription.

**Goals:**
- **Cost** — RunPod community cloud RTX 3090 runs ~$0.30–0.44/hr. Use it for an hour a day and pay ~$10/month vs. $20+ for a GPT-4 subscription.
- **Privacy** — no third-party logs, no training on your data, no content filtering from an upstream provider.
- **Safety research** — a clean environment to implement and test your own content moderation, filtering, and guardrails against a raw model.

## Architecture

```
┌─────────────────────────────┐        ┌──────────────────────────────┐
│  CapRover VPS (always on)   │        │  RunPod Pod (on demand)       │
│                             │        │                               │
│  React chat UI              │◄──────►│  Ollama + model weights       │
│  Express proxy + auth       │  HTTP  │  RTX 3090 (24 GB VRAM)        │
│  RunPod pod manager         │        │                               │
│  SQLite (chat history)      │        └──────────────────────────────┘
└─────────────────────────────┘
         ▲
         │ HTTPS + JWT auth
         │
      You (browser)
```

The Express backend stores the current RunPod pod endpoint in SQLite. When you hit "Start pod", it calls the RunPod API to provision a GPU pod, waits for it to be ready, and saves the Ollama endpoint URL. The chat UI proxies all inference calls through the Express server — the RunPod pod is never exposed directly to your browser.

## Recommended models for RTX 3090 (24 GB VRAM)

| Model | Quant | VRAM | Best for |
|---|---|---|---|
| `gemma3:27b` | Q4_K_M | ~21 GB | Best all-around, Apache 2.0 |
| `qwen2.5-coder:32b` | Q4_K_M | ~22 GB | Coding tasks |
| `mistral-small:24b` | Q4_K_M | ~13 GB | Speed, leaves context headroom |
| `deepseek-r1:14b` | Q4_K_M | ~8 GB | Reasoning, very fast (56 tok/s) |
| `gemma3:12b` | Q4_K_M | ~8 GB | Lightweight daily driver |

**Recommended default:** `gemma3:27b` at Q4_K_M — best quality that fits comfortably in 24 GB.

Q4_K_M is the sweet spot: 75% less VRAM than FP16 with only ~2–3% quality loss. 70B models require ~40 GB and won't fit on a single 3090.

## Stack

| Layer | Stack |
|-------|-------|
| Backend | Express 5, better-sqlite3 (WAL mode), Server-Sent Events |
| Frontend | Vite 6, React 18, TypeScript, DaisyUI v4, Tailwind CSS v3 |
| Auth | JWT (30-day), bcrypt |
| Pod management | RunPod API + `runpodctl` CLI |
| Inference | Ollama running inside RunPod container |
| Deployment | CapRover via GitHub Actions |
| Containers | Docker multi-stage build → GHCR |

## Project structure

```
.
├── client/                  # Vite + React frontend (pnpm workspace)
│   ├── src/
│   │   ├── components/      # Navbar, AuthWrapper (route guards)
│   │   ├── routes/          # Home, Chat, SignIn, Settings
│   │   ├── services/        # apiClient.ts — typed fetch wrapper
│   │   └── store/           # authStore.ts — Zustand auth + theme state
│   ├── vite.config.ts       # Proxies /api → :8080 in dev
│   └── tailwind.config.js
├── routes/
│   ├── auth.mjs             # Signup, signin, /me
│   ├── pod.mjs              # RunPod start/stop/status endpoints
│   ├── chat.mjs             # Ollama proxy (streams responses via SSE)
│   └── sse.mjs              # Per-user event stream
├── middlewares/
│   ├── requireAuth.mjs
│   └── requireAdmin.mjs
├── scripts/
│   ├── scaffold.sh          # One-time CapRover app setup
│   ├── deploy-tar.sh        # Manual deploy via tarball
│   ├── sync-secrets.sh      # Push .env.local → GitHub Secrets + CapRover
│   ├── env-crypt.sh         # GPG-encrypt .env.local for git storage
│   └── bootstrap.sh         # Decrypt .env.local on a new machine
├── captain-definition       # CapRover build config
├── config/
│   └── admins.json          # Static admin email allowlist
├── .github/workflows/
│   ├── deploy.yml           # Push to master → build → deploy to CapRover
│   └── preview.yml          # Branch previews
├── db.mjs                   # SQLite schema + connection singleton
├── events.mjs               # EventEmitter singleton for SSE
├── index.mjs                # Express server entry point
└── Dockerfile               # Multi-stage: client build → production server
```

## Getting started

### Prerequisites

- Node.js 20+, pnpm 9+
- [CapRover](https://caprover.com) instance on a VPS
- RunPod account + API key
- A GitHub account (for CI and GHCR)

### Local development

```bash
# 1. Clone and install
git clone https://github.com/asyncawaitpromise/llm-on-demand
cd llm-on-demand
pnpm install

# 2. Copy and fill in secrets
cp .env.example .env.local

# 3. Start backend + frontend concurrently
pnpm dev
# Backend:  http://localhost:8080
# Frontend: http://localhost:5173 (proxies /api to :8080)
```

### First deploy

**Option A — CI deploy (recommended)**

```bash
# 1. Create the CapRover app and set env vars
bash scripts/scaffold.sh

# 2. Sync secrets to GitHub and CapRover
bash scripts/sync-secrets.sh

# 3. Push to master — GitHub Actions does the rest
git push origin master
```

**Option B — Manual tar deploy**

```bash
npm install -g caprover
caprover login
bash scripts/deploy-tar.sh
```

## Environment variables

| Variable | Description |
|----------|-------------|
| `JWT_SECRET` | Random string, min 32 chars |
| `PORT` | Server port (default 8080) |
| `RUNPOD_API_KEY` | RunPod API key |
| `RUNPOD_TEMPLATE_ID` | ID of your Ollama pod template on RunPod |
| `RUNPOD_GPU_TYPE_ID` | GPU to request (e.g. `NVIDIA GeForce RTX 3090`) |
| `OLLAMA_MODEL` | Model to load on pod start (e.g. `gemma3:27b`) |
| `CAPROVER_URL` | CapRover dashboard URL |
| `CAPROVER_PASSWORD` | CapRover admin password |
| `CAPROVER_APP` | App name in CapRover |

## How the on-demand flow works

1. You open the app and sign in (JWT auth, personal use — registration can be locked down)
2. Hit **Start Pod** — the backend calls RunPod API to provision an RTX 3090 pod running Ollama
3. The backend polls until the pod is ready and saves the endpoint URL to SQLite
4. You chat — messages are proxied through Express to Ollama, streamed back via SSE
5. Hit **Stop Pod** — the backend terminates the RunPod pod; you stop paying
6. Chat history is stored in SQLite on the VPS so it persists between sessions

## License

MIT
