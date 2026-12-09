from agents.research_utils import technical_snapshot, fundamentals_snapshot, deterministic_risk_flags
from agents.deterministic_fallback import build_synthesis_fallback


def run(pack, fundamental, technical, news, risk, ask):
    evidence = {"company": pack.get("company"), "symbol": pack.get("symbol"), "market": pack.get("market"),
                "fundamental_snapshot": fundamentals_snapshot(pack), "technical_snapshot": technical_snapshot(pack),
                "news_count": len(pack.get("news", []) or []), "data_quality": pack.get("data_quality", {}),
                "deterministic_risk_flags": deterministic_risk_flags(pack), "fundamental_agent": fundamental,
                "technical_agent": technical, "news_agent": news, "risk_agent": risk}
    result = ask("Chief Equity Research & Synthesis Agent", """
Write an integrated, balanced research brief. Structure: (1) investment-research overview, (2) fundamental outlook, (3) technical state, (4) news/catalyst watch, (5) top risks, (6) data confidence and unresolved gaps, (7) next verification steps. Reconcile conflicts between raw deterministic snapshots and agent narratives; raw supplied numeric data is the source of truth for figures. Never invent a rating, target price, forecast, catalyst, peer comparison or filing. If one specialist failed or evidence is weak, explicitly reduce confidence and say why. Distinguish facts, calculations, interpretations and hypotheses. No buy/sell instruction or personalized advice. End with a concise neutral conclusion and the next evidence that would most improve confidence.
""", evidence)
    if result.get("provider") in (None, "none"):
        result = build_synthesis_fallback(pack, fundamental, technical, news, risk, result)
    result["research_integrity"] = {"numeric_source_of_truth": "deterministic snapshots", "raw_risk_flag_count": len(evidence["deterministic_risk_flags"]),
                                   "specialist_agents": {"fundamental": bool(fundamental.get("provider") not in (None, "none")),
                                                         "technical": bool(technical.get("provider") not in (None, "none")),
                                                         "news": bool(news.get("provider") not in (None, "none")),
                                                         "risk": bool(risk.get("provider") not in (None, "none"))}}
    return result
