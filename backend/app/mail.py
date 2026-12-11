"""Email sending for NEXORA auth — Gmail SMTP locally, HTTPS mail on Render.

Why HTTPS: Render free tier blocks outbound SMTP (Errno 101 on port 587).
Port 443 (HTTPS) is allowed, so on Render we send via an HTTPS API instead.

Transports, in fallback order:
  1. Brevo HTTPS (api.brevo.com) — recommended on Render. Needs a free
     Brevo account + verified sender (use your Gmail as the sender).
  2. Resend HTTPS (api.resend.com) — alternative if you have a Resend key.
  3. Direct SMTP (smtp.gmail.com:587) — works on your PC / any host that
     allows SMTP. Kept first locally so From stays your Gmail untouched.
  4. Agent relay — backend asks your Windows Local Agent (AGENT_RELAY_URL +
     AGENT_DEVICE_TOKEN) to send via Gmail from your PC.

Configuration (backend/.env locally, Render Environment in production —
never frontend, never git):
  BREVO_API_KEY=xkeysib-...           # Brevo -> API Keys (free tier)
  RESEND_API_KEY=re_...               # Resend -> API Keys (optional)
  SMTP_HOST=smtp.gmail.com
  SMTP_PORT=587
  SMTP_USER=you@gmail.com
  SMTP_PASS=<Gmail App Password>     # 2-Step Verification -> App passwords
  MAIL_FROM=NEXORA <you@gmail.com>   # Brevo/Resend sender must be verified
  AGENT_RELAY_URL=http://127.0.0.1:4317   # optional; default loopback agent
  AGENT_DEVICE_TOKEN=...                  # agent pairing token (Render only)
"""
import os
import smtplib
from email.message import EmailMessage


def _smtp_ready() -> bool:
    return bool((os.getenv("SMTP_USER") or "").strip() and (os.getenv("SMTP_PASS") or "").strip())


def _relay_configured() -> bool:
    # Relay needs a device token to authenticate to the agent.
    return bool((os.getenv("AGENT_DEVICE_TOKEN") or "").strip())


def _brevo_key() -> str:
    return (os.getenv("BREVO_API_KEY") or "").strip()


def _resend_key() -> str:
    return (os.getenv("RESEND_API_KEY") or "").strip()


def _from_address() -> str:
    raw = (os.getenv("MAIL_FROM") or "").strip()
    if raw:
        if "<" in raw and ">" in raw:
            return raw[raw.index("<") + 1:raw.index(">")].strip()
        return raw
    return (os.getenv("SMTP_USER") or "").strip()


def mail_configured() -> dict:
    brevo = bool(_brevo_key())
    resend = bool(_resend_key())
    smtp = _smtp_ready()
    relay = _relay_configured()
    preferred = (
        "brevo" if brevo else
        "resend" if resend else
        "smtp" if smtp else
        "agent-relay" if relay else None
    )
    return {
        "smtp": smtp,
        "relay": relay,
        "brevo": brevo,
        "resend": resend,
        "preferred": preferred,
    }


def _send_via_brevo(to: str, subject: str, body: str) -> dict:
    import httpx

    sender = _from_address() or (os.getenv("SMTP_USER") or "").strip()
    payload = {
        "sender": {"name": "NEXORA", "email": sender},
        "to": [{"email": to}],
        "subject": subject,
        "textContent": body,
    }
    resp = httpx.post(
        "https://api.brevo.com/v3/smtp/email",
        json=payload,
        headers={"api-key": _brevo_key(), "Content-Type": "application/json", "Accept": "application/json"},
        timeout=30,
    )
    if resp.status_code >= 300:
        raise RuntimeError(f"Brevo error {resp.status_code}: {resp.text[:400]}")
    return {"via": "brevo", "to": to}


def _send_via_resend(to: str, subject: str, body: str) -> dict:
    import httpx

    sender = _from_address() or (os.getenv("SMTP_USER") or "").strip()
    from_header = f"NEXORA <{sender}>" if "<" not in sender else sender
    resp = httpx.post(
        "https://api.resend.com/emails",
        json={"from": from_header, "to": [to], "subject": subject, "text": body},
        headers={"Authorization": f"Bearer {_resend_key()}", "Content-Type": "application/json"},
        timeout=30,
    )
    if resp.status_code >= 300:
        raise RuntimeError(f"Resend error {resp.status_code}: {resp.text[:400]}")
    return {"via": "resend", "to": to}


def _send_via_smtp(to: str, subject: str, body: str) -> dict:
    host = os.getenv("SMTP_HOST", "smtp.gmail.com")
    port = int(os.getenv("SMTP_PORT", "587") or "587")
    user = (os.getenv("SMTP_USER") or "").strip()
    password = (os.getenv("SMTP_PASS") or "").replace(" ", "")
    msg = EmailMessage()
    msg["From"] = f"NEXORA <{_from_address() or user}>"
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    with smtplib.SMTP(host, port, timeout=30) as server:
        server.starttls()
        server.login(user, password)
        server.send_message(msg)
    return {"via": "smtp", "to": to}


def _send_via_agent_relay(to: str, subject: str, body: str) -> dict:
    import httpx

    base = (os.getenv("AGENT_RELAY_URL") or "http://127.0.0.1:4317").strip().rstrip("/")
    token = (os.getenv("AGENT_DEVICE_TOKEN") or "").strip()
    resp = httpx.post(
        f"{base}/api/mail/send",
        json={"to": to, "subject": subject, "body": body},
        headers={"x-agent-token": token, "Content-Type": "application/json"},
        timeout=45,
    )
    if resp.status_code >= 300:
        raise RuntimeError(f"Agent relay error {resp.status_code}: {resp.text[:400]}")
    return {"via": "agent-relay", "to": to}


def send_email(to: str, subject: str, body: str) -> dict:
    """Brevo/Resend HTTPS first (Render-safe, port 443), then SMTP, then relay.

    Locally (no BREVO/RESEND key) behaviour is unchanged: Gmail SMTP.
    On Render (SMTP 587 blocked) set BREVO_API_KEY and OTP mail just works.
    """
    errors: list[str] = []
    if _brevo_key():
        try:
            return _send_via_brevo(to, subject, body)
        except Exception as e:  # noqa: BLE001 - fall through to next transport
            errors.append(f"brevo: {e}")
    if _resend_key():
        try:
            return _send_via_resend(to, subject, body)
        except Exception as e:  # noqa: BLE001
            errors.append(f"resend: {e}")
    if _smtp_ready():
        try:
            return _send_via_smtp(to, subject, body)
        except Exception as e:  # noqa: BLE001 - fall through to relay
            errors.append(f"smtp: {e}")
    if _relay_configured():
        try:
            return _send_via_agent_relay(to, subject, body)
        except Exception as e:  # noqa: BLE001
            errors.append(f"agent-relay: {e}")
    if errors:
        raise RuntimeError("Email send failed (" + "; ".join(errors) + ")")
    raise RuntimeError(
        "Email sending is not configured. On Render set BREVO_API_KEY "
        "(Brevo free API key, verified sender = your Gmail); locally set "
        "SMTP_USER/SMTP_PASS in backend/.env."
    )


def send_otp_email(to: str, code: str) -> dict:
    subject = "Your NEXORA login code"
    body = (
        "Your NEXORA one-time login code is:\n\n"
        f"    {code}\n\n"
        "It expires in 10 minutes. If you did not request this, ignore this email.\n"
        "Never share this code with anyone.\n"
    )
    return send_email(to, subject, body)
