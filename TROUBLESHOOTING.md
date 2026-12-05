# NEXORA — Troubleshooting Guide

| Symptom | Likely cause | Fix |
|---|---|---|
| Frontend blank, console shows worker errors | Monaco CDN blocked | Monaco is bundled (0.52.2); hard-refresh (Ctrl+F5) to drop cached CDN loader |
| Backend 500 on register/login | Stale process without new code | Restart uvicorn; run python -m app.migrate |
| pytest: No module named pytest | venv missing dev deps | .\.venv\Scripts\python.exe -m pip install pytest httpx |
| Agent "not reachable" | Agent window closed | cd local-agent → npm run dev; check http://127.0.0.1:4317/health |
| Pairing rejected | Wrong/old code | .env AGENT_PAIRING_CODE must match; restart agent after editing .env |
| 401 on agent APIs | Token revoked/expired session | Re-pair the device in Code Workspace |
| Save conflict banner | File changed on disk | Compare diff → Keep mine or Load disk |
| npm spawn EINVAL in agent | .cmd shim resolution | Fixed via where.exe+comspec; restart agent to pick up fixes |
| Docker daemon not running | Docker Desktop closed | Start Docker Desktop, then Refresh in the Docker tab |
| psql not found | Client tools not installed | Install PostgreSQL; probe reports this honestly |
| GitHub panel disconnected | No token | Set GITHUB_TOKEN in local-agent/.env, restart agent |
| AI "not configured" | No key | Set GEMINI_API_KEY (or OPENAI/ANTHROPIC) in agent .env, restart, Test connection |
| PWA not installable | HTTP (non-localhost) or no icons cache | Use HTTPS or localhost; icons are in public/icons (192/512) |
| Offline edits not syncing | Backend down | Start backend; queue replays automatically (status bar shows count) |
| Port 8000/5173 in use | Stale server | Stop the old process (Get-NetTCPConnection -LocalPort 8000) and restart |
| Python 3.14 errors | Wrong interpreter | Always use py -3.12 / backend\.venv (3.12); pydantic pin needs <=3.13 |
