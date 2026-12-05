# NEXORA — Developer Documentation

## Repository layout
- frontend/ — React 19 + TypeScript + Vite PWA (Monaco editor, Tailwind-free
  custom glassmorphism CSS ported from the supplied Stitch design).
  src/pages (screens), src/ide (agent client, editor, panels),
  src/api (backend client), src/pwa (offline queue + sync), public/ (manifest, sw.js, icons).
- backend/ — FastAPI + SQLAlchemy + SQLite (app/main.py routes, models.py,
  auth.py PBKDF2 + bearer tokens, database.py, seed.py, migrate.py,
  tests/ pytest suite). Python 3.12 only (pydantic pin).
- local-agent/ — Node 24 + TypeScript + Express on 127.0.0.1:4317.
  src/index.ts (HTTP), security.ts (device pairing), fsx.ts (safe FS),
  process.ts (allow-listed commands), git.ts, github.ts, dotnet.ts,
  languages.ts (toolchains), ai.ts, dbdocker.ts, testdeploy.ts, backup.ts.
- design-reference/ — original Google Stitch HTML exports (read-only reference).
- Docker: backend/Dockerfile, frontend/Dockerfile + nginx.conf, docker-compose.yml.

## Key flows
- PWA -> Vite proxy (dev) or nginx (prod) -> FastAPI :8000 -> SQLite.
- PWA -> agent :4317 (paired device token) -> real disk/CLI/SQLite/psql/docker/AI providers.
- Offline writes queue in localStorage and replay to the backend on reconnect.
- Agent-mode AI: plan -> diffs -> approve -> apply (snapshot first) -> rollback.

## Commands
Frontend: npm run dev | npm run build | npm run preview
Backend:  .\.venv\Scripts\python.exe -m pytest tests -q
          .\.venv\Scripts\python.exe -m app.migrate
Agent:    npm run dev (tsx) | npm run build (tsc)
Docker:   docker compose up --build

## Conventions
- No secrets in source; agent .env holds pairing/provider tokens.
- Destructive actions need explicit confirmation (UI + server guard).
- Every agent action is audited (memory ring + audit.log).
- Types are shared: frontend api/client.ts mirrors backend schemas.
