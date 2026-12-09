"""AI provider adapter with Gemini primary / Groq multi-model fallback.

- Clients are created once and reused.
- Transient and per-model quota failures rotate cleanly across fallback models.
- Evidence is compacted to fit a bounded token budget instead of overflowing TPM.
- Secrets are never returned to callers.
"""
from __future__ import annotations

import json
import os
import threading
import time

_CLIENT_LOCK = threading.Lock()
_CLIENTS: dict[str, object] = {}
_COOLDOWN_UNTIL: dict[tuple[str, str], float] = {}
_MAX_EVIDENCE_CHARS = int(os.getenv("AI_MAX_EVIDENCE_CHARS", "5000"))
_RETRY_ATTEMPTS = max(1, int(os.getenv("AI_RETRY_ATTEMPTS", "2")))

_GROQ_FALLBACK_MODELS = (
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-safeguard-20b",
    "openai/gpt-oss-20b",
)


def _configured(provider: str) -> bool:
    key = "GEMINI_API_KEY" if provider == "gemini" else "GROQ_API_KEY"
    return bool(os.getenv(key, "").strip())


def _raw_client(provider: str):
    with _CLIENT_LOCK:
        cached = _CLIENTS.get(provider)
        if cached:
            return cached
        if provider == "gemini":
            from google import genai

            client = genai.Client(api_key=os.environ["GEMINI_API_KEY"].strip())
        else:
            from groq import Groq

            client = Groq(api_key=os.environ["GROQ_API_KEY"].strip(), max_retries=0, timeout=20.0)
        _CLIENTS[provider] = client
        return client


def _models_for(provider: str) -> list[str]:
    if provider == "gemini":
        primary = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
        candidates = [primary, "gemini-2.0-flash"]
    else:
        primary = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()
        # Reasoning 20b often hits 8k TPM or returns empty content on short prompts; prefer high-success models.
        if primary == "openai/gpt-oss-20b":
            candidates = ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-safeguard-20b", primary]
        else:
            candidates = [primary, *_GROQ_FALLBACK_MODELS]
    out: list[str] = []
    for m in candidates:
        if m and m not in out:
            out.append(m)
    return out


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
    text = "{}"
    for string_cap, list_cap in ((2500, 35), (1400, 22), (800, 14), (450, 8), (240, 5)):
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


def _call(provider: str, model: str, prompt: str) -> str:
    client = _raw_client(provider)
    if provider == "gemini":
        response = client.models.generate_content(model=model, contents=prompt)
        return response.text or ""
    kwargs = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.2,
        "max_tokens": 650,
    }
    try:
        response = client.chat.completions.create(response_format={"type": "json_object"}, **kwargs)
    except Exception:
        response = client.chat.completions.create(**kwargs)
    msg = response.choices[0].message
    content = (msg.content or "").strip()
    if not content and hasattr(msg, "reasoning") and getattr(msg, "reasoning", None):
        content = str(getattr(msg, "reasoning"))
    return content


def _redact(message: str) -> str:
    for env in ("GEMINI_API_KEY", "GROQ_API_KEY"):
        secret = os.getenv(env, "").strip()
        if secret:
            message = message.replace(secret, "[redacted]")
    return message[:200]


def _run_prompt(prompt: str) -> tuple[dict, dict]:
    """Execute a JSON-returning prompt across Gemini and Groq model fallbacks."""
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

        for model in _models_for(provider):
            until = _COOLDOWN_UNTIL.get((provider, model), 0.0)
            if time.time() < until:
                errors.append(f"{provider}/{model}: cooling down after recent quota/config error")
                continue

            tag = f"{provider}:{model}"
            if tag not in attempted:
                attempted.append(tag)

            for attempt in range(1, _RETRY_ATTEMPTS + 1):
                try:
                    text = _call(provider, model, prompt)
                    parsed = _extract_json(text)
                    meta = {
                        "provider": provider,
                        "model": model,
                        "attempted_providers": attempted,
                        "latency_ms": round((time.perf_counter() - started) * 1000, 2),
                    }
                    return parsed, meta
                except Exception as exc:  # noqa: BLE001 - provider isolation
                    msg = str(exc)
                    errors.append(f"{provider}/{model} attempt {attempt}: {_redact(msg)}")
                    lower = msg.lower()
                    if "429" in lower or "rate limit" in lower or "too many requests" in lower:
                        _COOLDOWN_UNTIL[(provider, model)] = time.time() + 45.0
                        break
                    if "404" in lower or "401" in lower or "403" in lower or "not found" in lower or "decommissioned" in lower:
                        _COOLDOWN_UNTIL[(provider, model)] = time.time() + 300.0
                        break
                    if attempt < _RETRY_ATTEMPTS:
                        time.sleep(0.5 * attempt)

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
                         ["External LLM provider quota/auth unavailable; inspect provider keys or quotas."]),
        "confidence": "low",
        "evidence_used": [],
        "provider": "none",
        "attempted_providers": meta.get("attempted_providers", []),
        "latency_ms": meta.get("latency_ms", 0.0),
    }
