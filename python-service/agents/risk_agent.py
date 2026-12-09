from agents.research_utils import deterministic_risk_flags, technical_snapshot
from agents.deterministic_fallback import build_risk_fallback


def run(pack, fundamental, technical, news, ask):
    flags = deterministic_risk_flags(pack)
    evidence = {"fundamental_agent": fundamental, "technical_agent": technical, "news_agent": news,
                "fundamentals": pack.get("fundamentals", {}), "technicals": pack.get("technicals", {}),
                "technical_snapshot": technical_snapshot(pack), "deterministic_risk_flags": flags,
                "data_quality": pack.get("data_quality", {}), "source_registry": pack.get("source_registry", [])}
    result = ask("Risk Assessment Agent", """
Build a balanced risk register covering business, financial, leverage, cash-flow, valuation, liquidity, governance/event, technical, news and data risks. Prioritize risks by severity and explain the evidence and period. Reconcile specialist-agent findings with raw metrics; do not repeat an AI claim if raw data contradicts it. Include deterministic_risk_flags and either explain or explicitly downgrade each flag; never omit a flag silently. Distinguish actual observed risk from missing-data uncertainty. Mention market-data delay, provider coverage, statement basis and stale/missing filings. Provide mitigants and exact verification steps, not buy/sell advice. Output top risks, monitoring triggers, missing_data, confidence and evidence_used.
""", evidence)
    if result.get("provider") in (None, "none"):
        result = build_risk_fallback(pack, flags, result)
    result["deterministic_risk_flags"] = flags
    return result
