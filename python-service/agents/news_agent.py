from agents.research_utils import news_snapshot, confidence_from_coverage
from agents.deterministic_fallback import build_news_fallback


def run(pack, ask):
    snapshot = news_snapshot(pack)
    result = ask("News, Catalysts & Sentiment Agent", """
Review the supplied news HEADLINES only. Do not claim to have opened or read article bodies. For each relevant item, retain title, publisher, published timestamp, discovery source and URL. Classify relevance to the named company as direct, sector-related, macro-related or unclear. Separate what the headline explicitly states from possible implications. Do not infer positive/negative sentiment solely from words without context. Flag old, undated, duplicate, low-relevance and RSS-discovery items. If only a headline exists, say the underlying report has not been verified. Identify possible catalysts and event risks as hypotheses, not facts. Provide a concise timeline, positives, concerns, missing_data, confidence and evidence_used. No invented events or price impact.
""", snapshot)
    if result.get("provider") in (None, "none"):
        result = build_news_fallback(pack, snapshot, result)
    result["headline_audit"] = {"headline_count": snapshot["headline_count"], "limitations": snapshot["limitations"]}
    result["coverage_confidence"] = confidence_from_coverage(snapshot["headline_count"], max(1, min(5, snapshot["headline_count"])))
    return result
