# NEXORA — Deploy to Render (single service) + FreeDomain + Cloudflare

> **For the domain + email steps, follow `DOMAIN_SETUP.md` in this repo.**
> This file covers only the Render service itself. Production is ONE web
> service (`nexora`) built from the root `Dockerfile` — FastAPI serves the
> built frontend at `/` and APIs under `/api/*` (same-origin, no VITE_API_URL).

Repo: https://github.com/kotacharankumarreddy7777/Nexora (branch: main)
Database: Neon PostgreSQL (backend/neon-schema.sql already pushed)

## 0. Rotate your Neon password FIRST (it was pasted in chat)
1. https://console.neon.tech -> your project -> Roles -> Reset password.
2. Copy the NEW connection string. You will paste it into Render (step 2)
   and into backend\.env on your PC. Never commit it, never paste in chat.

## 1. Create the service (Blueprint, 2 minutes)
1. https://dashboard.render.com -> New -> Blueprint.
2. Connect GitHub repo kotacharankumarreddy7777/Nexora (approve access).
3. Render reads render.yaml and offers ONE service: **nexora** (Docker, free).
4. Click Apply. First deploy starts automatically (free tier sleeps when idle).

## 2. Set ALL environment variables (nexora -> Environment)
Keys marked `sync: false` in render.yaml must be filled in the dashboard,
then **Manual Deploy -> Deploy latest commit** (VITE_GOOGLE_CLIENT_ID is a
build arg — it needs a rebuild; all others apply on restart):

| Key | Value |
|---|---|
| DATABASE_URL | New Neon string, e.g. `postgresql+psycopg://neondb_owner:<NEW_PASSWORD>@ep-...neon.tech/neondb?sslmode=require` |
| SMTP_HOST / SMTP_PORT | `smtp.gmail.com` / `587` (local direct SMTP; on Render prefer the agent relay below) |
| SMTP_USER / SMTP_PASS / MAIL_FROM | Your Gmail + App Password (never commit) |
| GOOGLE_CLIENT_ID | Same public client id as VITE_GOOGLE_CLIENT_ID |
| VITE_GOOGLE_CLIENT_ID | Public Google client id (build-time) |
| GROQ_API_KEY | Groq key for the floating AI (`AI_PROVIDER=groq`, `AI_MODEL=openai/gpt-oss-120b` preset) |
| CORS_ORIGINS | `https://<your-freedomain>` — only needed if the frontend is served cross-origin; same-origin needs nothing |
| AGENT_DEVICE_TOKEN / AGENT_RELAY_URL | Only for agent-relay mail if Render blocks SMTP 587 (see DOMAIN_SETUP.md §5) |

Verify: open `https://<your-render-host>/api/health` -> `{"status":"ok",...}`
then open `https://<your-render-host>/` — the NEXORA login screen must load.
Create tables are automatic on boot (`Base.metadata.create_all`); sign in
with the seeded owner only after running POST /api/seed once (Settings ->
Load demo data now creates just owner + welcome announcement), then CHANGE
the owner password.

## 3. Attach your FreeDomain (details in DOMAIN_SETUP.md)
Render -> nexora -> Settings -> Custom Domains -> add `<your-domain>` ->
Render shows a TXT verification record -> add it in Cloudflare DNS ->
CNAME `@` to your `*.onrender.com` host with proxy **OFF (grey cloud)**.

## 4. Updates later
git push origin main  ->  Render auto-deploys (autoDeploy: true).
Local dev stays: start-nexora.ps1 (backend uses backend\.env DATABASE_URL).

## Troubleshooting
- API 500 on boot: check Logs; almost always DATABASE_URL missing/wrong.
- Frontend loads but data fails: VITE_GOOGLE_CLIENT_ID/CORS wrong, or redeploy pending.
- Neon "password authentication failed": old password still in Render env.
- Free-tier sleep: first request after idle takes ~30-60s to wake.
- Domain not verifying: Cloudflare proxy must be OFF for the Render CNAME.
