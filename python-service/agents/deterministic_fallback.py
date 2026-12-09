"""Evidence-grounded deterministic research synthesis when external LLMs are unavailable."""
from __future__ import annotations

from agents.research_utils import (
    deterministic_risk_flags,
    finite,
    fundamentals_snapshot,
    news_snapshot,
    technical_snapshot,
)


def _fmt_num(val: float | None, suffix: str = "", digits: int = 2) -> str:
    if val is None:
        return "unavailable"
    return f"{val:,.{digits}f}{suffix}"


def _with_llm_note(missing: list[str], result: dict) -> list[str]:
    base = [m for m in missing if m]
    base.append("External LLM synthesis fell back to deterministic analysis due to provider quota/auth limits.")
    if result.get("missing_data"):
        for item in result["missing_data"]:
            if item not in base and "Configure at least one AI provider" not in item:
                base.append(item)
    return base


def build_fundamental_fallback(pack: dict, snapshot: dict, result: dict) -> dict:
    sym = pack.get("symbol", "")
    name = (pack.get("company") or {}).get("name") or sym
    f = pack.get("fundamentals", {}) or {}
    trends = snapshot.get("annual_trends") or {}
    rev_t = trends.get("revenue") or {}
    ni_t = trends.get("net_income") or {}

    positives: list[str] = []
    concerns: list[str] = []
    evidence: list[str] = []
    missing: list[str] = []

    rev_chg = rev_t.get("change_pct")
    ni_chg = ni_t.get("change_pct")
    if rev_chg is not None:
        msg = f"Annual revenue change ({rev_t.get('previous_period')} -> {rev_t.get('latest_period')}): {rev_chg:+.2f}%."
        (positives if rev_chg >= 0 else concerns).append(msg)
        evidence.append(msg)
    else:
        missing.append("Comparable multi-period annual revenue statements")

    if ni_chg is not None:
        msg = f"Annual net income change ({ni_t.get('previous_period')} -> {ni_t.get('latest_period')}): {ni_chg:+.2f}%."
        (positives if ni_chg >= 0 else concerns).append(msg)
        evidence.append(msg)

    pe = finite(f.get("pe"))
    roe = finite(f.get("roe_pct"))
    roce = finite(f.get("roce_pct"))
    dte = finite(f.get("debt_to_equity"))
    ocf = finite(f.get("operating_cash_flow"))

    if pe is not None:
        evidence.append(f"Trailing P/E: {pe:.2f}")
    else:
        missing.append("P/E multiple")

    if roe is not None:
        (positives if roe >= 15 else concerns).append(f"ROE is {roe:.2f}%.")
        evidence.append(f"ROE: {roe:.2f}%")
    if roce is not None:
        evidence.append(f"ROCE: {roce:.2f}%")
    if dte is not None:
        (concerns if dte > 1.0 else positives).append(f"Debt-to-equity ratio stands at {dte:.2f}.")
        evidence.append(f"Debt/Equity: {dte:.2f}")
    if ocf is not None:
        (positives if ocf > 0 else concerns).append(f"Latest operating cash flow is {_fmt_num(ocf, '', 0)}.")
        evidence.append(f"Operating cash flow: {_fmt_num(ocf, '', 0)}")

    sh = pack.get("shareholding") or {}
    if sh.get("promoters_pct") is not None:
        evidence.append(f"Promoter holding: {sh['promoters_pct']}% ({sh.get('source', 'market feed')})")
    else:
        missing.append("Official promoter shareholding percentage")

    summary_parts = [f"Deterministic fundamental review for {name} ({sym})."]
    if rev_chg is not None and rev_t.get("latest_period"):
        summary_parts.append(f"Latest annual period ({rev_t['latest_period']}) revenue moved {rev_chg:+.2f}% sequentially.")
    if ni_chg is not None:
        summary_parts.append(f"Net income changed {ni_chg:+.2f}%.")
    metrics_bits = []
    if pe is not None:
        metrics_bits.append(f"P/E {pe:.2f}")
    if roe is not None:
        metrics_bits.append(f"ROE {roe:.2f}%")
    if dte is not None:
        metrics_bits.append(f"D/E {dte:.2f}")
    if metrics_bits:
        summary_parts.append("Observed ratios: " + ", ".join(metrics_bits) + ".")

    confidence = "medium" if len(evidence) >= 3 else "low"
    return {
        **result,
        "summary": " ".join(summary_parts),
        "positives": positives,
        "concerns": concerns,
        "risks": concerns[:3],
        "missing_data": _with_llm_note(missing, result),
        "confidence": confidence,
        "evidence_used": evidence,
        "provider": "deterministic-engine",
    }


def build_technical_fallback(pack: dict, snapshot: dict, result: dict) -> dict:
    sym = pack.get("symbol", "")
    price = snapshot.get("price")
    chg = snapshot.get("daily_change_pct")
    ma50 = snapshot.get("ma50")
    ma200 = snapshot.get("ma200")
    rsi = snapshot.get("rsi14")
    pts = snapshot.get("history_points")
    sigs = snapshot.get("deterministic_signals") or []

    positives: list[str] = []
    concerns: list[str] = []
    evidence: list[str] = []
    missing: list[str] = []

    if price is not None:
        evidence.append(f"Price: {price:.2f} (daily change {chg:+.2f}%)" if chg is not None else f"Price: {price:.2f}")
    else:
        missing.append("Latest market price")
    if ma50 is not None:
        evidence.append(f"MA50: {ma50:.2f}")
    else:
        missing.append("50-period moving average")
    if ma200 is not None:
        evidence.append(f"MA200: {ma200:.2f}")
    else:
        missing.append("200-period moving average")
    if rsi is not None:
        evidence.append(f"RSI-14: {rsi:.2f}")
    else:
        missing.append("RSI-14 indicator")

    if "price_above_ma50" in sigs:
        positives.append(f"Price ({_fmt_num(price)}) is trading above MA50 ({_fmt_num(ma50)}).")
    elif "price_below_ma50" in sigs:
        concerns.append(f"Price ({_fmt_num(price)}) is trading below MA50 ({_fmt_num(ma50)}).")

    if "ma50_above_ma200" in sigs:
        positives.append(f"MA50 ({_fmt_num(ma50)}) remains above MA200 ({_fmt_num(ma200)}).")
    elif "ma50_below_ma200" in sigs:
        concerns.append(f"MA50 ({_fmt_num(ma50)}) is below MA200 ({_fmt_num(ma200)}).")

    if "rsi_overbought_zone" in sigs:
        concerns.append(f"RSI-14 is {_fmt_num(rsi)}, inside the conventional >=70 overbought zone.")
    elif "rsi_oversold_zone" in sigs:
        concerns.append(f"RSI-14 is {_fmt_num(rsi)}, inside the conventional <=30 oversold zone.")

    summary = (
        f"Deterministic technical state for {sym}: last price {_fmt_num(price)}"
        f"{f' ({chg:+.2f}%)' if chg is not None else ''}, MA50 {_fmt_num(ma50)}, MA200 {_fmt_num(ma200)}, "
        f"RSI-14 {_fmt_num(rsi)} across {pts if pts is not None else 'N/A'} daily bars. "
        f"Signals: {', '.join(sigs) if sigs else 'none computed'}."
    )
    confidence = "medium" if price is not None and (ma50 is not None or rsi is not None) else "low"
    return {
        **result,
        "summary": summary,
        "positives": positives,
        "concerns": concerns,
        "risks": concerns[:2],
        "missing_data": _with_llm_note(missing, result),
        "confidence": confidence,
        "evidence_used": evidence,
        "provider": "deterministic-engine",
    }


def build_news_fallback(pack: dict, snapshot: dict, result: dict) -> dict:
    sym = pack.get("symbol", "")
    headlines = snapshot.get("headlines") or []
    count = int(snapshot.get("headline_count") or len(headlines))

    evidence = [
        f"{h.get('title')} ({h.get('publisher')}, {h.get('published_at') or 'date unavailable'})"
        for h in headlines[:5]
    ]
    concerns = ["Headlines are discovery evidence only; article bodies were not verified automatically."]
    if count == 0:
        concerns.append("No recent headlines were returned by discovery feeds.")

    summary = (
        f"Collected {count} deduplicated news headline(s) for {sym}. "
        + (f"Most recent item: \"{headlines[0].get('title')}\" via {headlines[0].get('publisher')}." if headlines else "No headline catalysts observed in current feed.")
    )
    return {
        **result,
        "summary": summary,
        "positives": [f"{count} recent headlines available for catalyst review."] if count > 0 else [],
        "concerns": concerns,
        "risks": ["Unverified RSS/news discovery headlines require primary source confirmation."],
        "missing_data": _with_llm_note(["Full article text verification"] if count else ["Recent news coverage"], result),
        "confidence": "medium" if count >= 3 else "low",
        "evidence_used": evidence,
        "provider": "deterministic-engine",
    }


def build_risk_fallback(pack: dict, flags: list[dict], result: dict) -> dict:
    sym = pack.get("symbol", "")
    dq = pack.get("data_quality") or {}
    delay = dq.get("delay_seconds")

    risks = [
        {"severity": f.get("severity", "review"), "type": f.get("type", "risk"), "finding": f.get("finding", "")}
        for f in flags
    ]
    concerns = [f.get("finding", "") for f in flags if f.get("finding")]
    evidence = [f"[{f.get('severity', 'review')}] {f.get('type')}: {f.get('finding')}" for f in flags]
    missing: list[str] = list(dq.get("known_gaps") or [])

    summary = (
        f"Deterministic risk register for {sym} identified {len(flags)} rule-based flag(s)"
        f"{f' (market feed delay ~{int(delay)}s)' if delay else ''}. "
        + (f"Primary items: {'; '.join(concerns[:3])}." if concerns else "No severe leverage or momentum anomalies flagged from supplied metrics.")
    )
    return {
        **result,
        "summary": summary,
        "positives": ["Quantitative risk checks completed against supplied statements and technicals."],
        "concerns": concerns,
        "risks": risks,
        "missing_data": _with_llm_note(missing, result),
        "confidence": "medium",
        "evidence_used": evidence,
        "provider": "deterministic-engine",
    }


def build_synthesis_fallback(
    pack: dict,
    fundamental: dict,
    technical: dict,
    news: dict,
    risk: dict,
    result: dict,
) -> dict:
    sym = pack.get("symbol", "")
    name = (pack.get("company") or {}).get("name") or sym
    fund_snap = fundamentals_snapshot(pack)
    tech_snap = technical_snapshot(pack)
    flags = deterministic_risk_flags(pack)

    rev_chg = ((fund_snap.get("annual_trends") or {}).get("revenue") or {}).get("change_pct")
    pe = fund_snap.get("pe")
    roe = fund_snap.get("roe_pct")
    price = tech_snap.get("price")
    rsi = tech_snap.get("rsi14")
    sigs = tech_snap.get("deterministic_signals") or []
    headline_count = len(pack.get("news", []) or [])

    summary_lines = [
        f"Executive Synthesis for {name} ({sym}) [Deterministic Mode]:",
        f"• Valuation & Fundamentals: Price {_fmt_num(price)}, P/E {_fmt_num(pe)}, ROE {_fmt_num(roe, '%')}, "
        f"latest annual revenue growth {f'{rev_chg:+.2f}%' if rev_chg is not None else 'unavailable'}.",
        f"• Technical State: RSI-14 at {_fmt_num(rsi)} ({', '.join(sigs) if sigs else 'insufficient bar signals'}).",
        f"• News & Catalysts: {headline_count} headline(s) indexed; review primary filings before acting.",
        f"• Risk Posture: {len(flags)} deterministic risk flag(s) raised; verify data gaps and filing coverage.",
    ]

    positives = []
    for src in (fundamental, technical, news):
        for p in (src.get("positives") or [])[:2]:
            if p and p not in positives:
                positives.append(p)

    concerns = []
    for src in (risk, fundamental, technical):
        for c in (src.get("concerns") or [])[:2]:
            if c and c not in concerns:
                concerns.append(c)

    evidence = [
        *(fundamental.get("evidence_used") or [])[:2],
        *(technical.get("evidence_used") or [])[:2],
        *(risk.get("evidence_used") or [])[:2],
    ]

    conf = "medium" if (price is not None and (pe is not None or roe is not None or rsi is not None)) else "low"
    return {
        **result,
        "summary": "\n".join(summary_lines),
        "positives": positives,
        "concerns": concerns,
        "risks": risk.get("risks") or [],
        "missing_data": _with_llm_note([], result),
        "confidence": conf,
        "evidence_used": evidence,
        "provider": "deterministic-engine",
    }
