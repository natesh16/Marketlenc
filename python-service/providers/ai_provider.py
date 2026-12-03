"""AI provider adapter with Gemini primary / Groq fallback.

- Clients are created once and reused.
- Transient failures are retried with a short backoff.
- Evidence is compacted to fit a bounded prompt instead of being cut mid-JSON.
- Secrets are never returned to callers.
"""
from __future__ import annotations

import json
import os
import threading
import time

_CLIENT_LOCK = threading.Lock()
_CLIENTS: dict[str, tuple[object, str]] = {}
_COOLDOWN_UNTIL: dict[str, float] = {}
_MAX_EVIDENCE_CHARS = int(os.getenv("AI_MAX_EVIDENCE_CHARS", "20000"))
_RETRY_ATTEMPTS = max(1, int(os.getenv("AI_RETRY_ATTEMPTS", "2")))


def _configured(provider: str) -> bool:
    key = "GEMINI_API_KEY" if provider == "gemini" else "GROQ_API_KEY"
    return bool(os.getenv(key, "").strip())


def _client(provider: str):
    with _CLIENT_LOCK:
        cached = _CLIENTS.get(provider)
        if cached:
            return cached
        if provider == "gemini":
            from google import genai

            model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
            client = genai.Client(api_key=os.environ["GEMINI_API_KEY"].strip())
        else:
            from groq import Groq

            model = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b").strip()
            client = Groq(api_key=os.environ["GROQ_API_KEY"].strip(), max_retries=0, timeout=20.0)
        _CLIENTS[provider] = (client, model)
        return client, model


def _shrink(value, string_cap: int, list_cap: int, depth: int = 0):
    if depth > 6:
        return None
    if isinstance(value, str):
        return value[:string_cap]
    if isinstance(value, list):
        return [_shrink(item, string_cap, list_cap, depth + 1) for item in value[:list_cap]]
    if isinstance(value, dict):
        return {str(key): _shrink(item, string_cap, list_cap, depth + 1)
                for key, item in list(value.items())[:80]}
    return value


def bounded_evidence_json(evidence: dict) -> str:
    """Serialize evidence, shrinking it progressively until it fits the budget."""
    for string_cap, list_cap in ((4000, 60), (2000, 40), (1200, 25), (600, 12), (300, 6)):
        text = json.dumps(_shrink(evidence, string_cap, list_cap), default=str)
        if len(text) <= _MAX_EVIDENCE_CHARS:
            return text
    return text[:_MAX_EVIDENCE_CHARS]


def _extract_json(text: str) -> dict:
    cleaned = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start >= 0 and end > start:
        cleaned = cleaned[start:end + 1]
    result = json.loads(cleaned)
    if not isinstance(result, dict):
        raise ValueError("AI response was not a JSON object")
    return result


def _normalize(result: dict) -> dict:
    result.setdefault("summary", "No summary returned by provider.")
    for field in ("positives", "concerns", "risks", "missing_data", "evidence_used"):
        if not isinstance(result.get(field), list):
            result[field] = []
    if result.get("confidence") not in ("low", "medium", "high"):
        result["confidence"] = "low"
    return result


def _call(provider: str, prompt: str) -> str:
    client, model = _client(provider)
    if provider == "gemini":
        response = client.models.generate_content(model=model, contents=prompt)
        return response.text or ""
    response = client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": prompt}],
        temperature=0.2,
    )
    return response.choices[0].message.content or ""


def _redact(message: str) -> str:
    for env in ("GEMINI_API_KEY", "GROQ_API_KEY"):
        secret = os.getenv(env, "").strip()
        if secret:
            message = message.replace(secret, "[redacted]")
    return message[:200]


def _run_prompt(prompt: str) -> tuple[dict, dict]:
    """Execute a JSON-returning prompt across Gemini (primary) and Groq (fallback)."""
    primary = (os.getenv("AI_PRIMARY_PROVIDER", "gemini") or "gemini").strip().lower()
    if primary not in ("gemini", "groq"):
        primary = "gemini"
    order = [primary, "groq" if primary == "gemini" else "gemini"]
    errors: list[str] = []
    attempted: list[str] = []
    started = time.perf_counter()

    for provider in order:
        if not _configured(provider):
            errors.append(f"{provider}: API key not configured")
            continue
        until = _COOLDOWN_UNTIL.get(provider, 0.0)
        if time.time() < until:
            errors.append(f"{provider}: cooling down after recent quota/config error")
            continue
        attempted.append(provider)
        for attempt in range(1, _RETRY_ATTEMPTS + 1):
            try:
                text = _call(provider, prompt)
                parsed = _extract_json(text)
                _, model = _client(provider)
                meta = {
                    "provider": provider,
                    "model": model,
                    "attempted_providers": attempted,
                    "latency_ms": round((time.perf_counter() - started) * 1000, 2),
                }
                return parsed, meta
            except Exception as exc:  # noqa: BLE001 - provider isolation
                msg = str(exc)
                errors.append(f"{provider} attempt {attempt}: {_redact(msg)}")
                lower = msg.lower()
                if "429" in lower or "rate limit" in lower or "too many requests" in lower:
                    _COOLDOWN_UNTIL[provider] = time.time() + 60.0
                    break
                if "404" in lower or "401" in lower or "403" in lower or "not found" in lower:
                    _COOLDOWN_UNTIL[provider] = time.time() + 300.0
                    break
                if attempt < _RETRY_ATTEMPTS:
                    time.sleep(0.6 * attempt)

    return {}, {
        "provider": "none",
        "model": None,
        "attempted_providers": attempted,
        "errors": errors,
        "latency_ms": round((time.perf_counter() - started) * 1000, 2),
    }


def ask_json(prompt: str) -> tuple[dict | None, dict]:
    """Run a custom strict-JSON prompt using the configured AI providers."""
    parsed, meta = _run_prompt(prompt)
    if meta.get("provider") in (None, "none"):
        return None, meta
    return parsed, meta


def ask_agent(agent_name: str, instructions: str, evidence: dict) -> dict:
    prompt = f"""You are the {agent_name} in an Indian equity research system.
Use ONLY the supplied evidence. Never invent missing values, company facts, prices, forecasts or citations.
Distinguish reported facts, calculations, interpretation and unknowns.
Do not issue a direct buy/sell instruction. Highlight uncertainty and data gaps.
Return valid JSON only, with keys: summary (string), positives (array of strings), concerns (array of strings), risks (array of objects or strings), missing_data (array of strings), confidence (low/medium/high), evidence_used (array of strings). Include explicit source/period for factual claims. If the evidence is insufficient, say so. Never output markdown fences.
Instructions: {instructions}
Evidence JSON: {bounded_evidence_json(evidence)}
"""
    parsed, meta = _run_prompt(prompt)
    if meta.get("provider") not in (None, "none"):
        return _normalize(parsed) | meta

    missing = [name for name, provider in (("GEMINI_API_KEY", "gemini"), ("GROQ_API_KEY", "groq"))
               if not _configured(provider)]
    return {
        "summary": "AI analysis unavailable; deterministic market data is still shown.",
        "positives": [],
        "concerns": meta.get("errors", []),
        "risks": [],
        "missing_data": (["Configure at least one AI provider key: " + ", ".join(missing)] if missing else
                         ["Both configured AI providers failed; inspect server logs and provider quotas."]),
        "confidence": "low",
        "evidence_used": [],
        "provider": "none",
        "attempted_providers": meta.get("attempted_providers", []),
        "latency_ms": meta.get("latency_ms", 0.0),
    }
