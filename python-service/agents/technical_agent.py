from agents.research_utils import technical_snapshot
from agents.deterministic_fallback import build_technical_fallback


def run(pack, ask):
    snapshot = technical_snapshot(pack)
    result = ask("Technical Analysis Agent", """
Analyze only the supplied OHLC-derived indicators and market snapshot. You MUST repeat the exact supplied latest price, daily change, MA50, MA200 and RSI-14 values (where available) in your summary or evidence_used. Do not invent MACD, stochastic, ATR, volume signals, support/resistance or chart patterns if they are not supplied. Explain price vs MA50/MA200, MA50 vs MA200, RSI zones, momentum and trend disagreement. RSI >=70 is a conventional overbought zone, <=30 oversold; neither independently predicts reversal or justifies a trade. State history_points and missing indicators. Distinguish indicator calculation from interpretation. Include positives, concerns, missing_data, confidence and evidence_used. No guaranteed predictions or personalized advice.
""", {"symbol": pack.get("symbol"), "market": pack.get("market"), "technicals": pack.get("technicals"), "deterministic_audit": snapshot})
    if result.get("provider") in (None, "none"):
        result = build_technical_fallback(pack, snapshot, result)
    result["deterministic_audit"] = snapshot
    # Expose a machine-readable consistency check for UI/report consumers.
    result["indicator_values_source_of_truth"] = "deterministic_market_data_snapshot"
    return result
