"""Email sending for NEXORA auth — Brevo HTTPS first, Resend/SMTP fallbacks.

Why Brevo first on Render: outbound SMTP (587/465) is blocked there
("[Errno 101] Network is unreachable"), while HTTPS (443) always works.
Brevo's free plan (300 emails/day) allows a **verified sender email**
(your Gmail) to send to *any* recipient — no domain purchase needed.

Configuration (backend/.env — never frontend, never git):
  BREVO_API_KEY=xkeysib-...                  # preferred (HTTPS, all recipients)
  # In Brevo: Settings -> Senders -> add + verify your Gmail, e.g.
  #   NEXORA <kotacharankumarreddy7777@gmail.com>
  MAIL_FROM=NEXORA <kotacharankumarreddy7777@gmail.com>
  MAIL_PREFER=brevo                          # brevo | resend | smtp
  # Fallbacks:
  # RESEND_API_KEY=re_...                    # HTTPS, own-email only w/o domain
  # SMTP_USER / SMTP_PASS                    # Gmail, local-only (Render blocks)
"""
import os
import smtplib
from email.message import EmailMessage


def _smtp_ready() -> bool:
    return bool((os.getenv("SMTP_USER") or "").strip() and (os.getenv("SMTP_PASS") or "").strip())


def _resend_ready() -> bool:
    return bool((os.getenv("RESEND_API_KEY") or "").strip())


def _brevo_ready() -> bool:
    return bool((os.getenv("BREVO_API_KEY") or "").strip())


def _from_address() -> str:
    raw = (os.getenv("MAIL_FROM") or "").strip()
    if raw:
        if "<" in raw and ">" in raw:
            return raw[raw.index("<") + 1:raw.index(">")].strip()
        return raw
    if _smtp_ready():
        return (os.getenv("SMTP_USER") or "").strip()
    return "onboarding@resend.dev"


def _from_header() -> str:
    raw = (os.getenv("MAIL_FROM") or "").strip()
    if raw:
        return raw
    addr = _from_address()
    return f"NEXORA <{addr}>" if "@" in addr else addr


def mail_configured() -> dict:
    pref = (os.getenv("MAIL_PREFER") or "").strip().lower()
    if pref not in ("brevo", "resend", "smtp"):
        pref = "brevo" if _brevo_ready() else ("resend" if _resend_ready() else ("smtp" if _smtp_ready() else None))
    return {
        "smtp": _smtp_ready(),
        "resend": _resend_ready(),
        "brevo": _brevo_ready(),
        "from": _from_address(),
        "preferred": pref,
    }


def _send_via_brevo(to: str, subject: str, body: str) -> dict:
    import httpx

    api_key = (os.getenv("BREVO_API_KEY") or "").strip()
    sender_email = _from_address()
    payload = {
        "sender": {"name": "NEXORA", "email": sender_email},
        "to": [{"email": to}],
        "subject": subject,
        "textContent": body,
    }
    resp = httpx.post(
        "https://api.brevo.com/v3/smtp/email",
        json=payload,
        headers={"api-key": api_key, "Content-Type": "application/json", "Accept": "application/json"},
        timeout=30,
    )
    if resp.status_code >= 300:
        raise RuntimeError(f"Brevo error {resp.status_code}: {resp.text[:400]}")
    return {"via": "brevo", "to": to}


def _send_via_resend(to: str, subject: str, body: str) -> dict:
    import httpx

    api_key = (os.getenv("RESEND_API_KEY") or "").strip()
    raw_from = (os.getenv("MAIL_FROM") or "").strip()
    from_value = raw_from if raw_from else "NEXORA <onboarding@resend.dev>"
    # Brevo-style Gmail sender must not leak into Resend (it needs its own sender).
    if "@gmail.com" in from_value.lower() and "onboarding@resend.dev" not in from_value.lower():
        from_value = "NEXORA <onboarding@resend.dev>"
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
    msg["From"] = _from_header()
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    with smtplib.SMTP(host, port, timeout=30) as server:
        server.starttls()
        server.login(user, password)
        server.send_message(msg)
    return {"via": "smtp", "to": to}


def send_email(to: str, subject: str, body: str) -> dict:
    """Try senders in MAIL_PREFER order; first success wins, errors aggregated."""
    pref = (os.getenv("MAIL_PREFER") or "").strip().lower()
    senders = {
        "brevo": _send_via_brevo if _brevo_ready() else None,
        "resend": _send_via_resend if _resend_ready() else None,
        "smtp": _send_via_smtp if _smtp_ready() else None,
    }
    order_names: list[str] = []
    if pref in senders and senders[pref]:
        order_names.append(pref)
    for name in ("brevo", "resend", "smtp"):
        if senders.get(name) and name not in order_names:
            order_names.append(name)
    errors: list[str] = []
    for name in order_names:
        try:
            return senders[name](to, subject, body)
        except Exception as e:  # noqa: BLE001 - try next sender, keep errors visible
            errors.append(f"{name}: {e}")
    if errors:
        raise RuntimeError("Email send failed (" + "; ".join(errors) + ")")
    raise RuntimeError(
        "No email sender configured. Set BREVO_API_KEY (preferred, works for "
        "all recipients) or RESEND_API_KEY / SMTP_USER+SMTP_PASS in backend/.env."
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
