"""Deterministic market sentiment analyzer for Indian financial & national news headlines."""
from __future__ import annotations

import re

# Multi-word phrases checked first so context (e.g. "rate cut", "profit falls")
# overrides ambiguous individual words. Tuple: (phrase, weight, display_cue)
_PHRASES: list[tuple[str, int, str]] = [
    ("record high", 2, "record high"),
    ("all-time high", 2, "all-time high"),
    ("fresh high", 2, "fresh high"),
    ("52-week high", 2, "52-week high"),
    ("rate cut", 2, "rate cut"),
    ("repo rate cut", 2, "repo rate cut"),
    ("inflation cools", 2, "inflation cools"),
    ("inflation eases", 2, "inflation eases"),
    ("cpi eases", 2, "CPI eases"),
    ("deficit narrows", 2, "deficit narrows"),
    ("reserves increase", 2, "reserves increase"),
    ("reserves rise", 2, "reserves rise"),
    ("gdp growth", 2, "GDP growth"),
    ("profit jumps", 2, "profit jumps"),
    ("profit rises", 2, "profit rises"),
    ("profit surges", 2, "profit surges"),
    ("net profit up", 2, "net profit up"),
    ("revenue growth", 2, "revenue growth"),
    ("margin expansion", 2, "margin expansion"),
    ("order win", 2, "order win"),
    ("bags order", 2, "bags order"),
    ("wins contract", 2, "wins contract"),
    ("fii buying", 2, "FII buying"),
    ("dii buying", 2, "DII buying"),
    ("fii inflow", 2, "FII inflow"),
    ("rupee strengthens", 2, "rupee strengthens"),
    ("rupee rises", 2, "rupee rises"),
    ("tax relief", 2, "tax relief"),
    ("capex boost", 2, "capex boost"),
    ("bumper listing", 2, "bumper listing"),
    ("listing gain", 2, "listing gain"),
    ("record low", -2, "record low"),
    ("52-week low", -2, "52-week low"),
    ("rate hike", -2, "rate hike"),
    ("repo rate hike", -2, "repo rate hike"),
    ("inflation rises", -2, "inflation rises"),
    ("inflation surges", -2, "inflation surges"),
    ("cpi rises", -2, "CPI rises"),
    ("deficit widens", -2, "deficit widens"),
    ("current account deficit", -1, "current account deficit"),
    ("trade deficit", -1, "trade deficit"),
    ("profit falls", -2, "profit falls"),
    ("profit drops", -2, "profit drops"),
    ("profit slides", -2, "profit slides"),
    ("net loss", -2, "net loss"),
    ("loss widens", -2, "loss widens"),
    ("margin pressure", -2, "margin pressure"),
    ("fii selling", -2, "FII selling"),
    ("fii outflow", -2, "FII outflow"),
    ("rupee falls", -2, "rupee falls"),
    ("rupee weakens", -2, "rupee weakens"),
    ("rupee drops", -2, "rupee drops"),
    ("sebi ban", -2, "SEBI ban"),
    ("sebi action", -2, "SEBI action"),
    ("crude surges", -2, "crude surges"),
    ("oil spikes", -2, "oil spikes"),
    ("with correction", -1, "correction"),
    ("market correction", -2, "market correction"),
]

_POSITIVE_WORDS: dict[str, int] = {
    "surge": 2, "surges": 2, "surged": 2, "surging": 2,
    "rally": 2, "rallies": 2, "rallied": 2, "rallying": 2,
    "soar": 2, "soars": 2, "soared": 2,
    "jump": 2, "jumps": 2, "jumped": 2,
    "gain": 1, "gains": 1, "gained": 1,
    "climb": 1, "climbs": 1, "climbed": 1,
    "rise": 1, "rises": 1, "rising": 1, "rose": 1,
    "rebound": 2, "rebounds": 2, "rebounded": 2,
    "recover": 1, "recovers": 1, "recovery": 1,
    "outperform": 2, "outperforms": 2, "bullish": 2, "breakout": 2,
    "positive": 1, "optimism": 1, "optimistic": 1,
    "strong": 1, "stronger": 1, "robust": 1, "resilient": 1,
    "beat": 2, "beats": 2, "dividend": 1, "buyback": 2, "bonus": 1,
    "upgrade": 2, "upgrades": 2, "upgraded": 2,
    "inflow": 2, "inflows": 2, "oversubscribed": 2,
    "expansion": 1, "expand": 1, "expands": 1,
    "approval": 1, "approved": 1, "boost": 2, "boosts": 2,
    "growth": 1, "record": 1, "surplus": 2, "upside": 2, "uptick": 1,
    "ease": 1, "eases": 1, "easing": 1,
}

_NEGATIVE_WORDS: dict[str, int] = {
    "fall": -1, "falls": -1, "fell": -1, "falling": -1,
    "drop": -2, "drops": -2, "dropped": -2, "dropping": -2,
    "decline": -1, "declines": -1, "declined": -1,
    "plunge": -2, "plunges": -2, "plunged": -2,
    "crash": -2, "crashes": -2, "crashed": -2,
    "slump": -2, "slumps": -2, "slumped": -2,
    "tumble": -2, "tumbles": -2, "tumbled": -2,
    "slide": -2, "slides": -2, "slid": -2,
    "correction": -1, "selloff": -2, "bearish": -2,
    "weak": -1, "weaker": -1, "weakness": -1,
    "downside": -2, "rout": -2, "bleed": -2, "pressure": -1,
    "headwind": -1, "headwinds": -1, "volatility": -1, "volatile": -1,
    "outflow": -2, "outflows": -2,
    "miss": -2, "misses": -2, "missed": -2,
    "loss": -1, "losses": -1,
    "downgrade": -2, "downgrades": -2, "downgraded": -2,
    "slash": -2, "slashes": -2, "slashed": -2,
    "default": -2, "defaults": -2, "fraud": -2, "scam": -2,
    "probe": -1, "raid": -2, "penalty": -2, "fine": -1, "fined": -2,
    "layoff": -2, "layoffs": -2, "recall": -1,
    "delay": -1, "delays": -1, "delayed": -1,
    "halt": -2, "halted": -2, "suspended": -2, "underperform": -2,
    "tariff": -1, "tariffs": -1, "sanction": -2, "sanctions": -2,
    "war": -2, "conflict": -1, "slowdown": -2, "recession": -2,
    "concern": -1, "concerns": -1, "risk": -1, "risks": -1,
    "negative": -1, "warn": -1, "warns": -1, "warning": -1,
    "dies": -1, "dead": -1,
}

_NEGATIONS = {"no", "not", "never", "without", "avoids", "avoid", "halts", "curbs", "averts"}


def analyze_headline_sentiment(title: str) -> dict:
    """Classify a market/financial news headline as positive, negative, or neutral."""
    text = (title or "").strip()
    lower = text.lower()
    score = 0
    cues: list[str] = []

    masked = lower
    for phrase, weight, cue in _PHRASES:
        idx = masked.find(phrase)
        if idx != -1:
            prefix_words = re.findall(r"[a-z0-9-]+", masked[:idx])[-2:]
            negated = any(prev in _NEGATIONS for prev in prefix_words)
            effective = -weight if negated else weight
            score += effective
            cues.append(f"not {cue}" if negated else cue)
            masked = masked.replace(phrase, " ")

    tokens = re.findall(r"[a-z0-9-]+", masked)
    for idx, token in enumerate(tokens):
        word_score = _POSITIVE_WORDS.get(token) or _NEGATIVE_WORDS.get(token)
        if not word_score:
            continue
        window = tokens[max(0, idx - 2) : idx]
        negated = any(prev in _NEGATIONS for prev in window)
        effective = -word_score if negated else word_score
        score += effective
        cues.append(f"not {token}" if negated else token)

    if score >= 1:
        label = "positive"
        tag = "Positive for Market"
    elif score <= -1:
        label = "negative"
        tag = "Negative for Market"
    else:
        label = "neutral"
        tag = "Neutral"

    abs_score = abs(score)
    confidence = "high" if abs_score >= 3 else "medium" if abs_score >= 1 else "low"
    unique_cues = list(dict.fromkeys(cues))[:4]
    reason = f"Cues: {', '.join(unique_cues)}" if unique_cues else "Informational headline"

    return {
        "label": label,
        "tag": tag,
        "score": score,
        "confidence": confidence,
        "reason": reason,
    }


def summarize_sentiments(items: list[dict]) -> dict:
    """Aggregate positive/negative/neutral counts across a list of tagged news items."""
    pos = sum(1 for item in items if (item.get("sentiment") or {}).get("label") == "positive")
    neg = sum(1 for item in items if (item.get("sentiment") or {}).get("label") == "negative")
    neu = sum(1 for item in items if (item.get("sentiment") or {}).get("label") == "neutral")
    total = len(items)

    if pos > neg:
        overall_label = "positive"
        overall_tag = "Positive Bias"
    elif neg > pos:
        overall_label = "negative"
        overall_tag = "Negative Bias"
    else:
        overall_label = "neutral"
        overall_tag = "Balanced / Neutral"

    return {
        "positive": pos,
        "negative": neg,
        "neutral": neu,
        "total": total,
        "overall_label": overall_label,
        "overall_tag": overall_tag,
    }
