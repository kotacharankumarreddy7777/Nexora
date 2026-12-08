"""Email sending for NEXORA auth — Google (Gmail) ONLY.

Removed: Resend + Brevo + Cloudflare paths (owner decision).
Two Gmail transports, both Google:
  1. Direct SMTP (smtp.gmail.com:587) — works anywhere outbound SMTP is
     allowed (your PC / local backend).
  2. Agent relay — when SMTP is blocked (e.g. Render free tier returns
     "[Errno 101] Network is unreachable" on port 587), the backend asks
     your Windows Local Agent over HTTPS? No — over its paired HTTP API
     (AGENT_RELAY_URL, default http://127.0.0.1:4317) to send via Gmail
     from your PC. The agent holds SMTP credentials; the cloud backend
     only forwards {to, subject, body} with its device token.

Configuration (backend/.env — never frontend, never git):
  SMTP_HOST=smtp.gmail.com
  SMTP_PORT=587
  SMTP_USER=you@gmail.com
  SMTP_PASS=<Gmail App Password>     # 2-Step Verification -> App passwords
  MAIL_FROM=you@gmail.com            # Gmail sender (must match SMTP_USER)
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


def _from_address() -> str:
    raw = (os.getenv("MAIL_FROM") or "").strip()
    if raw:
        if "<" in raw and ">" in raw:
            return raw[raw.index("<") + 1:raw.index(">")].strip()
        return raw
    return (os.getenv("SMTP_USER") or "").strip()


def mail_configured() -> dict:
    return {
        "smtp": _smtp_ready(),
        "relay": _relay_configured(),
        "preferred": "smtp" if _smtp_ready() else ("agent-relay" if _relay_configured() else None),
    }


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
    """Gmail only: direct SMTP first, then your PC's agent relay."""
    errors: list[str] = []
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
        "Gmail sending is not configured. Set SMTP_USER/SMTP_PASS "
        "(Gmail App Password) in backend/.env, or AGENT_DEVICE_TOKEN for relay."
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
