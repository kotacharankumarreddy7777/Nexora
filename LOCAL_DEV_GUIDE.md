# NEXORA — Local Development Guide (Windows)

All paths below are exact. Project root:
C:\Users\ASUS\Desktop\NEXORA_Development_Workspace_Complete_Starter\NEXORA_Development_Workspace

Prerequisites verified on this machine: Node v24.18.0, npm 11.16.0, Python 3.12.10 (use py -3.12, NOT the default 3.14), Git 2.56.

## 1) Backend (PowerShell window 1)
cd "C:\Users\ASUS\Desktop\NEXORA_Development_Workspace_Complete_Starter\NEXORA_Development_Workspace\backend"
.\.venv\Scripts\Activate.ps1
python -m uvicorn app.main:app --port 8000 --reload
Check:  http://127.0.0.1:8000/health   ->  {"status":"ok","service":"md1106-workspace-api"}
API docs: http://127.0.0.1:8000/docs
First run only (already done): py -3.12 -m venv .venv ; .\.venv\Scripts\python.exe -m pip install -r requirements.txt

## 2) Frontend (PowerShell window 2)
cd "C:\Users\ASUS\Desktop\NEXORA_Development_Workspace_Complete_Starter\NEXORA_Development_Workspace\frontend"
npm run dev
Open:  http://localhost:5173/
The dev server proxies /api/* to the backend on port 8000 (see vite.config.ts), so no CORS setup is needed in development.
Optional override: copy frontend\.env.example to frontend\.env.local and set VITE_API_URL.

## 3) Local Agent (PowerShell window 3, optional)
cd "C:\Users\ASUS\Desktop\NEXORA_Development_Workspace_Complete_Starter\NEXORA_Development_Workspace\local-agent"
Copy-Item .env.example .env   ;  notepad .env   (set a long AGENT_TOKEN)
npm run dev
Health: http://127.0.0.1:4317/health

## Stop everything
Press Ctrl+C in each PowerShell window.

## Environment variables
backend\.env.example     -> DATABASE_URL (default sqlite:///./workspace.db)
frontend\.env.example   -> VITE_API_URL (optional override; empty .env created so Vite proxy is used)
local-agent\.env.example -> AGENT_TOKEN, AGENT_PORT (4317)

## What was fixed in Prompt 2 (no dependency upgrades)
- frontend/src/App.tsx: unescaped literal \" and \n sequences that broke the build; fixed nav icon type to React.ElementType.
- frontend/src/vite-env.d.ts: added (fixes import.meta.env type error).
- frontend/package.json: dev script now "vite" (localhost only, was --host 0.0.0.0); lockfile generated.
- frontend/vite.config.ts: added /api dev proxy to http://127.0.0.1:8000.
- frontend/src/api/client.ts: typed API client (health/projects/tasks) ready for wiring; UI still uses localStorage.
- backend/app/database.py: DATABASE_URL now read from environment.
- backend/app/main.py: added GET /api/health alias so the proxy path works.
- local-agent/package.json: @types/express pinned to ^4.17.21 (was ^5.0.0 vs express 4).
- local-agent/src/index.ts: annotated two implicit-any parameters.
- .gitignore added at project root.

## Verified results
Frontend production build: PASS (dist/index.html 0.54 kB, JS 220.68 kB / gzip 69.32 kB, CSS 15.03 kB)
Frontend typecheck: PASS (0 errors) | Local-agent typecheck: PASS (0 errors)
Backend py_compile: PASS | Health: {"status":"ok"} | Tables: projects, tasks (SQLite auto-created)
Proxy: GET http://localhost:5173/api/health and /api/projects -> 200 via Vite proxy
Tests: none exist in this project (no test script/runner) — use build + typecheck + health checks above.

## Remaining problems (see audit report)
Frontend UI still reads/writes localStorage, not the API (wire src/api/client.ts next).
PWA manifest has no icons -> not installable yet. No Git repo initialized. Python must stay on 3.12.
