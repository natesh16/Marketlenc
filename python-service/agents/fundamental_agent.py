from agents.research_utils import fundamentals_snapshot, confidence_from_coverage
from agents.deterministic_fallback import build_fundamental_fallback


def run(pack, ask):
    snapshot = fundamentals_snapshot(pack)
    f = pack.get("fundamentals", {}) or {}
    metrics = [f.get(k) for k in ("revenue", "net_income", "basic_eps_reported", "pe", "roe_pct", "roce_pct", "debt_to_equity", "operating_cash_flow")]
    evidence = {
        "company": pack.get("company"), "fundamentals": f, "derived_snapshot": snapshot,
        "shareholding": pack.get("shareholding"), "official_financial_filings": pack.get("official_financial_filings", []),
        "provider_evidence": pack.get("provider_evidence", {}), "official_sources": pack.get("official_sources", {}),
        "data_quality": pack.get("data_quality", {}),
    }
    result = ask("Fundamental & Shareholding Research Agent", """
Produce a disciplined Indian listed-company fundamental research assessment. Start with the latest annual and quarterly period labels. Analyze revenue and net-income growth only when comparable periods are present; state whether growth is YoY, QoQ, or simply sequential because the periods supplied may not be comparable. Assess margins only when numerator and denominator are both supplied. Separate reported EPS from formula-derived EPS and explain material differences; never silently substitute one for the other. Assess ROE, ROCE, leverage, net debt, operating/free cash flow, interest burden and dividend history only when inputs exist. For valuation, compare P/E to industry P/E only when both are present and compatible; label sector-index P/E as a proxy, not peer-group P/E. For ownership, use official uploaded filing values and identify filing period; treat FII/DII movements as percentage-point changes. Do not double count parent and child categories; keep FDI separate from FPI. Do not infer promoter holding. Clearly label third-party provider data as secondary and potentially stale. Every important claim must cite the exact supplied metric, period and source in evidence_used. Output: executive view, positives, concerns, missing_data, confidence and evidence_used. Do not issue buy/sell/target-price advice.
""", evidence)
    if result.get("provider") in (None, "none"):
        result = build_fundamental_fallback(pack, snapshot, result)
    result["deterministic_snapshot"] = snapshot
    result["coverage_confidence"] = confidence_from_coverage(sum(v is not None for v in metrics), len(metrics))
    return result
