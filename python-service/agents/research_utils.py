"""Deterministic evidence helpers shared by MarketLens research agents."""
from __future__ import annotations
from datetime import datetime, timezone
import math


def finite(value):
    try:
        number = float(value)
        return number if math.isfinite(number) else None
    except (TypeError, ValueError):
        return None


def pct_change(new, old):
    new, old = finite(new), finite(old)
    if new is None or old in (None, 0):
        return None
    return (new / old - 1) * 100


def fundamentals_snapshot(pack):
    f = pack.get("fundamentals", {}) or {}
    pnl = f.get("three_year_pnl", []) or []
    # Provider order is newest-first in the current market-data adapter.
    latest = pnl[0] if pnl else {}
    prior = pnl[1] if len(pnl) > 1 else {}
    trends = {}
    for key in ("revenue", "net_income"):
        trends[key] = {
            "latest_period": latest.get("period"),
            "previous_period": prior.get("period"),
            "latest_value": finite(latest.get(key)),
            "previous_value": finite(prior.get(key)),
            "change_pct": pct_change(latest.get(key), prior.get(key)),
        }
    q = f.get("quarterly_results", []) or []
    q_latest = q[0] if q else {}
    q_prior = q[1] if len(q) > 1 else {}
    return {
        "annual_trends": trends,
        "latest_quarter": q_latest,
        "previous_quarter": q_prior,
        "quarterly_revenue_change_pct": pct_change(q_latest.get("revenue"), q_prior.get("revenue")),
        "quarterly_net_income_change_pct": pct_change(q_latest.get("net_income"), q_prior.get("net_income")),
        "eps_reported_basic": finite(f.get("basic_eps_reported")),
        "eps_calculated_basic": finite(f.get("basic_eps_calculated")),
        "eps_reported_diluted": finite(f.get("diluted_eps_reported")),
        "eps_calculated_diluted": finite(f.get("diluted_eps_calculated")),
        "pe": finite(f.get("pe")), "industry_pe": finite(f.get("industry_pe")),
        "sector_index_pe_proxy": finite(f.get("sector_index_pe")),
        "roe_pct": finite(f.get("roe_pct")), "roce_pct": finite(f.get("roce_pct")),
        "debt_to_equity": finite(f.get("debt_to_equity")),
        "net_debt": finite(f.get("net_debt")), "operating_cash_flow": finite(f.get("operating_cash_flow")),
        "free_cash_flow": finite(f.get("free_cash_flow")),
        "dividend_yield_pct": finite((f.get("dividends") or {}).get("trailing_12m_yield_pct")),
    }


def technical_snapshot(pack):
    market = pack.get("market", {}) or {}
    tech = pack.get("technicals", {}) or {}
    price, ma50, ma200, rsi = map(finite, (market.get("price"), tech.get("ma50"), tech.get("ma200"), tech.get("rsi14")))
    signals = []
    if price is not None and ma50 is not None:
        signals.append("price_above_ma50" if price > ma50 else "price_below_ma50")
    if price is not None and ma200 is not None:
        signals.append("price_above_ma200" if price > ma200 else "price_below_ma200")
    if ma50 is not None and ma200 is not None:
        signals.append("ma50_above_ma200" if ma50 > ma200 else "ma50_below_ma200")
    if rsi is not None:
        signals.append("rsi_overbought_zone" if rsi >= 70 else "rsi_oversold_zone" if rsi <= 30 else "rsi_neutral_zone")
    return {
        "price": price, "previous_close": finite(market.get("previous_close")),
        "daily_change_pct": finite(market.get("change_pct")), "ma50": ma50, "ma200": ma200,
        "rsi14": rsi, "history_points": tech.get("history_points"), "deterministic_signals": signals,
        "rsi_convention": "RSI >= 70 overbought zone; RSI <= 30 oversold zone; neither is a standalone trade signal.",
    }


def news_snapshot(pack):
    company = (pack.get("company", {}) or {}).get("name", "")
    symbol = pack.get("symbol", "")
    rows, seen = [], set()
    for item in (pack.get("news", []) or [])[:40]:
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        key = title.casefold()
        if key in seen:
            continue
        seen.add(key)
        publisher = item.get("publisher") or item.get("source") or "Publisher not supplied"
        rows.append({"title": title, "publisher": publisher, "published_at": item.get("published_at") or item.get("published") or item.get("providerPublishTime"),
                     "url": item.get("url") or item.get("link"), "discovery_source": item.get("discovery_source") or item.get("source") or "Yahoo Finance / RSS feed",
                     "article_body_verified": False})
    return {"company": company, "symbol": symbol, "headline_count": len(rows), "headlines": rows,
            "limitations": ["Headlines are discovery evidence, not verified article-body content.", "Sentiment is not a measured market-impact estimate."]}


def deterministic_risk_flags(pack):
    f = pack.get("fundamentals", {}) or {}
    q = pack.get("data_quality", {}) or {}
    t = technical_snapshot(pack)
    flags = []
    if t["rsi14"] is not None and t["rsi14"] >= 70:
        flags.append({"type": "technical_momentum", "severity": "moderate", "finding": f"RSI-14 is {t['rsi14']:.2f}, in the conventional overbought zone; this is not a sell signal by itself."})
    if finite(f.get("debt_to_equity")) is not None and finite(f.get("debt_to_equity")) > 1:
        flags.append({"type": "leverage", "severity": "review", "finding": "Debt-to-equity exceeds 1.0 using the supplied provider fields; verify definitions and reporting basis."})
    if finite(f.get("operating_cash_flow")) is not None and finite(f.get("operating_cash_flow")) < 0:
        flags.append({"type": "cash_flow", "severity": "review", "finding": "Latest supplied operating cash flow is negative; confirm period and statement source."})
    if finite(f.get("pe")) is not None and finite(f.get("pe")) <= 0:
        flags.append({"type": "valuation_data", "severity": "data_warning", "finding": "P/E is non-positive and should not be interpreted as a conventional earnings multiple."})
    if not pack.get("official_financial_filings"):
        flags.append({"type": "filing_coverage", "severity": "data_gap", "finding": "No uploaded official financial XBRL filing is present in this research payload."})
    if q.get("known_gaps"):
        flags.append({"type": "data_quality", "severity": "disclosure", "finding": f"{len(q['known_gaps'])} known data limitations are recorded."})
    return flags


def confidence_from_coverage(present, total):
    ratio = present / total if total else 0
    return "high" if ratio >= .8 else "medium" if ratio >= .5 else "low"
