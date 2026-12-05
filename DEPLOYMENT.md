# NEXORA — Deployment Instructions

## Option A — Docker Compose (recommended, one command)
Prerequisite: Docker Desktop running.
    cd "C:\Users\ASUS\Desktop\NEXORA_Development_Workspace_Complete_Starter\NEXORA_Development_Workspace"
    docker compose up --build
Open http://localhost:8080 — nginx serves the PWA and proxies /api/* to the
backend container. Data persists in the `backend-data` volume.
Stop: docker compose down   (add -v to wipe the volume — destructive!)

## Option B — Local services (development on this PC)
Backend:  cd backend → .\.venv\Scripts\Activate.ps1 → python -m uvicorn app.main:app --port 8000
Frontend: cd frontend → npm install → npm run dev   (http://localhost:5173)
Agent:    cd local-agent → copy .env.example .env (set AGENT_PAIRING_CODE) → npm run dev
Production preview: frontend → npm run build → npm run preview (http://localhost:4173)

## Option C — HTTPS reverse proxy (real users)
Put the built frontend behind TLS (Caddy/nginx/Cloudflare). Requirements:
serve /sw.js as text/javascript with no-cache, /manifest.webmanifest as
application/manifest+json, and proxy /api/* to the backend. See PWA_GUIDE.md
for a ready Caddyfile. Service workers + install prompts require HTTPS
(localhost excepted).

## Environment variables
Copy .env.production.example to .env and fill values. Secrets live ONLY in:
- backend env (DATABASE_URL)
- local-agent/.env (pairing code, GITHUB_TOKEN, VERCEL_TOKEN,
  RENDER_API_KEY, AI keys) — the agent runs on the developer PC only.
Never commit .env; it is gitignored. Rotate tokens by editing .env and
restarting the owning service.

## Database backup & restore
- UI: Code Workspace → Database centre → Backups (create/restore, with a
  safety copy of the live DB kept before every restore).
- Manual: copy backend\workspace.db to a safe folder before upgrades, then
  python -m app.migrate after pulling new code. Backups land in
  .md1106-backups\ next to the agent (gitignored).

## Updates
git pull → backend: pip install -r requirements.txt → python -m app.migrate
→ restart backend. Frontend: npm install → npm run build. Existing PWA
clients get the "Update available" prompt (service-worker controlled).
