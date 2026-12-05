# NEXORA PWA — Installation & HTTPS Guide (Prompt 4)

## What is implemented
- Web App Manifest: public/manifest.webmanifest (name, standalone display,
  theme #0e7f00, background #f7fbf6, icons 192 + 512 any/maskable).
- Icons: public/icons/icon-192.png and icon-512.png (generated leaf-green "M"
  mark on the design canvas colour). Replace them with brand artwork anytime;
  keep the same filenames/sizes.
- Service worker: public/sw.js (hand-written, no extra dependency).
  * Static assets: CacheFirst with stale-while-revalidate.
  * Navigations: NetworkFirst -> cached shell -> /offline.html fallback.
  * API GET metadata: NetworkFirst with a bounded cache (projects, tasks,
    issues, docs, discussions, notifications, activity, branches, PRs).
  * NEVER cached: paths matching /auth/, /token, /secret, /password, /login,
    /oauth — no secrets or private auth responses are cached.
  * Writes (POST/PATCH/DELETE) are never cached by the SW; the app queues
    them locally instead (below).
- Offline queue: src/pwa/offlineQueue.ts — task/project/issue/etc. writes made
  while offline are stored in localStorage (md1106-offline-queue-v1, max 100)
  and replayed in order when connectivity returns. The PWA status bar shows
  "Online/Offline", queued count, last sync time and a Sync now button.
- Updates: new service-worker versions trigger an "Update available — reload"
  prompt (SKIP_WAITING handshake) instead of silently replacing the app.
- State restoration: the last visited route is remembered (sessionStorage)
  so refresh / PWA relaunch returns you to the same screen.
- Install prompt: the app listens for beforeinstallprompt and shows an
  "Install app" banner (in addition to the browser address-bar icon).

## Install on Windows (Chrome / Edge)
Chrome and Edge only register service workers on HTTPS or http://localhost.
1. Start the production build locally:
     cd "C:\Users\ASUS\Desktop\NEXORA_Development_Workspace_Complete_Starter\NEXORA_Development_Workspace\frontend"
     npm run build
     npm run preview
   Backend must also be running (port 8000) with the dev proxy replaced by
   your HTTPS setup below for full API access; the preview server serves the
   PWA shell + cached data on http://localhost:4173.
2. Open http://localhost:4173/ in Chrome or Edge.
3. Click the "Install app" banner, OR the install icon in the address bar,
   OR menu (…) -> Install NEXORA Workspace / Install this site as an app.
4. Launch it from the Desktop / Start menu like a normal Windows app.
   (For day-to-day development use `npm run dev` on http://localhost:5173 —
   the dev server does not register the service worker.)

## Production HTTPS (required for real users)
Service workers, install prompts and offline mode require a secure context:
HTTPS (except localhost). Recommended production setup:
1. Build:            npm run build
2. Serve dist/ behind HTTPS with a valid certificate (e.g. Caddy, nginx,
   Cloudflare Tunnel, or any static host with TLS). Example Caddyfile:
       workspace.example.com {
         root * C:/path/to/frontend/dist
         file_server
         try_files {path} /index.html
         header Cache-Control "public, max-age=0, must-revalidate"
         handle /api/* {
           reverse_proxy 127.0.0.1:8000
         }
       }
3. Ensure /sw.js is served with Content-Type text/javascript and no long
   cache (the config above handles this), and /manifest.webmanifest as
   application/manifest+json.
4. The frontend calls relative /api/* URLs, so same-origin HTTPS works with
   no CORS changes. For a split deployment set VITE_API_URL at build time.
5. Verify in Chrome DevTools -> Application: manifest valid, service worker
   activated, caches md1106-v2-static / md1106-v2-meta present. Test offline
   with DevTools Network -> Offline, reload, then reconnect.

## Offline behaviour notes
- First visit online caches the shell, assets and read-only metadata.
- Offline: cached screens/data load; writes are queued (see status bar).
- Reconnect: the queue auto-syncs in order; failures stay queued and the
  first failure stops the replay to preserve ordering.
- After a code update, use the "Update available" prompt to reload safely.
