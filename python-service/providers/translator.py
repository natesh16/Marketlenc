"""Fast English <-> Tamil headline & summary translator with caching and AI fallback."""
from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor

import requests

from providers.ai_provider import ask_json

_LOCK = threading.Lock()
_CACHE: dict[tuple[str, str, str], tuple[float, str]] = {}
_CACHE_TTL_SECONDS = 6 * 3600
_MAX_CACHE_ITEMS = 2500
_GTX_URL = "https://translate.googleapis.com/translate_a/single"
_ALLOWED_LANGS = {"en", "ta"}


def _cache_get(source: str, target: str, text: str) -> str | None:
    key = (source, target, text)
    with _LOCK:
        hit = _CACHE.get(key)
        if not hit:
            return None
        ts, translated = hit
        if time.time() - ts > _CACHE_TTL_SECONDS:
            _CACHE.pop(key, None)
            return None
        return translated


def _cache_put(source: str, target: str, text: str, translated: str) -> None:
    with _LOCK:
        if len(_CACHE) >= _MAX_CACHE_ITEMS:
            oldest = next(iter(_CACHE))
            _CACHE.pop(oldest, None)
        _CACHE[(source, target, text)] = (time.time(), translated)


def _translate_one_gtx(text: str, source: str, target: str) -> str | None:
    try:
        resp = requests.get(
            _GTX_URL,
            params={"client": "gtx", "sl": source, "tl": target, "dt": "t", "q": text},
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=6.0,
        )
        if not resp.ok:
            return None
        data = resp.json()
        if not isinstance(data, list) or not data or not isinstance(data[0], list):
            return None
        translated = "".join(str(part[0]) for part in data[0] if isinstance(part, list) and part and part[0])
        cleaned = translated.strip()
        return cleaned or None
    except Exception:
        return None


def _translate_batch_ai(texts: list[str], source: str, target: str) -> dict[str, str]:
    if not texts:
        return {}
    lang_name = "Tamil" if target == "ta" else "English"
    src_name = "English" if source == "en" else "Tamil"
    numbered = {str(i): t for i, t in enumerate(texts)}
    prompt = (
        f"Translate each {src_name} financial news headline or cue into clear, natural {lang_name}. "
        "Keep proper nouns, stock tickers, numbers, and abbreviations (RBI, SEBI, NSE, BSE, Nifty, Sensex, GDP, IPO) accurate. "
        'Return valid JSON only with key "translations" mapping each string index ("0", "1", ...) to its translated text. '
        f"Input: {numbered}"
    )
    parsed, _meta = ask_json(prompt)
    if not isinstance(parsed, dict) or not isinstance(parsed.get("translations"), dict):
        return {}
    out: dict[str, str] = {}
    raw_map = parsed["translations"]
    for i, orig in enumerate(texts):
        val = raw_map.get(str(i))
        if isinstance(val, str) and val.strip():
            out[orig] = val.strip()
    return out


def translate_texts(texts: list[str], source: str = "en", target: str = "ta") -> dict:
    src = source.strip().lower() if source else "en"
    tgt = target.strip().lower() if target else "ta"
    if src not in _ALLOWED_LANGS or tgt not in _ALLOWED_LANGS:
        raise ValueError("Only 'en' and 'ta' translations are supported")

    unique: list[str] = []
    seen: set[str] = set()
    for raw in texts[:80]:
        cleaned = str(raw or "").strip()[:600]
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            unique.append(cleaned)

    if not unique or src == tgt:
        return {
            "source": src,
            "target": tgt,
            "translations": {t: t for t in unique},
            "provider": "identity",
        }

    translations: dict[str, str] = {}
    missing: list[str] = []
    for item in unique:
        hit = _cache_get(src, tgt, item)
        if hit is not None:
            translations[item] = hit
        else:
            missing.append(item)

    provider_used = "cache"
    if missing:
        still_missing: list[str] = []
        with ThreadPoolExecutor(max_workers=min(6, len(missing))) as pool:
            results = list(pool.map(lambda t: _translate_one_gtx(t, src, tgt), missing))
        for orig, translated in zip(missing, results):
            if translated:
                translations[orig] = translated
                _cache_put(src, tgt, orig, translated)
                provider_used = "google-translate"
            else:
                still_missing.append(orig)

        if still_missing:
            ai_map = _translate_batch_ai(still_missing, src, tgt)
            for orig in still_missing:
                if orig in ai_map:
                    translations[orig] = ai_map[orig]
                    _cache_put(src, tgt, orig, ai_map[orig])
                    provider_used = "ai-fallback" if provider_used == "cache" else f"{provider_used}+ai"

    return {
        "source": src,
        "target": tgt,
        "translations": translations,
        "provider": provider_used,
    }
