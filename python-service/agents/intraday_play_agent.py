"""Institutional Intraday 'Stock in Play' Equity Analyst.

Evaluates overnight news, corporate filings, earnings releases, price/volume
metrics (including RVOL, gap %, opening range, VWAP), and macro cues to emit
a strict 7-field JSON intraday verdict for Indian NSE/BSE stocks.
"""
from __future__ import annotations

import math
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any

from providers import quotes
from providers.ai_provider import ask_json, bounded_evidence_json
from providers.free_research_sources import fetch_monitoring_news
from providers.india_news import fetch_india_news_sections
from providers.market_clock import describe as market_describe

ALLOWED_IN_PLAY_STATUS = ("HIGH_CONVICTION", "WATCHLIST", "IGNORE")
ALLOWED_CATALYST_TYPES = ("EARNINGS", "ORDER_WIN", "REGULATORY", "MACRO", "BLOCK_DEAL", "NONE")
ALLOWED_DIRECTIONAL_BIAS = ("BULLISH", "BEARISH", "VOLATILE_TWO_WAY", "NEUTRAL")

_STOCK_SECTOR_MAP: dict[str, tuple[str, str]] = {
    "ITC": ("ITC Limited", "Consumer Staples"),
    "TCS": ("Tata Consultancy Services Limited", "Information Technology"),
    "INFY": ("Infosys Limited", "Information Technology"),
    "RELIANCE": ("Reliance Industries Limited", "Energy & Telecom"),
    "HDFCBANK": ("HDFC Bank Limited", "Banking & Finance"),
    "ICICIBANK": ("ICICI Bank Limited", "Banking & Finance"),
    "SBIN": ("State Bank of India", "Banking & Finance"),
    "BHARTIARTL": ("Bharti Airtel Limited", "Telecom"),
    "LT": ("Larsen & Toubro Limited", "Infrastructure & Engineering"),
    "HINDUNILVR": ("Hindustan Unilever Limited", "Consumer Staples"),
    "KOTAKBANK": ("Kotak Mahindra Bank Limited", "Banking & Finance"),
    "AXISBANK": ("Axis Bank Limited", "Banking & Finance"),
    "BAJFINANCE": ("Bajaj Finance Limited", "Financial Services"),
    "MARUTI": ("Maruti Suzuki India Limited", "Automobiles"),
    "TATAMOTORS": ("Tata Motors Limited", "Automobiles"),
    "TATASTEEL": ("Tata Steel Limited", "Metals & Mining"),
    "SUNPHARMA": ("Sun Pharmaceutical Industries Limited", "Healthcare & Pharma"),
    "TITAN": ("Titan Company Limited", "Consumer Discretionary"),
    "ASIANPAINT": ("Asian Paints Limited", "Materials"),
    "WIPRO": ("Wipro Limited", "Information Technology"),
    "HCLTECH": ("HCL Technologies Limited", "Information Technology"),
    "NTPC": ("NTPC Limited", "Utilities"),
    "POWERGRID": ("Power Grid Corporation of India Limited", "Utilities"),
    "ONGC": ("Oil and Natural Gas Corporation Limited", "Energy"),
    "COALINDIA": ("Coal India Limited", "Metals & Mining"),
    "ADANIENT": ("Adani Enterprises Limited", "Conglomerate"),
    "ADANIPORTS": ("Adani Ports and Special Economic Zone Limited", "Infrastructure"),
    "ULTRACEMCO": ("UltraTech Cement Limited", "Materials"),
    "NESTLEIND": ("Nestle India Limited", "Consumer Staples"),
    "JSWSTEEL": ("JSW Steel Limited", "Metals & Mining"),
    "ZOMATO": ("Eternal Limited (Zomato)", "Consumer Tech"),
    "DMART": ("Avenue Supermarts Limited", "Retail"),
}

_CATALYST_PATTERNS: list[tuple[str, tuple[str, ...]]] = [
    ("EARNINGS", ("earnings", "q1", "q2", "q3", "q4", "quarter", "results", "profit", "revenue", "ebitda", "guidance", "margin")),
    ("ORDER_WIN", ("order", "contract", "deal", "award", "loa", "partnership", "tie-up", "acquisition", "m&a", "buyout", "merger")),
    ("BLOCK_DEAL", ("block deal", "bulk deal", "stake sale", "promoter", "fii", "qip", "offer for sale", "ofs")),
    ("REGULATORY", ("sebi", "rbi", "fda", "usfda", "approval", "penalty", "fine", "probe", "notice", "cfo", "ceo", "resign", "appointed", "court")),
    ("MACRO", ("rbi", "mpc", "fed", "cpi", "gdp", "crude", "oil", "tariff", "inflation", "rupee", "inr", "budget", "gst")),
]


def _clean_symbol(symbol: str) -> str:
    cleaned = re.sub(r"\.(NS|BO)$", "", str(symbol or "").strip().upper())
    if not cleaned or not re.fullmatch(r"[A-Z0-9&._-]{1,24}", cleaned):
        raise ValueError("Invalid NSE/BSE stock symbol")
    return cleaned


def _safe_float(value: Any) -> float | None:
    try:
        num = float(value)
        return num if math.isfinite(num) else None
    except (TypeError, ValueError):
        return None


def _round(value: float | None, digits: int = 2) -> float | None:
    return round(value, digits) if value is not None else None


def _compute_intraday_metrics(quote: dict, candles: list[dict] | None = None) -> dict[str, Any]:
    """Derive RVOL, gap %, day range %, and intraday VWAP / opening range."""
    price = _safe_float(quote.get("price"))
    prev_close = _safe_float(quote.get("previous_close"))
    day_open = _safe_float(quote.get("day_open"))
    day_high = _safe_float(quote.get("day_high"))
    day_low = _safe_float(quote.get("day_low"))
    volume = _safe_float(quote.get("volume"))
    avg_vol = _safe_float(quote.get("avg_volume_20d"))

    rvol = _round(volume / avg_vol, 2) if (volume is not None and avg_vol and avg_vol > 0) else None
    gap_pct = _round(((day_open - prev_close) / prev_close) * 100.0, 2) if (day_open is not None and prev_close) else None
    day_range_pct = _round(((day_high - day_low) / prev_close) * 100.0, 2) if (
        day_high is not None and day_low is not None and prev_close
    ) else None

    vwap = None
    orb_high = None
    orb_low = None
    if candles:
        valid = [c for c in candles if _safe_float(c.get("h")) is not None and _safe_float(c.get("l")) is not None and _safe_float(c.get("c")) is not None]
        if valid:
            first_three = valid[:3]
            orb_high = _round(max(float(c["h"]) for c in first_three))
            orb_low = _round(min(float(c["l"]) for c in first_three))
            pv_sum = 0.0
            v_sum = 0.0
            for bar in valid:
                vol = _safe_float(bar.get("v"))
                if vol and vol > 0:
                    typical = (float(bar["h"]) + float(bar["l"]) + float(bar["c"])) / 3.0
                    pv_sum += typical * vol
                    v_sum += vol
            if v_sum > 0:
                vwap = _round(pv_sum / v_sum, 2)

    return {
        "price": _round(price),
        "previous_close": _round(prev_close),
        "day_open": _round(day_open),
        "day_high": _round(day_high),
        "day_low": _round(day_low),
        "change": _round(_safe_float(quote.get("change"))),
        "change_pct": _round(_safe_float(quote.get("change_pct"))),
        "gap_pct": gap_pct,
        "day_range_pct": day_range_pct,
        "volume": int(volume) if volume is not None else None,
        "avg_volume_20d": int(avg_vol) if avg_vol is not None else None,
        "rvol": rvol,
        "rvol_abnormal": bool(rvol is not None and rvol >= 2.0),
        "rsi14": _round(_safe_float(quote.get("rsi14")), 1),
        "ma20": _round(_safe_float(quote.get("ma20"))),
        "vwap": vwap,
        "opening_range_high": orb_high,
        "opening_range_low": orb_low,
        "year_high": _round(_safe_float(quote.get("year_high"))),
        "year_low": _round(_safe_float(quote.get("year_low"))),
        "as_of": quote.get("as_of"),
        "market_state": quote.get("market_state"),
        "provider": quote.get("provider"),
        "delay_seconds": quote.get("delay_seconds"),
    }


def _normalize_enum(value: Any, allowed: tuple[str, ...], default: str) -> str:
    text = str(value or "").strip().upper().replace(" ", "_").replace("-", "_")
    if text in allowed:
        return text
    for option in allowed:
        if option in text:
            return option
    return default


def _normalize_verdict(raw: dict[str, Any], ticker: str) -> dict[str, str]:
    return {
        "ticker": str(raw.get("ticker") or ticker).strip().upper() or ticker,
        "in_play_status": _normalize_enum(raw.get("in_play_status"), ALLOWED_IN_PLAY_STATUS, "WATCHLIST"),
        "catalyst_type": _normalize_enum(raw.get("catalyst_type"), ALLOWED_CATALYST_TYPES, "NONE"),
        "directional_bias": _normalize_enum(raw.get("directional_bias"), ALLOWED_DIRECTIONAL_BIAS, "NEUTRAL"),
        "catalyst_summary": str(raw.get("catalyst_summary") or "No decisive intraday catalyst identified.").strip(),
        "key_risk_or_trap": str(raw.get("key_risk_or_trap") or "Watch for low relative volume or fade near opening range extremes.").strip(),
        "intraday_execution_note": str(raw.get("intraday_execution_note") or "Wait for Opening Range Breakout/Breakdown with VWAP confirmation.").strip(),
    }


def _infer_catalyst_type(headlines: list[dict[str, Any]], custom_news: str | None) -> str:
    corpus = " ".join([str(item.get("title") or "") for item in headlines] + ([custom_news] if custom_news else [])).lower()
    for c_type, keywords in _CATALYST_PATTERNS:
        if any(word in corpus for word in keywords):
            return c_type
    return "NONE"


def _deterministic_verdict(
    ticker: str,
    metrics: dict[str, Any],
    headlines: list[dict[str, Any]],
    custom_news: str | None = None,
) -> dict[str, str]:
    """Rule-based fallback when AI keys are missing or providers fail."""
    rvol = metrics.get("rvol")
    change_pct = metrics.get("change_pct") or 0.0
    gap_pct = metrics.get("gap_pct") or 0.0
    range_pct = metrics.get("day_range_pct") or 0.0
    catalyst_type = _infer_catalyst_type(headlines, custom_news)

    has_news = len(headlines) > 0 or bool(custom_news and custom_news.strip())
    abnormal_vol = rvol is not None and rvol >= 2.0
    strong_move = abs(change_pct) >= 2.0 or abs(gap_pct) >= 1.5

    if abnormal_vol and (strong_move or catalyst_type != "NONE"):
        status = "HIGH_CONVICTION"
    elif (rvol is not None and rvol >= 1.3) or abs(change_pct) >= 1.0 or catalyst_type != "NONE":
        status = "WATCHLIST"
    else:
        status = "IGNORE"

    if change_pct >= 1.0 and gap_pct <= -0.5:
        bias = "VOLATILE_TWO_WAY"
    elif change_pct <= -1.0 and gap_pct >= 0.5:
        bias = "VOLATILE_TWO_WAY"
    elif change_pct >= 0.75:
        bias = "BULLISH"
    elif change_pct <= -0.75:
        bias = "BEARISH"
    elif range_pct >= 2.5:
        bias = "VOLATILE_TWO_WAY"
    else:
        bias = "NEUTRAL"

    top_headline = headlines[0]["title"] if headlines else (custom_news[:120] if custom_news else "No fresh stock-specific headline found")
    rvol_str = f"{rvol:.2f}x" if rvol is not None else "unavailable"
    catalyst_summary = (
        f"{ticker} shows {change_pct:+.2f}% move (gap {gap_pct:+.2f}%) with RVOL {rvol_str}; "
        f"latest news context: {top_headline}."
    )
    key_risk = (
        "AI provider unavailable—verdict derived from deterministic price/volume & RSS cues only. "
        + ("Low/normal RVOL increases chop and fakeout risk." if not abnormal_vol else "Extended intraday move risks mean-reversion toward VWAP.")
    )
    orb_hi = metrics.get("opening_range_high")
    orb_lo = metrics.get("opening_range_low")
    vwap = metrics.get("vwap")
    levels = []
    if orb_hi is not None and orb_lo is not None:
        levels.append(f"ORB {orb_lo}-{orb_hi}")
    if vwap is not None:
        levels.append(f"VWAP {vwap}")
    level_hint = ", ".join(levels) if levels else "Opening Range and VWAP"
    exec_note = (
        f"Monitor {level_hint} with volume confirmation"
        + (" before taking continuation trades." if has_news else "; avoid forcing trades without RVOL > 2.0 expansion.")
    )
    return {
        "ticker": ticker,
        "in_play_status": status,
        "catalyst_type": catalyst_type,
        "directional_bias": bias,
        "catalyst_summary": catalyst_summary,
        "key_risk_or_trap": key_risk,
        "intraday_execution_note": exec_note,
    }


def build_stock_in_play_prompt(
    ticker: str,
    sector: str,
    news_feed: Any,
    market_data: Any,
    macro_context: Any,
) -> str:
    """Render the institutional intraday equity analyst prompt with bounded JSON evidence."""
    news_str = news_feed if isinstance(news_feed, str) else bounded_evidence_json({"headlines": news_feed})
    market_str = market_data if isinstance(market_data, str) else bounded_evidence_json(market_data)
    macro_str = macro_context if isinstance(macro_context, str) else bounded_evidence_json(macro_context)

    return f"""Role: You are an institutional intraday equity analyst. Your objective is to evaluate overnight news, corporate filings, earnings releases, and macroeconomic data for a given stock or watchlist to determine if it qualifies as a high-probability "Stock in Play" for today's intraday session.

Input Data Provided:
- Ticker & Sector: {ticker} ({sector})
- Overnight News / Exchange Filings: {news_str}
- Pre-Market / Recent Price & Volume Metrics: {market_str}
- Macro & Global Cues: {macro_str}

Analysis Rules:
1. Ignore long-term valuation metrics (5-year P/E, DCF, historical balance sheet ratios) unless directly tied to an immediate solvency crisis or buyout.
2. Focus strictly on immediate price catalysts that force institutional re-pricing today:
   - Earnings surprises & forward guidance revisions (prioritize guidance over past profit).
   - Major order wins, M&A, strategic partnerships, or block/bulk institutional deals.
   - Regulatory approvals/penalties, management shakeups, or legal shocks.
   - Sector-wide macro triggers (RBI/Fed policy, CPI/GDP prints, crude oil, or USD/INR shifts).
3. Assess liquidity and float sensitivity: Flag if the catalyst is strong enough to generate abnormal relative volume (RVOL > 2.0) and clean intraday range expansion.
4. Distinguish between priced-in news ("sell the news" risk) and genuine shock catalysts.
5. Use ONLY the supplied input data. Never invent prices, percentages, filings, or events.

Output Format (Strict JSON only, no markdown fences):
{{
  "ticker": "{ticker}",
  "in_play_status": "HIGH_CONVICTION | WATCHLIST | IGNORE",
  "catalyst_type": "EARNINGS | ORDER_WIN | REGULATORY | MACRO | BLOCK_DEAL | NONE",
  "directional_bias": "BULLISH | BEARISH | VOLATILE_TWO_WAY | NEUTRAL",
  "catalyst_summary": "1-2 concise sentences explaining why institutional desks will trade this today.",
  "key_risk_or_trap": "Identify potential traps (e.g., strong profit but weak forward guidance, or low liquidity).",
  "intraday_execution_note": "Specific confirmation to watch at market open (e.g., Opening Range Breakout above pre-market high, VWAP hold, or fade on exhaustion)."
}}"""


def analyze_stock_in_play(
    symbol: str,
    *,
    sector: str | None = None,
    news_feed: str | None = None,
    market_data: str | None = None,
    macro_context: str | None = None,
    refresh: bool = False,
) -> dict[str, Any]:
    """Collect live intraday metrics, news & macro cues, then run the Stock in Play analyst."""
    ticker = _clean_symbol(symbol)
    dir_entry = _STOCK_SECTOR_MAP.get(ticker)
    company_name = dir_entry[0] if dir_entry else None
    resolved_sector = (sector or "").strip() or (dir_entry[1] if dir_entry else "Indian Equity (NSE/BSE)")

    quote = quotes.get_quote(ticker, include_technicals=True, max_age_seconds=(0 if refresh else None))
    candles_payload: dict[str, Any] = {}
    try:
        candles_payload = quotes.get_candles(ticker, interval="5m", range_="1d")
    except Exception:
        candles_payload = {}

    metrics = _compute_intraday_metrics(quote, candles=candles_payload.get("candles") or [])

    raw_news, news_status = fetch_monitoring_news(ticker, company_name=company_name)
    headlines = [
        {
            "title": item.get("title"),
            "publisher": item.get("publisher"),
            "published_at": item.get("published_at"),
            "url": item.get("url"),
            "sentiment": (item.get("sentiment") or {}).get("label"),
        }
        for item in (raw_news or [])[:12]
    ]

    try:
        overview = quotes.get_india_overview(force=refresh)
    except Exception:
        overview = {"indices": [], "market_state": quote.get("market_state")}

    macro_news_items: list[dict[str, Any]] = []
    try:
        mkt_news = fetch_india_news_sections(section="markets", limit=4, force_refresh=refresh)
        eco_news = fetch_india_news_sections(section="economy", limit=3, force_refresh=refresh)
        for sec in (mkt_news.get("sections") or []) + (eco_news.get("sections") or []):
            for item in sec.get("items") or []:
                macro_news_items.append({
                    "section": sec.get("title"),
                    "title": item.get("title"),
                    "publisher": item.get("publisher"),
                    "published_at": item.get("published_at"),
                })
    except Exception:
        pass

    indices_summary = [
        {
            "symbol": idx.get("symbol"),
            "price": idx.get("price"),
            "change_pct": idx.get("change_pct"),
        }
        for idx in (overview.get("indices") or [])
    ]

    effective_news: Any = news_feed.strip() if (news_feed and news_feed.strip()) else headlines
    effective_market: Any = (
        {"live_metrics": metrics, "custom_notes": market_data.strip()}
        if (market_data and market_data.strip())
        else metrics
    )
    effective_macro: Any = (
        {"india_indices": indices_summary, "macro_headlines": macro_news_items[:6], "custom_macro": macro_context.strip()}
        if (macro_context and macro_context.strip())
        else {"market_clock": market_describe(), "india_indices": indices_summary, "macro_headlines": macro_news_items[:6]}
    )

    prompt = build_stock_in_play_prompt(
        ticker=ticker,
        sector=resolved_sector,
        news_feed=effective_news,
        market_data=effective_market,
        macro_context=effective_macro,
    )
    raw_ai, meta = ask_json(prompt)
    if raw_ai is not None:
        verdict = _normalize_verdict(raw_ai, ticker)
        used_fallback = False
    else:
        verdict = _deterministic_verdict(ticker, metrics, headlines, custom_news=news_feed)
        used_fallback = True

    return {
        "verdict": verdict,
        "sector": resolved_sector,
        "company_name": company_name,
        "metrics": metrics,
        "headlines": headlines,
        "news_status": news_status,
        "macro_snapshot": {
            "indices": indices_summary,
            "headlines": macro_news_items[:6],
        },
        "meta": {
            "provider": "deterministic" if used_fallback else meta.get("provider"),
            "model": meta.get("model"),
            "attempted_providers": meta.get("attempted_providers", []),
            "provider_errors": meta.get("errors", []) if used_fallback else [],
            "latency_ms": meta.get("latency_ms"),
            "fallback": used_fallback,
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        },
    }


_STATUS_RANK = {"HIGH_CONVICTION": 0, "WATCHLIST": 1, "IGNORE": 2}


def scan_watchlist_in_play(symbols: list[str], refresh: bool = False) -> dict[str, Any]:
    """Evaluate a watchlist of symbols concurrently and rank by intraday conviction."""
    cleaned: list[str] = []
    seen: set[str] = set()
    for sym in symbols:
        try:
            clean = _clean_symbol(sym)
        except ValueError:
            continue
        if clean not in seen:
            seen.add(clean)
            cleaned.append(clean)
    cleaned = cleaned[:15]

    if not cleaned:
        return {
            "results": [],
            "errors": [],
            "scanned_at_utc": datetime.now(timezone.utc).isoformat(),
            "market_clock": market_describe(),
        }

    results: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []

    def _run_one(sym: str) -> tuple[str, dict[str, Any] | None, str | None]:
        try:
            return sym, analyze_stock_in_play(sym, refresh=refresh), None
        except Exception as exc:  # noqa: BLE001
            return sym, None, str(exc)[:200]

    with ThreadPoolExecutor(max_workers=min(4, len(cleaned)), thread_name_prefix="in-play") as pool:
        for sym, payload, err in pool.map(_run_one, cleaned):
            if payload is not None:
                results.append(payload)
            elif err:
                errors.append({"symbol": sym, "error": err})

    results.sort(
        key=lambda item: (
            _STATUS_RANK.get(item["verdict"]["in_play_status"], 9),
            -(item["metrics"].get("rvol") or 0.0),
            -abs(item["metrics"].get("change_pct") or 0.0),
        )
    )
    return {
        "results": results,
        "errors": errors,
        "scanned_at_utc": datetime.now(timezone.utc).isoformat(),
        "market_clock": market_describe(),
    }
