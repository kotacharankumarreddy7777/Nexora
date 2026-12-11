# NEXORA — FreeDomain + Cloudflare + Email Setup (DO THIS)

This is the ONLY guide you need for putting THIS project (NEXORA) on your free domain with working email. Follow top to bottom, tick each box.

**What you are building:** Your free domain -> Cloudflare DNS -> Render (nexora single service: FastAPI + built frontend) + Cloudflare Email Routing -> forwards to your Gmail. OTP login emails are sent by the backend via Gmail SMTP (locally) or the PC agent relay (on Render, SMTP 587 may be blocked).

**Time:** ~30 minutes of clicks + waiting for propagation (10 min – 24 h worst case).

---

## WHAT YOU NEED BEFORE STARTING

- [ ] This repo on GitHub (already done: kotacharankumarreddy7777/Nexora)
- [ ] Render service `nexora` created from render.yaml (see RENDER_DEPLOY.md step 2 — all env vars filled, /api/health green)
- [ ] Neon DATABASE_URL rotated and set in Render Environment
- [ ] Your Gmail ready: 2-Step Verification ON + App Password created (Google Account -> Security -> App passwords) for SMTP_PASS
- [ ] Google Cloud OAuth client id (already in your .env files) — in Step 7 below you will register your new domain as an authorized origin

Keep real passwords/keys OUT of chat and git. This file uses placeholders like `<YOURDOMAIN>` — replace them only in the dashboards, never in repo files.

---

## STEP 1 — Create the zone in Cloudflare FIRST (get nameservers)

1. https://dash.cloudflare.com -> **Add a domain**.
2. Type your free domain, e.g. `nexora.yourdomain.dpdns.org` (exact name you will register).
3. Plan: **Free** -> Continue -> **Continue** past the scan page.
4. Cloudflare shows **2 nameservers** like `ada.ns.cloudflare.com` / `mark.ns.cloudflare.com`. Copy BOTH into Notepad. These are YOUR unique nameservers — do not reuse examples.
5. Status stays **Pending** until Step 3. That is normal.

Write down: Domain = __________ · NS1 = __________ · NS2 = __________

## STEP 2 — Register the free domain in DigitalPlat

1. https://dash.domain.digitalplat.org -> create account -> verify email -> login.
2. **Register** -> read the notice board once (suffix rules/limits change).
3. Label = first part only (e.g. `nexora`), suffix = `.dpdns.org` (recommended).
4. **Check availability** -> if taken, pick a shorter variant and re-check.
5. Paste NS1 + NS2 from Step 1 when asked for nameservers (hostnames only, never IPs).
6. Double-check spelling -> submit. Note the **renewal/expiry date** in Domain List and set a phone reminder 15 days before it. Free domains must be renewed to stay yours. (Their old Telegram was compromised — use only the dashboard website.)

## STEP 3 — Verify delegation (do not skip)

1. Wait 10 min – a few hours.
2. PowerShell: `nslookup -type=NS nexora.yourdomain.dpdns.org` — correct answer shows your 2 Cloudflare nameservers.
3. Cloudflare dashboard for the domain changes **Pending -> Active**. If NS still shows old servers: re-check you pasted BOTH nameservers exactly in DigitalPlat.

## STEP 4 — Point the domain at Render (in Cloudflare DNS)

1. Render -> service **nexora** -> **Settings -> Custom Domains** -> add `<YOURDOMAIN>`.
2. Render shows a TXT ownership record (name `_render-verification`, value `render-verification=...` — copy exactly) and your service host `<your-service>.onrender.com`.
3. Cloudflare -> your domain -> **DNS -> Records -> Add record** (one at a time):

| Type | Name | Content | Proxy | TTL |
|---|---|---|---|---|
| TXT | `_render-verification` | `render-verification=<value from Render>` | — | Auto |
| CNAME | `@` | `<your-service>.onrender.com` | **OFF (DNS only, grey cloud)** | Auto |
| CNAME | `www` | `<your-service>.onrender.com` | **OFF (DNS only, grey cloud)** | Auto |

⚠️ Proxy MUST be grey cloud OFF for Render, or verification/HTTPS breaks.

4. Back in Render Custom Domains: ownership shows **Verified**, then a certificate is issued (minutes). Add both `<YOURDOMAIN>` and `www.<YOURDOMAIN>` there.
5. Cloudflare -> **SSL/TLS -> Overview -> Full (Strict)** once Render verifies.
6. Test: `https://<YOURDOMAIN>/api/health` -> ok, and `https://<YOURDOMAIN>/` -> NEXORA login screen. (First hit after idle can take ~30–60 s: Render free tier sleeps.)

## STEP 5 — Email: Cloudflare Email Routing -> your Gmail (receiving)

1. Cloudflare -> domain -> **Email -> Email Routing -> Enable**.
2. Click **Add records** — Cloudflare creates the required MX records (`route1/2/3.mx.cloudflare.net`) + one SPF TXT. Copy whatever it generates; do not hand-type priorities. Never add a second `v=spf1` record.
3. **Destination addresses -> Add** your Gmail -> open Gmail -> click the verify link.
4. **Routes -> Custom address** — create each, all forwarding to your verified Gmail: `hello@<YOURDOMAIN>`, `contact@<YOURDOMAIN>`, `admin@<YOURDOMAIN>`, `dmarc@<YOURDOMAIN>`
5. Test: from a phone/another mailbox send mail to `hello@<YOURDOMAIN>` -> must land in Gmail inbox (check Spam).
6. DMARC: Cloudflare DNS -> Add record: Type `TXT`, Name `_dmarc`, Content `v=DMARC1; p=none; rua=mailto:dmarc@<YOURDOMAIN>`, TTL Auto. Verify: `nslookup -type=TXT _dmarc.<YOURDOMAIN>` and `nslookup -type=MX <YOURDOMAIN>`.

## STEP 6 — Sending OTP mail FROM Render (Brevo HTTPS — read carefully)

Render free tier BLOCKS outbound SMTP port 587 (you will see
`[Errno 101] Network is unreachable`). This is a Render network block — your
Gmail settings are fine (locally OTP works). Fix: send via HTTPS (port 443),
which Render allows. NEXORA supports Brevo first, then Resend, then SMTP,
then the PC agent relay (`backend/app/mail.py`). Do the Brevo path:

1. Create a FREE Brevo account: https://app.brevo.com -> Sign up (use your Gmail).
2. Verify sender: **Settings -> Senders, Domains & Dedicated IPs -> Senders ->
   Add a sender** -> enter your Gmail address exactly as in `SMTP_USER` ->
   open Gmail -> click the activation link. (Brevo requires this; unverified
   sender = mail rejected.)
3. Get API key: top-right avatar -> **SMTP & API -> API Keys -> Generate a new
   API key** (starts `xkeysib-`) -> copy it.
4. Render -> `nexora` -> **Environment** -> add `BREVO_API_KEY` = that key.
   Also confirm `MAIL_FROM` = `NEXORA <your-gmail>` (must match the verified sender).
   Keep the local SMTP vars — they are the fallback and cost nothing.
5. **Manual Deploy -> Deploy latest commit** in Render, wait until Live.
6. Test: `https://<your-site>/api/auth/mail-status` must show
   `"brevo_configured": true, "preferred": "brevo"`. Then Login -> Email OTP ->
   Send code -> code arrives from `via: brevo`. ✅ OTP on Render fixed.

Fallbacks if Brevo is down: set `RESEND_API_KEY` instead (Resend free tier,
verify sender in Resend Domains the same way). Last resort (PC must stay on):
agent relay — run `local-agent` (`npm run dev`), pair once in Code Workspace,
expose `127.0.0.1:4317` over HTTPS via a tunnel you control (e.g. Cloudflare
Tunnel), set `AGENT_DEVICE_TOKEN` + `AGENT_RELAY_URL` in Render. Do NOT point
`AGENT_RELAY_URL` at `127.0.0.1` from Render — Render cannot reach your PC.
Locally nothing changes: Gmail SMTP from `backend\.env` works today.

## STEP 7 — Register your domain in Google sign-in

1. https://console.cloud.google.com -> APIs & Services -> Credentials -> your OAuth 2.0 Client ID (Web).
2. **Authorized JavaScript origins** -> Add origin: `https://<YOURDOMAIN>` and `https://www.<YOURDOMAIN>`.
3. Save. (Client id stays the same everywhere: backend `GOOGLE_CLIENT_ID` + frontend build arg `VITE_GOOGLE_CLIENT_ID` on Render -> Manual Deploy to rebuild.)
4. Test on the live domain: Google button appears, sign-in creates/logs into your account.

## STEP 8 — Final checklist (tick every box)

- [ ] `nslookup -type=NS <YOURDOMAIN>` shows both Cloudflare nameservers
- [ ] `https://<YOURDOMAIN>/api/health` returns ok; `/` shows NEXORA login
- [ ] `www` opens or redirects to root
- [ ] Test mail TO `hello@<YOURDOMAIN>` arrives in Gmail
- [ ] `nslookup -type=TXT _dmarc.<YOURDOMAIN>` shows the DMARC line
- [ ] Login page -> Email OTP sends + verifies (locally always; on Render per Step 6)
- [ ] Google button works on the live domain (Step 7 origins added)
- [ ] Renewal date reminder set; 2FA ON for DigitalPlat, Cloudflare, Render, Google
- [ ] No password/key pasted in chat or committed to git (check `git status`)

## TROUBLESHOOTING

| Symptom | Cause | Fix |
|---|---|---|
| Domain stuck Pending in Cloudflare | NS wrong/incomplete in DigitalPlat | Re-copy BOTH nameservers from Cloudflare Overview into DigitalPlat |
| Site will not open after linking | Propagation unfinished | Wait 1–2 h; check https://dnschecker.org |
| Render domain never verifies | Cloudflare proxy ON | Set CNAMEs to grey cloud OFF; re-check TXT spelling |
| SSL errors | Cert not issued yet / wrong mode | Wait minutes; SSL = Full (Strict) only after Render verifies |
| OTP mail fails on Render only (`Errno 101`) | SMTP 587 blocked on Render free tier | Set `BREVO_API_KEY` (Step 6) — HTTPS on 443 works; verify sender in Brevo |
| Google button missing on domain | Origin not registered / stale build | Step 7 origins + Manual Deploy rebuild on Render |
| Two SPF records error | Old + new SPF at `@` | Delete the old one; keep exactly one `v=spf1` TXT |
