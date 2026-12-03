from types import SimpleNamespace
import pandas as pd
from agents.research_utils import fundamentals_snapshot, technical_snapshot, deterministic_risk_flags, news_snapshot
from providers.fundamental_engine import compute_fundamental_analysis
from providers.market_data import get_holders


def sample_pack():
    return {
        "symbol": "ITC.NS", "company": {"name": "ITC Limited"},
        "market": {"price": 284.05, "previous_close": 285.0, "change_pct": -0.3333},
        "technicals": {"ma50": 270.0, "ma200": 260.0, "rsi14": 79.9, "history_points": 250},
        "fundamentals": {"three_year_pnl": [
            {"period": "2026-03-31", "revenue": 1000, "net_income": 200},
            {"period": "2025-03-31", "revenue": 900, "net_income": 180}],
            "pe": 18.8, "debt_to_equity": 0.2, "operating_cash_flow": 100},
        "news": [{"title": "ITC announces quarterly results", "publisher": "Example", "url": "https://example.com"}],
        "data_quality": {"known_gaps": ["Provider data may be delayed"]},
        "official_financial_filings": []
    }


def test_fundamental_growth_is_computed_from_comparable_supplied_periods():
    snap = fundamentals_snapshot(sample_pack())
    assert snap["annual_trends"]["revenue"]["change_pct"] == 11.111111111111116


def test_technical_snapshot_preserves_values_and_signals():
    snap = technical_snapshot(sample_pack())
    assert snap["rsi14"] == 79.9
    assert "rsi_overbought_zone" in snap["deterministic_signals"]
    assert "price_above_ma50" in snap["deterministic_signals"]


def test_risk_flags_include_high_rsi_and_missing_official_filing():
    flags = deterministic_risk_flags(sample_pack())
    types = {x["type"] for x in flags}
    assert "technical_momentum" in types
    assert "filing_coverage" in types


def test_news_snapshot_deduplicates_and_discloses_article_body_limit():
    pack = sample_pack()
    pack["news"].append(dict(pack["news"][0]))
    snap = news_snapshot(pack)
    assert snap["headline_count"] == 1
    assert snap["headlines"][0]["article_body_verified"] is False


def test_fundamental_engine_computes_ratios_scorecard_and_risks():
    pack = sample_pack()
    pack["fundamentals"]["roe_pct"] = 22.5
    pack["fundamentals"]["roce_pct"] = 26.0
    pack["fundamentals"]["free_cash_flow"] = 80
    analysis = compute_fundamental_analysis(pack)
    assert analysis["ratios"]["growth"]["revenue_growth_yoy_pct"] == 11.11
    assert analysis["scorecard"]["max_score"] == 100
    assert analysis["scorecard"]["total_score"] > 0
    assert analysis["scorecard"]["data_completeness_pct"] > 0
    assert any(r["id"] == "cash_conversion" for r in analysis["risks"])


def test_get_holders_scales_yahoo_fractions_and_derives_public_pct():
    mh = pd.DataFrame(
        {"Value": [0.26968, 0.55402, 191.0]},
        index=["insidersPercentHeld", "institutionsPercentHeld", "institutionsCount"],
    )
    fake_ticker = SimpleNamespace(
        get_info=lambda: {"heldPercentInsiders": 0.26968, "heldPercentInstitutions": 0.55402},
        major_holders=mh,
        institutional_holders=None,
        mutualfund_holders=None,
    )
    holders = get_holders(fake_ticker)
    assert holders["promoters_pct"] == 26.97
    assert holders["institutions_pct"] == 55.4
    assert holders["public_pct"] == 17.63
    assert holders["institutions_count"] == 191


def test_fundamental_engine_exposes_institutions_and_public_shareholding():
    pack = sample_pack()
    pack["shareholding"] = {
        "promoters_pct": 26.97,
        "insiders_pct": 26.97,
        "institutions_pct": 55.4,
        "public_pct": 17.63,
        "institutions_count": 191,
        "source": "Yahoo Finance holder endpoints",
    }
    analysis = compute_fundamental_analysis(pack)
    sh = analysis["shareholding"]
    assert sh["promoters_pct"] == 26.97
    assert sh["institutions_pct"] == 55.4
    assert sh["public_pct"] == 17.63
    assert sh["institutions_count"] == 191
    sh_cat = next(c for c in analysis["scorecard"]["categories"] if c["category"] == "Shareholding Trends")
    assert sh_cat["available"] is True
    assert sh_cat["score"] == 8


def test_fundamental_engine_keeps_foreign_direct_investment_separate_from_fpi():
    pack = sample_pack()
    pack["shareholding"] = {
        "promoters_pct": None,
        "fii_pct": 10.31,
        "dii_pct": 49.82,
        "mutual_funds_pct": 17.02,
        "foreign_institutions_including_fdi_pct": 33.22,
        "foreign_direct_investment_pct": 22.91,
        "public_pct": 17.63,
        "source": "User-uploaded BSE XBRL shareholding pattern",
    }
    sh = compute_fundamental_analysis(pack)["shareholding"]
    assert sh["fii_pct"] == 10.31
    assert sh["foreign_direct_investment_pct"] == 22.91
    assert sh["foreign_institutions_including_fdi_pct"] == 33.22
    assert sh["dii_pct"] == 49.82
