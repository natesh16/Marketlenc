"""Multi-agent research orchestration.

Agents that do not depend on each other run concurrently. Each agent is
isolated: one provider failure produces an explicit per-agent error instead of
discarding the whole research run.
"""
from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from providers.market_data import fetch_market_pack
from agents.fundamental_agent import run as fundamental_agent
from agents.technical_agent import run as technical_agent
from agents.news_agent import run as news_agent
from agents.risk_agent import run as risk_agent
from agents.research_synthesis_agent import run as synthesis_agent
from agents.research_utils import fundamentals_snapshot, technical_snapshot, deterministic_risk_flags
from providers.ai_provider import ask_agent
from providers.market_clock import describe as market_describe


def _agent_ok(agent):
    return isinstance(agent, dict) and agent.get("provider") not in (None, "none")


def _failed(name: str, exc: Exception) -> dict:
    return {
        "summary": f"{name} agent failed; deterministic evidence is still available.",
        "positives": [], "concerns": [str(exc)[:240]], "risks": [],
        "missing_data": [f"{name} agent output unavailable"], "confidence": "low",
        "evidence_used": [], "provider": "none",
    }


def _timed(name: str, fn, *args):
    started = time.perf_counter()
    try:
        result = fn(*args)
        if not isinstance(result, dict):
            raise ValueError("agent did not return an object")
    except Exception as exc:  # noqa: BLE001 - isolate each agent
        result = _failed(name, exc)
    result["duration_ms"] = round((time.perf_counter() - started) * 1000, 2)
    return result


def run_research(symbol, evidence=None, refresh=False):
    started = time.perf_counter()
    pack = fetch_market_pack(symbol, refresh=refresh)

    from app.research import _apply_evidence

    _apply_evidence(pack, evidence)

    with ThreadPoolExecutor(max_workers=3, thread_name_prefix="research-agent") as pool:
        fundamental_future = pool.submit(_timed, "fundamental", fundamental_agent, pack, ask_agent)
        technical_future = pool.submit(_timed, "technical", technical_agent, pack, ask_agent)
        news_future = pool.submit(_timed, "news", news_agent, pack, ask_agent)
        fundamental = fundamental_future.result()
        technical = technical_future.result()
        news = news_future.result()

    risk = _timed("risk", risk_agent, pack, fundamental, technical, news, ask_agent)
    synthesis = _timed("synthesis", synthesis_agent, pack, fundamental, technical, news, risk, ask_agent)

    agent_results = {"fundamental": fundamental, "technical": technical, "news": news,
                     "risk": risk, "synthesis": synthesis}
    successful = sum(_agent_ok(value) for value in agent_results.values())
    return {
        "symbol": pack["symbol"], "company": pack["company"], "market": pack["market"],
        "fundamentals": pack["fundamentals"], "shareholding": pack["shareholding"],
        "official_financial_filings": pack.get("official_financial_filings", []),
        "uploaded_filings": pack.get("uploaded_filings", []),
        "provider_evidence": pack.get("provider_evidence", {}),
        "source_registry": pack.get("source_registry", []),
        "official_sources": pack.get("official_sources", {}),
        "technicals": pack["technicals"], "news": pack["news"], "agents": agent_results,
        "deterministic_research": {"fundamentals": fundamentals_snapshot(pack),
                                   "technicals": technical_snapshot(pack),
                                   "risk_flags": deterministic_risk_flags(pack)},
        "agent_health": {"successful_agents": successful, "total_agents": len(agent_results),
                         "complete": successful == len(agent_results),
                         "failed_agents": [name for name, value in agent_results.items() if not _agent_ok(value)]},
        "data_quality": pack["data_quality"],
        "market_clock": market_describe(),
        "pipeline": {
            "duration_ms": round((time.perf_counter() - started) * 1000, 2),
            "pack_cache": pack.get("cache_status", "unknown"),
            "pack_fetched_at_utc": pack.get("fetched_at_utc"),
            "agents_parallel": ["fundamental", "technical", "news"],
        },
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "disclaimer": ("AI-generated research support, not investment advice. Market data may be delayed. "
                       "Verify financial data against official NSE/BSE filings."),
    }
