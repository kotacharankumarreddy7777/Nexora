# NEXORA — Deploy to Render (step by step)

Repo: https://github.com/kotacharankumarreddy7777/Nexora (branch: main)
Database: Neon PostgreSQL (backend/neon-schema.sql already pushed)

## 0. Rotate your Neon password FIRST (it was pasted in chat)
1. https://console.neon.tech -> your project -> Roles -> Reset password.
2. Copy the NEW connection string. You will paste it into Render (step 3)
   and into backend\.env on your PC. Never commit it, never paste in chat.

## 1. Create the services (2 minutes, Blueprint does it for you)
1. https://dashboard.render.com -> New -> Blueprint.
2. Connect GitHub repo kotacharankumarreddy7777/Nexora (approve access).
3. Render reads render.yaml and offers: nexora-api (Python) + nexora-web (Static).
4. Click Apply. First deploy starts automatically (free tier sleeps when idle).

## 2. Set the database secret (only unfilled variable)
1. Service nexora-api -> Environment -> Add variable:
   Key: DATABASE_URL
   Value: your NEW Neon string, e.g.
   postgresql+psycopg://neondb_owner:<NEW_PASSWORD>@ep-falling-dream-bi7c1aty.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
2. Save. The service redeploys and creates all 19 tables automatically
   (Base.metadata.create_all on startup). Verify: open
   https://nexora-api.onrender.com/api/health -> {"status":"ok",...}

## 3. Point the frontend at the API
1. Service nexora-web -> Environment -> Add variable:
   Key: VITE_API_URL   Value: https://nexora-api.onrender.com
2. Manual Deploy -> Deploy latest commit (Vite bakes env at build time).
3. Open https://nexora-web.onrender.com — empty workspace, IST greeting.
4. Create your first project; sign in with the seeded owner only after
   running POST /api/seed once (Settings -> Load demo data now creates just
   owner + welcome announcement), then CHANGE the owner password.

## 4. Updates later
git push origin main  ->  Render auto-deploys (autoDeploy: true).
Local dev stays: start-nexora.ps1 (backend uses backend\.env DATABASE_URL).

## Troubleshooting
- API 500 on boot: check Logs; almost always DATABASE_URL missing/wrong.
- Frontend loads but data fails: VITE_API_URL not set/redeployed.
- Neon "password authentication failed": old password still in Render env.
- Free-tier sleep: first request after idle takes ~30-60s to wake.
