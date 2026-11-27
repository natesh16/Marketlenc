from providers.market_data import fetch_market_pack
from agents.fundamental_agent import run as fundamental_agent
from agents.technical_agent import run as technical_agent
from agents.news_agent import run as news_agent
from agents.risk_agent import run as risk_agent
from agents.research_synthesis_agent import run as synthesis_agent
from providers.ai_provider import ask_agent

def run_research(symbol):
    pack = fetch_market_pack(symbol)
    fundamental = fundamental_agent(pack, ask_agent)
    technical = technical_agent(pack, ask_agent)
    news = news_agent(pack, ask_agent)
    risk = risk_agent(pack, fundamental, technical, news, ask_agent)
    synthesis = synthesis_agent(pack, fundamental, technical, news, risk, ask_agent)
    return {
        "symbol": pack["symbol"],
        "company": pack["company"],
        "market": pack["market"],
        "fundamentals": pack["fundamentals"],
        "shareholding": pack["shareholding"],
        "official_financial_filings": pack.get("official_financial_filings", []),
        "provider_evidence": pack.get("provider_evidence", {}),
        "source_registry": pack.get("source_registry", []),
        "official_sources": pack.get("official_sources", {}),
        "technicals": pack["technicals"],
        "news": pack["news"],
        "agents": {
            "fundamental": fundamental,
            "technical": technical,
            "news": news,
            "risk": risk,
            "synthesis": synthesis
        },
        "data_quality": pack["data_quality"],
        "disclaimer": "AI-generated research support, not investment advice. Verify all financial data against official NSE/BSE filings."
    }
