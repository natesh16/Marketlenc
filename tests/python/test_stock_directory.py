"""Unit tests for the expanded NSE/BSE stock search directory and ranking."""
from __future__ import annotations

import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "python-service"))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from providers import stock_directory as sd


def test_normalize_search_query_strips_exchange_affixes():
    assert sd.normalize_search_query("NSE:RELIANCE") == ("RELIANCE", "NSE")
    assert sd.normalize_search_query("tcs.ns") == ("tcs", "NSE")
    assert sd.normalize_search_query("BSE:500325") == ("500325", "BSE")
    assert sd.normalize_search_query("bom:tatamotors.bo") == ("tatamotors", "BSE")


def test_search_finds_midcaps_psus_and_multiword_company_names(monkeypatch):
    monkeypatch.setattr(sd, "_fetch_nse_equity_master", lambda: [])
    monkeypatch.setattr(sd, "_search_yahoo_india", lambda term: [])
    monkeypatch.setattr(sd, "_search_tradingview", lambda term, ex: [])
    sd._SEARCH_CACHE.clear()

    for sym in ("BEL", "HAL", "MAZDOCK", "RVNL", "SUZLON", "WAAREEENER", "SWIGGY", "DIXON"):
        res = sd.search_indian_stocks(sym, limit=10)
        assert res and res[0]["symbol"] == sym

    multi = sd.search_indian_stocks("mazagon dock", limit=10)
    assert any(item["symbol"] == "MAZDOCK" for item in multi)

    prefixed = sd.search_indian_stocks("RELIANCE.NS", limit=10)
    assert prefixed and prefixed[0]["symbol"] == "RELIANCE"


def test_search_merges_external_nse_and_bse_matches(monkeypatch):
    monkeypatch.setattr(sd, "_fetch_nse_equity_master", lambda: [])
    monkeypatch.setattr(
        sd,
        "_search_yahoo_india",
        lambda term: [{"symbol": "TESTCO", "name": "TestCo India Limited", "exchange": "NSE", "sector": "Equity"}],
    )
    monkeypatch.setattr(
        sd,
        "_search_tradingview",
        lambda term, ex: [{"symbol": "TESTBSE", "name": "Test BSE Limited", "exchange": "BSE", "sector": "Stock"}]
        if ex == "BSE"
        else [],
    )
    sd._SEARCH_CACHE.clear()

    res = sd.search_indian_stocks("test", limit=20)
    symbols = {r["symbol"]: r["exchange"] for r in res}
    assert symbols.get("TESTCO") == "NSE"
    assert symbols.get("TESTBSE") == "BSE"
