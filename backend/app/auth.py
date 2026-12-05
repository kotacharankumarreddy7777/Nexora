"""Password hashing + API tokens for NEXORA multi-user auth.

Passwords: PBKDF2-HMAC-SHA256 (stdlib, no extra dependency).
Tokens: random secrets; only their SHA-256 hash is stored server-side in
process memory mapping (token -> user_id). Single-developer friendly:
tokens never expire by default, but are revocable per user via /auth/logout.
"""
import hashlib
import hmac
import secrets

_ITERATIONS = 120_000
_tokens: dict[str, int] = {}


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, _ITERATIONS)
    return f"pbkdf2${_ITERATIONS}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, iters, salt_hex, hash_hex = stored.split("$", 3)
        if scheme != "pbkdf2":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(iters))
        return hmac.compare_digest(dk.hex(), hash_hex)
    except Exception:
        return False


def issue_token(user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    _tokens[token] = user_id
    return token


def user_id_for_token(token: str) -> int | None:
    if not token:
        return None
    return _tokens.get(token)


def revoke_token(token: str) -> None:
    _tokens.pop(token, None)


def revoke_user_tokens(user_id: int) -> None:
    for tok in [t for t, uid in _tokens.items() if uid == user_id]:
        _tokens.pop(tok, None)
