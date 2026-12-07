"""Email sending for NEXORA auth (Resend HTTPS first, Gmail SMTP fallback).

Why Resend first: Render free containers cannot open outbound SMTP
(port 587/465 -> "Network is unreachable"), while HTTPS (443) always works.
Locally both paths are fine; Resend is tried first everywhere.

Configuration (backend/.env — never frontend, never git):
  RESEND_API_KEY=re_...                       # preferred (HTTPS)
  MAIL_FROM=NEXORA <onboarding@resend.dev>    # test sender (own email only)
  # …or with a verified domain:
  # MAIL_FROM=NEXORA <login@yourdomain.com>
  SMTP_HOST=smtp.gmail.com                    # fallback / local only
  SMTP_PORT=587
  SMTP_USER=you@gmail.com
  SMTP_PASS=<Gmail App Password>
"""
import os
import smtplib
from email.message import EmailMessage


def _smtp_ready() -> bool:
    return bool((os.getenv("SMTP_USER") or "").strip() and (os.getenv("SMTP_PASS") or "").strip())


def _resend_ready() -> bool:
    return bool((os.getenv("RESEND_API_KEY") or "").strip())


def _from_address() -> str:
    raw = (os.getenv("MAIL_FROM") or "").strip()
    if raw:
        if "<" in raw and ">" in raw:
            return raw[raw.index("<") + 1:raw.index(">")].strip()
        return raw
    if _smtp_ready():
        return (os.getenv("SMTP_USER") or "").strip()
    return "onboarding@resend.dev"


def mail_configured() -> dict:
    return {
        "smtp": _smtp_ready(),
        "resend": _resend_ready(),
        "from": _from_address(),
        "preferred": (os.getenv("MAIL_PREFER") or ("resend" if _resend_ready() else ("smtp" if _smtp_ready() else None))),
    }


def _send_via_resend(to: str, subject: str, body: str) -> dict:
    import httpx

    api_key = (os.getenv("RESEND_API_KEY") or "").strip()
    raw_from = (os.getenv("MAIL_FROM") or "").strip()
    # Resend needs "Name <addr>" or a bare address; default to its test sender.
    from_value = raw_from if raw_from else "NEXORA <onboarding@resend.dev>"
    resp = httpx.post(
        "https://api.resend.com/emails",
        json={"from": from_value, "to": [to], "subject": subject, "text": body},
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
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


def send_email(to: str, subject: str, body: str) -> dict:
    """Honor MAIL_PREFER ("smtp" | "resend"); default Resend HTTPS first,
    then SMTP. Set MAIL_PREFER=smtp to force Gmail-only (local dev)."""
    pref = (os.getenv("MAIL_PREFER") or "").strip().lower()
    order = []
    if pref == "smtp":
        if _smtp_ready(): order.append(("smtp", _send_via_smtp))
        if _resend_ready(): order.append(("resend", _send_via_resend))
    elif pref == "resend":
        if _resend_ready(): order.append(("resend", _send_via_resend))
        if _smtp_ready(): order.append(("smtp", _send_via_smtp))
    else:
        if _resend_ready(): order.append(("resend", _send_via_resend))
        if _smtp_ready(): order.append(("smtp", _send_via_smtp))
    errors: list[str] = []
    for name, fn in order:
        try:
            return fn(to, subject, body)
        except Exception as e:  # noqa: BLE001 - try next sender, keep errors visible
            errors.append(f"{name}: {e}")
    if errors:
        raise RuntimeError("Email send failed (" + "; ".join(errors) + ")")
    raise RuntimeError(
        "No email sender configured. Set RESEND_API_KEY (preferred) or "
        "SMTP_USER/SMTP_PASS (Gmail App Password) in backend/.env."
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
