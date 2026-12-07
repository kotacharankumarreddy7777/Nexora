"""Google sign-in verification (ID-token -> NEXORA session).

Uses Google's tokeninfo endpoint over HTTPS (no extra SDK dependency).
The client secret is NEVER required for ID-token verification.
Configure GOOGLE_CLIENT_ID (same value as the frontend VITE_GOOGLE_CLIENT_ID).
"""
import os

import httpx

GOOGLE_TOKENINFO = "https://oauth2.googleapis.com/tokeninfo"


def google_configured() -> dict:
    cid = (os.getenv("GOOGLE_CLIENT_ID") or "").strip()
    return {"configured": bool(cid)}  # privacy: never return the client id itself


def verify_google_id_token(id_token: str) -> dict:
    """Return verified Google profile {sub,email,name,picture} or raise ValueError."""
    cfg = google_configured()
    if not cfg["configured"]:
        raise ValueError("Google sign-in is not configured (set GOOGLE_CLIENT_ID in backend/.env).")
    token = (id_token or "").strip()
    if not token:
        raise ValueError("Missing Google ID token.")
    resp = httpx.get(GOOGLE_TOKENINFO, params={"id_token": token}, timeout=15)
    if resp.status_code != 200:
        raise ValueError("Google rejected this ID token (expired or invalid).")
    data = resp.json()
    if data.get("aud") != cfg["client_id"]:
        raise ValueError("Google token audience mismatch (wrong Client ID).")
    ev = data.get("email_verified")
    if not (ev is True or str(ev).lower() in ("true", "1")):
        raise ValueError("Google email is not verified.")
    email = (data.get("email") or "").strip().lower()
    if not email or "@" not in email:
        raise ValueError("Google token has no email.")
    return {
        "sub": data.get("sub", ""),
        "email": email,
        "name": (data.get("name") or email.split("@")[0]).strip(),
        "picture": data.get("picture", ""),
    }
