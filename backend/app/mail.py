"""Email sending for NEXORA auth (Gmail SMTP first, Resend fallback).

Configuration (backend/.env — never frontend, never git):
  SMTP_HOST=smtp.gmail.com
  SMTP_PORT=587
  SMTP_USER=you@gmail.com
  SMTP_PASS=<Gmail App Password>        # 2-Step Verification -> App passwords
  MAIL_FROM=you@gmail.com               # must match an authorized sender
  # Optional Resend alternative (needs a verified domain):
  # RESEND_API_KEY=re_...
  # MAIL_FROM=NEXORA <login@yourdomain.com>
"""
import os
import smtplib
from email.message import EmailMessage

def _from_address() -> str:
    raw = (os.getenv("MAIL_FROM") or "").strip()
    if raw:
        # Accept "Name <addr@x>" or a bare address.
        if "<" in raw and ">" in raw:
            return raw[raw.index("<") + 1:raw.index(">")].strip()
        return raw
    return (os.getenv("SMTP_USER") or "").strip()

def mail_configured() -> dict:
    return {
        "smtp": bool(os.getenv("SMTP_USER") and os.getenv("SMTP_PASS")),
        "resend": bool(os.getenv("RESEND_API_KEY")),
        "from": _from_address(),
    }

def send_email(to: str, subject: str, body: str) -> dict:
    """Send via Gmail SMTP when configured, else Resend. Returns a safe summary (no secrets)."""
    cfg = mail_configured()
    if cfg["smtp"]:
        host = os.getenv("SMTP_HOST", "smtp.gmail.com")
        port = int(os.getenv("SMTP_PORT", "587") or "587")
        user = (os.getenv("SMTP_USER") or "").strip()
        password = (os.getenv("SMTP_PASS") or "").replace(" ", "")
        msg = EmailMessage()
        msg["From"] = f'NEXORA <{_from_address() or user}>'
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(body)
        with smtplib.SMTP(host, port, timeout=30) as server:
            server.starttls()
            server.login(user, password)
            server.send_message(msg)
        return {"via": "smtp", "to": to}
    if cfg["resend"]:
        import httpx
        api_key = (os.getenv("RESEND_API_KEY") or "").strip()
        payload = {
            "from": os.getenv("MAIL_FROM") or "NEXORA <onboarding@resend.dev>",
            "to": [to],
            "subject": subject,
            "text": body,
        }
        resp = httpx.post(
            "https://api.resend.com/emails",
            json=payload,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            timeout=30,
        )
        if resp.status_code >= 300:
            raise RuntimeError(f"Resend error {resp.status_code}: {resp.text[:300]}")
        return {"via": "resend", "to": to}
    raise RuntimeError(
        "No email sender configured. Set SMTP_USER/SMTP_PASS (Gmail App Password) "
        "or RESEND_API_KEY in backend/.env."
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
