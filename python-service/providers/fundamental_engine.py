"""Deterministic Fundamental Analysis Engine (ratios, 100-pt scorecard, risk flags)."""
from __future__ import annotations

import math
import threading
import time
from datetime import datetime, timezone

from providers import market_data

_CACHE_LOCK = threading.Lock()
_CACHE: dict[str, tuple[float, dict]] = {}
_TTL_SECONDS = 900  # 15 minutes


def _num(value) -> float | None:
    try:
        n = float(value)
        return n if math.isfinite(n) else None
    except (TypeError, ValueError):
        return None


def _round(value: float | None, digits: int = 2) -> float | None:
    return round(value, digits) if value is not None and math.isfinite(value) else None


def _pct_change(current: float | None, previous: float | None) -> float | None:
    if current is None or previous is None or previous == 0:
        return None
    if previous < 0:
        # Use abs(previous) so moving from -100 to -50 is +50% improvement, not negative.
        return (current - previous) / abs(previous) * 100.0
    return (current - previous) / previous * 100.0


def _ratio(numerator: float | None, denominator: float | None) -> float | None:
    if numerator is None or denominator is None or denominator == 0:
        return None
    return numerator / denominator


def _pct_ratio(numerator: float | None, denominator: float | None) -> float | None:
    r = _ratio(numerator, denominator)
    return r * 100.0 if r is not None else None


def compute_fundamental_analysis(pack: dict) -> dict:
    """Compute ratios, scorecard, and risk assessment from a market_data pack."""
    symbol = str(pack.get("symbol") or "").upper()
    company = pack.get("company", {}) or {}
    market = pack.get("market", {}) or {}
    f = pack.get("fundamentals", {}) or {}
    sh = pack.get("shareholding", {}) or {}

    pnl: list[dict] = list(f.get("annual_pnl") or f.get("three_year_pnl") or [])
    quarters: list[dict] = list(f.get("quarterly_results") or [])
    latest = pnl[0] if pnl else {}
    prior = pnl[1] if len(pnl) > 1 else {}
    q_latest = quarters[0] if quarters else {}
    q_prior = quarters[1] if len(quarters) > 1 else {}

    rev_now, rev_prev = _num(latest.get("revenue")), _num(prior.get("revenue"))
    ni_now, ni_prev = _num(latest.get("net_income")), _num(prior.get("net_income"))
    ebit_now = _num(latest.get("ebit") or latest.get("operating_income"))
    ebit_prev = _num(prior.get("ebit") or prior.get("operating_income"))
    eps_now = _num(latest.get("eps") or f.get("basic_eps_reported") or f.get("basic_eps_calculated"))
    eps_prev = _num(prior.get("eps"))

    q_rev_now, q_rev_prev = _num(q_latest.get("revenue")), _num(q_prior.get("revenue"))
    q_ni_now, q_ni_prev = _num(q_latest.get("net_income")), _num(q_prior.get("net_income"))

    total_assets = _num(f.get("total_assets"))
    equity = _num(f.get("equity"))
    total_debt = _num(f.get("total_debt"))
    net_debt = _num(f.get("net_debt"))
    cash_eq = _num(f.get("cash_and_equivalents"))
    ocf = _num(f.get("operating_cash_flow"))
    fcf = _num(f.get("free_cash_flow"))
    pe = _num(f.get("pe"))
    industry_pe = _num(f.get("industry_pe"))
    roe = _num(f.get("roe_pct"))
    roce = _num(f.get("roce_pct"))
    debt_to_equity = _num(f.get("debt_to_equity"))
    market_cap = _num(company.get("market_cap"))
    price = _num(market.get("price"))
    book_value_per_share = _num(f.get("book_value_per_share"))

    # Ratios
    growth = {
        "revenue_growth_yoy_pct": _round(_pct_change(rev_now, rev_prev)),
        "quarterly_revenue_growth_pct": _round(_pct_change(q_rev_now, q_rev_prev)),
        "net_profit_growth_yoy_pct": _round(_pct_change(ni_now, ni_prev)),
        "quarterly_net_profit_growth_pct": _round(_pct_change(q_ni_now, q_ni_prev)),
        "operating_profit_growth_yoy_pct": _round(_pct_change(ebit_now, ebit_prev)),
        "eps_growth_yoy_pct": _round(_pct_change(eps_now, eps_prev)),
    }
    profitability = {
        "operating_margin_pct": _round(_pct_ratio(ebit_now, rev_now)),
        "net_profit_margin_pct": _round(_pct_ratio(ni_now, rev_now)),
        "roe_pct": _round(roe),
        "roce_pct": _round(roce),
        "roa_pct": _round(_pct_ratio(ni_now, total_assets)),
    }
    pb = _round(_ratio(market_cap, equity)) if equity and equity > 0 else None
    earnings_yield = _round(100.0 / pe) if pe and pe > 0 else None
    valuation = {
        "pe": _round(pe),
        "industry_pe": _round(industry_pe),
        "pb": pb,
        "earnings_yield_pct": earnings_yield,
        "market_cap_to_sales": _round(_ratio(market_cap, rev_now)),
        "dividend_yield_pct": _round(_num((f.get("dividends") or {}).get("trailing_12m_yield_pct"))),
    }
    health = {
        "debt_to_equity": _round(debt_to_equity),
        "total_debt": total_debt,
        "net_debt": net_debt,
        "cash_and_equivalents": cash_eq,
        "total_assets": total_assets,
        "shareholders_equity": equity,
        "current_liabilities": _num(f.get("current_liabilities")),
    }
    cash_flow = {
        "operating_cash_flow": ocf,
        "free_cash_flow": fcf,
        "ocf_to_net_profit": _round(_ratio(ocf, ni_now)) if ni_now and ni_now > 0 else None,
        "asset_turnover": _round(_ratio(rev_now, total_assets)),
    }

    # --- 100-Point Explainable Fundamental Scorecard (plan.md §9) ---
    categories = []

    # 1. Revenue Growth (15)
    rg = growth["revenue_growth_yoy_pct"]
    if rg is None:
        categories.append({"category": "Revenue Growth", "weight": 15, "score": 0, "available": False, "reason": "YoY revenue growth unavailable."})
    else:
        pts = 15 if rg >= 15 else 12 if rg >= 10 else 8 if rg >= 5 else 4 if rg > 0 else 0
        categories.append({"category": "Revenue Growth", "weight": 15, "score": pts, "available": True, "reason": f"YoY revenue growth is {rg:.1f}%."})

    # 2. Profit Growth (15)
    pg = growth["net_profit_growth_yoy_pct"]
    if pg is None:
        categories.append({"category": "Profit Growth", "weight": 15, "score": 0, "available": False, "reason": "YoY net profit growth unavailable."})
    else:
        pts = 15 if pg >= 18 else 12 if pg >= 10 else 8 if pg >= 5 else 4 if pg > 0 else 0
        categories.append({"category": "Profit Growth", "weight": 15, "score": pts, "available": True, "reason": f"YoY net profit growth is {pg:.1f}%."})

    # 3. Profitability (20)
    npm = profitability["net_profit_margin_pct"]
    if roe is None and roce is None and npm is None:
        categories.append({"category": "Profitability", "weight": 20, "score": 0, "available": False, "reason": "ROE, ROCE, and margin data unavailable."})
    else:
        pts = 0
        parts = []
        if roe is not None:
            pts += 10 if roe >= 18 else 7 if roe >= 12 else 4 if roe >= 8 else 0
            parts.append(f"ROE {roe:.1f}%")
        if roce is not None:
            pts += 5 if roce >= 18 else 3 if roce >= 12 else 1 if roce >= 8 else 0
            parts.append(f"ROCE {roce:.1f}%")
        if npm is not None:
            pts += 5 if npm >= 15 else 3 if npm >= 8 else 1 if npm > 0 else 0
            parts.append(f"Net margin {npm:.1f}%")
        categories.append({"category": "Profitability", "weight": 20, "score": min(20, pts), "available": True, "reason": ", ".join(parts) + "."})

    # 4. Financial Health (20)
    if debt_to_equity is None:
        categories.append({"category": "Financial Health", "weight": 20, "score": 0, "available": False, "reason": "Debt-to-equity ratio unavailable."})
    else:
        pts = 20 if debt_to_equity <= 0.25 else 15 if debt_to_equity <= 0.6 else 10 if debt_to_equity <= 1.0 else 4 if debt_to_equity <= 1.5 else 0
        categories.append({"category": "Financial Health", "weight": 20, "score": pts, "available": True, "reason": f"Debt-to-equity is {debt_to_equity:.2f}."})

    # 5. Cash Flow (10)
    if ocf is None:
        categories.append({"category": "Cash Flow", "weight": 10, "score": 0, "available": False, "reason": "Operating cash flow unavailable."})
    else:
        pts = 0
        if ocf > 0:
            pts += 5
        if fcf is not None and fcf > 0:
            pts += 5
        elif cash_flow["ocf_to_net_profit"] is not None and cash_flow["ocf_to_net_profit"] >= 0.8:
            pts += 3
        categories.append({"category": "Cash Flow", "weight": 10, "score": pts, "available": True, "reason": f"OCF {'positive' if ocf > 0 else 'negative'}; FCF {'positive' if (fcf or 0) > 0 else 'not positive'}."})

    # 6. Shareholding Trends (10)
    prom = _num(sh.get("promoters_pct"))
    fii = _num(sh.get("fii_pct"))
    dii = _num(sh.get("dii_pct"))
    inst = _num(sh.get("institutions_pct"))
    fdi = _num(sh.get("foreign_direct_investment_pct"))
    foreign_total = _num(sh.get("foreign_institutions_including_fdi_pct"))
    if foreign_total is not None or fii is not None or fdi is not None or dii is not None:
        # The parent "foreign institutions including FDI" total already contains
        # FPI/FII, so only add FDI separately when the parent total is missing.
        foreign = foreign_total if foreign_total is not None else (fii or 0.0) + (fdi or 0.0)
        inst_total = foreign + (dii or 0.0)
    else:
        inst_total = inst

    if prom is None and inst_total is None:
        categories.append({"category": "Shareholding Trends", "weight": 10, "score": 0, "available": False, "reason": "Shareholding breakdown unavailable."})
    else:
        pts = 0
        if prom is not None:
            pts += 6 if prom >= 45 else 4 if prom >= 25 else 2
        if inst_total is not None:
            if inst_total >= 15:
                pts += 4
            elif inst_total > 0:
                pts += 2
        if fii is not None or dii is not None or fdi is not None:
            reason = (f"Promoter {prom if prom is not None else '—'}%, "
                      f"FII/FPI {fii if fii is not None else '—'}%, "
                      f"FDI {fdi if fdi is not None else '—'}%, "
                      f"DII {dii if dii is not None else '—'}%.")
        else:
            reason = f"Promoter/Insider {prom if prom is not None else '—'}%, Institutions {inst if inst is not None else '—'}%."
        categories.append({"category": "Shareholding Trends", "weight": 10, "score": min(10, pts), "available": True, "reason": reason})

    public_pct = _num(sh.get("public_pct"))
    if public_pct is None and prom is not None and inst_total is not None and (prom + inst_total) <= 100.5:
        public_pct = max(0.0, 100.0 - prom - inst_total)

    # 7. Valuation (10)
    if pe is None:
        categories.append({"category": "Valuation", "weight": 10, "score": 0, "available": False, "reason": "P/E ratio unavailable."})
    elif pe <= 0:
        categories.append({"category": "Valuation", "weight": 10, "score": 0, "available": True, "reason": "Negative or zero P/E (negative earnings) receives 0 valuation points."})
    else:
        ref = industry_pe if industry_pe and industry_pe > 0 else 25.0
        ratio_to_ref = pe / ref
        pts = 10 if ratio_to_ref <= 0.85 else 7 if ratio_to_ref <= 1.15 else 4 if ratio_to_ref <= 1.5 else 1
        categories.append({"category": "Valuation", "weight": 10, "score": pts, "available": True, "reason": f"P/E {pe:.1f} vs benchmark {ref:.1f}."})

    total_score = sum(c["score"] for c in categories)
    available_weight = sum(c["weight"] for c in categories if c["available"])
    completeness_pct = round(available_weight, 1)
    band = (
        "Strong Fundamentals" if total_score >= 80
        else "Good Fundamentals" if total_score >= 65
        else "Moderate Fundamentals" if total_score >= 50
        else "Weak Fundamentals" if total_score >= 35
        else "High Fundamental Risk"
    )

    # --- Fundamental Risk Assessment (plan.md §10) ---
    risks = []
    latest_period = str(latest.get("period") or "Latest annual")
    if rg is not None and rg < 0:
        risks.append({"id": "declining_revenue", "severity": "High Risk" if rg < -10 else "Moderate Risk", "metric": f"{rg:.1f}%", "period": latest_period, "reason": "Annual revenue declined year-over-year."})
    if pg is not None and pg < 0:
        risks.append({"id": "declining_profit", "severity": "High Risk" if pg < -15 else "Moderate Risk", "metric": f"{pg:.1f}%", "period": latest_period, "reason": "Annual net profit declined year-over-year."})
    if ocf is not None and ocf < 0:
        risks.append({"id": "negative_ocf", "severity": "Critical Risk", "metric": str(ocf), "period": latest_period, "reason": "Operating cash flow is negative."})
    if debt_to_equity is not None and debt_to_equity > 1.0:
        risks.append({"id": "high_leverage", "severity": "High Risk" if debt_to_equity > 2.0 else "Moderate Risk", "metric": f"{debt_to_equity:.2f}", "period": latest_period, "reason": "Debt-to-equity exceeds 1.0."})
    if roe is not None and roe < 10:
        risks.append({"id": "low_roe", "severity": "Moderate Risk", "metric": f"{roe:.1f}%", "period": latest_period, "reason": "Return on equity is below 10%."})
    if roce is not None and roce < 10:
        risks.append({"id": "low_roce", "severity": "Moderate Risk", "metric": f"{roce:.1f}%", "period": latest_period, "reason": "Return on capital employed is below 10%."})
    if cash_flow["ocf_to_net_profit"] is not None and cash_flow["ocf_to_net_profit"] < 0.6:
        risks.append({"id": "cash_conversion", "severity": "Moderate Risk", "metric": f"{cash_flow['ocf_to_net_profit']:.2f}x", "period": latest_period, "reason": "Operating cash flow is less than 60% of net profit."})
    if pe is not None and pe <= 0:
        risks.append({"id": "negative_earnings", "severity": "High Risk", "metric": f"P/E {pe:.2f}", "period": latest_period, "reason": "Non-positive P/E indicates negative trailing earnings."})

    return {
        "symbol": symbol.replace(".NS", "").replace(".BO", ""),
        "provider_symbol": symbol,
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "formula_version": "fundamental-v1.0",
        "company": {
            "name": company.get("name") or symbol,
            "sector": company.get("sector"),
            "industry": company.get("industry"),
            "market_cap": market_cap,
            "net_worth": equity,
            "net_worth_source": f.get("net_worth_source"),
            "book_value_per_share": _round(book_value_per_share),
            "book_value_source": f.get("book_value_source"),
            "shares_outstanding": _num(f.get("shares_outstanding")),
            "shares_outstanding_source": f.get("shares_outstanding_source"),
            "eps": _round(eps_now),
            "eps_source": f.get("eps_source"),
            "stock_type": company.get("stock_type"),
            "price": price,
            "change_pct": _num(market.get("change_pct")),
            "week_52_high": _num(market.get("52w_high")),
            "week_52_low": _num(market.get("52w_low")),
            "currency": market.get("currency") or "INR",
        },
        "scorecard": {
            "total_score": total_score,
            "max_score": 100,
            "assessment": band,
            "data_completeness_pct": completeness_pct,
            "categories": categories,
            "disclaimer": "Scores are deterministic analytical indicators based on available data, not investment advice.",
        },
        "ratios": {
            "growth": growth,
            "profitability": profitability,
            "valuation": valuation,
            "financial_health": health,
            "cash_flow": cash_flow,
        },
        "statements": {
            "annual_pnl": list(reversed(pnl)),
            "annual_balance_sheet": list(reversed(f.get("annual_balance_sheet") or [])),
            "quarterly_results": list(reversed(quarters[:8])),
        },
        "shareholding": {
            "promoters_pct": _round(prom),
            "insiders_pct": _round(_num(sh.get("insiders_pct"))),
            "institutions_pct": _round(inst),
            "fii_pct": _round(fii),
            "dii_pct": _round(dii),
            "mutual_funds_pct": _round(_num(sh.get("mutual_funds_pct"))),
            "foreign_institutions_including_fdi_pct": _round(foreign_total),
            "foreign_direct_investment_pct": _round(fdi),
            "public_pct": _round(public_pct),
            "institutions_count": sh.get("institutions_count"),
            "source": sh.get("source"),
        },
        "risks": risks,
        "data_quality": pack.get("data_quality", {}),
    }


def analyze_fundamentals(symbol: str, force_refresh: bool = False) -> dict:
    ticker = symbol.strip().upper()
    if not ticker.endswith((".NS", ".BO")):
        ticker += ".NS"

    now = time.time()
    if not force_refresh:
        with _CACHE_LOCK:
            hit = _CACHE.get(ticker)
            if hit and now - hit[0] < _TTL_SECONDS:
                return {**hit[1], "cache": "hit"}

    pack = market_data.fetch_market_pack(ticker, refresh=force_refresh)
    analysis = compute_fundamental_analysis(pack)
    with _CACHE_LOCK:
        _CACHE[ticker] = (now, analysis)
    return {**analysis, "cache": "miss"}
