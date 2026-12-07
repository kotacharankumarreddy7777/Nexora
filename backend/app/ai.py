"""AI chat for the floating assistant (Groq first, providers configurable).

Keys live ONLY in backend/.env (or agent env for the Code Workspace AI):
  GROQ_API_KEY=gsk_...
  AI_PROVIDER=groq            # groq | openai | gemini | anthropic | openai-compatible
  AI_MODEL=llama-3.3-70b-versatile
  AI_BASE_URL=                # optional override for compatible endpoints
"""
import hashlib
import os
import secrets

import httpx

DEFAULT_MODELS = {
    "groq": "llama-3.3-70b-versatile",
    "openai": "gpt-4o-mini",
    "gemini": "gemini-2.0-flash",
    "anthropic": "claude-3-5-sonnet-latest",
    "openai-compatible": "llama-3.3-70b-versatile",
}
DEFAULT_BASES = {
    "groq": "https://api.groq.com/openai/v1",
    "openai": "https://api.openai.com/v1",
    "openai-compatible": "https://api.groq.com/openai/v1",
}


def ai_provider() -> str:
    p = (os.getenv("AI_PROVIDER") or "groq").strip().lower()
    return p if p in DEFAULT_MODELS else "groq"


def _env_key(provider: str) -> str:
    if provider == "groq":
        return (os.getenv("GROQ_API_KEY") or "").strip()
    if provider == "openai":
        return (os.getenv("OPENAI_API_KEY") or "").strip()
    if provider == "gemini":
        return (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    if provider == "anthropic":
        return (os.getenv("ANTHROPIC_API_KEY") or "").strip()
    return (os.getenv("AI_COMPATIBLE_API_KEY") or os.getenv("GROQ_API_KEY") or os.getenv("OPENAI_API_KEY") or "").strip()


def ai_config() -> dict:
    provider = ai_provider()
    model = (os.getenv("AI_MODEL") or DEFAULT_MODELS.get(provider, "")).strip()
    base = (os.getenv("AI_BASE_URL") or DEFAULT_BASES.get(provider, "")).strip()
    return {
        "provider": provider,
        "model": model,
        "base_url": base,
        "api_key": _env_key(provider),
        "configured": bool(_env_key(provider)),
    }


def ai_status() -> dict:
    cfg = ai_config()
    return {"configured": cfg["configured"], "provider": cfg["provider"], "model": cfg["model"]}


def _call_openai_compatible(cfg: dict, messages: list[dict]) -> str:
    base = (cfg["base_url"] or DEFAULT_BASES.get(cfg["provider"], "")).rstrip("/")
    resp = httpx.post(
        f"{base}/chat/completions",
        json={"model": cfg["model"], "messages": messages, "temperature": 0.3},
        headers={"Authorization": f"Bearer {cfg['api_key']}", "Content-Type": "application/json"},
        timeout=60,
    )
    if resp.status_code >= 300:
        raise RuntimeError(f"AI provider error {resp.status_code}: {resp.text[:300]}")
    data = resp.json()
    choices = data.get("choices") or []
    text = ((choices[0].get("message") or {}).get("content") or "").strip() if choices else ""
    if not text:
        raise RuntimeError("AI provider returned no content.")
    return text


def _call_gemini(cfg: dict, messages: list[dict]) -> str:
    system = "\n".join(m.get("content", "") for m in messages if m.get("role") == "system")
    contents = [
        {"role": "model" if m.get("role") == "assistant" else "user", "parts": [{"text": m.get("content", "")}]}
        for m in messages if m.get("role") != "system"
    ]
    payload: dict = {"contents": contents, "generationConfig": {"temperature": 0.3}}
    if system:
        payload["systemInstruction"] = {"parts": [{"text": system}]}
    resp = httpx.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{cfg['model']}:generateContent",
        json=payload,
        headers={"x-goog-api-key": cfg["api_key"], "Content-Type": "application/json"},
        timeout=60,
    )
    if resp.status_code >= 300:
        raise RuntimeError(f"Gemini error {resp.status_code}: {resp.text[:300]}")
    data = resp.json()
    cands = data.get("candidates") or []
    parts = (((cands[0].get("content") or {}).get("parts") or []) if cands else [])
    text = "".join(p.get("text", "") for p in parts).strip()
    if not text:
        raise RuntimeError("Gemini returned no content.")
    return text


def _call_anthropic(cfg: dict, messages: list[dict]) -> str:
    system = "\n".join(m.get("content", "") for m in messages if m.get("role") == "system")
    msgs = [{"role": m.get("role"), "content": m.get("content", "")} for m in messages if m.get("role") != "system"]
    resp = httpx.post(
        "https://api.anthropic.com/v1/messages",
        json={"model": cfg["model"], "max_tokens": 4096, "system": system, "messages": msgs},
        headers={
            "x-api-key": cfg["api_key"],
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
        },
        timeout=60,
    )
    if resp.status_code >= 300:
        raise RuntimeError(f"Anthropic error {resp.status_code}: {resp.text[:300]}")
    data = resp.json()
    text = "".join(c.get("text", "") for c in (data.get("content") or []) if c.get("type") == "text").strip()
    if not text:
        raise RuntimeError("Anthropic returned no content.")
    return text


def ai_chat(messages: list[dict]) -> dict:
    cfg = ai_config()
    if not cfg["configured"]:
        raise RuntimeError(
            "AI is not configured on the server. Add GROQ_API_KEY (recommended) "
            "to backend/.env and restart the backend."
        )
    cleaned = []
    for m in messages[-12:]:
        role = m.get("role") if m.get("role") in ("system", "user", "assistant") else "user"
        content = str(m.get("content") or "")[:12000].strip()
        if content:
            cleaned.append({"role": role, "content": content})
    if not cleaned:
        raise ValueError("A message is required.")
    if cfg["provider"] == "gemini":
        text = _call_gemini(cfg, cleaned)
    elif cfg["provider"] == "anthropic":
        text = _call_anthropic(cfg, cleaned)
    else:
        text = _call_openai_compatible(cfg, cleaned)
    return {"provider": cfg["provider"], "model": cfg["model"], "content": text}


def ai_ping() -> dict:
    cfg = ai_config()
    if not cfg["configured"]:
        return {"ok": False, "provider": cfg["provider"], "model": cfg["model"],
                "detail": "No API key configured (add GROQ_API_KEY to backend/.env)."}
    try:
        out = ai_chat([
            {"role": "system", "content": "Reply with the single word: OK"},
            {"role": "user", "content": "ping"},
        ])
        return {"ok": bool(out["content"].strip()), "provider": cfg["provider"], "model": cfg["model"], "detail": out["content"].strip()[:160]}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "provider": cfg["provider"], "model": cfg["model"], "detail": str(e)[:300]}


def new_conversation_id() -> str:
    return "ai-" + secrets.token_hex(6)


def history_key(conversation_id: str, user_id: int) -> str:
    raw = f"{user_id}:{conversation_id}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()
