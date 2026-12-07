"""Unit tests for the unified NSE library suite adapter (nselib, nsepython, nsefin, jugaad-data)."""
from __future__ import annotations

import os
import sys
import types

import pandas as pd

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "python-service"))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from providers import nse_suite


def test_fetch_nse_equity_directory_uses_nselib(monkeypatch):
    nse_suite._CACHE.clear()
    fake_cm = types.SimpleNamespace(
        equity_list=lambda: pd.DataFrame(
            [
                {"SYMBOL": "BEL", "NAME OF COMPANY": "Bharat Electronics Limited", "SERIES": "EQ"},
                {"SYMBOL": "HAL", "NAME OF COMPANY": "Hindustan Aeronautics Limited", "SERIES": "EQ"},
            ]
        )
    )
    fake_nselib = types.SimpleNamespace(capital_market=fake_cm)
    monkeypatch.setitem(sys.modules, "nselib", fake_nselib)

    rows = nse_suite.fetch_nse_equity_directory()
    assert len(rows) == 2
    assert rows[0]["symbol"] == "BEL"
    assert rows[1]["name"] == "Hindustan Aeronautics Limited"


def test_fetch_nse_live_quote_jugaad_and_nsepython_fallback(monkeypatch):
    nse_suite._CACHE.clear()

    class FakeNSELive:
        def stock_quote(self, sym):
            return {
                "info": {"companyName": "Reliance Industries Limited"},
                "priceInfo": {
                    "lastPrice": 1350.5,
                    "previousClose": 1340.0,
                    "change": 10.5,
                    "pChange": 0.78,
                    "open": 1342.0,
                    "vwap": 1348.2,
                    "intraDayHighLow": {"min": 1338.0, "max": 1355.0},
                    "weekHighLow": {"min": 1150.0, "max": 1608.0},
                },
                "preOpenMarket": {"totalTradedVolume": 4200000},
                "metadata": {"pdSymbolPe": 26.4, "pdSectorPe": 18.2},
            }

    fake_jugaad_nse = types.SimpleNamespace(NSELive=FakeNSELive)
    monkeypatch.setitem(sys.modules, "jugaad_data", types.SimpleNamespace(nse=fake_jugaad_nse))
    monkeypatch.setitem(sys.modules, "jugaad_data.nse", fake_jugaad_nse)

    q = nse_suite.fetch_nse_live_quote("RELIANCE")
    assert q is not None
    assert q["symbol"] == "RELIANCE.NS"
    assert q["price"] == 1350.5
    assert q["vwap"] == 1348.2
    assert q["pe_ratio"] == 26.4
    assert "jugaad-data" in q["provider"]


def test_normalize_nse_daily_candles_and_market_intelligence(monkeypatch):
    nse_suite._CACHE.clear()

    df = pd.DataFrame(
        [
            {"DATE": "2026-12-01", "OPEN": 100.0, "HIGH": 105.0, "LOW": 99.0, "CLOSE": 104.0, "VOLUME": 500000, "% Dly Qt to Traded Qty": 62.5},
            {"DATE": "2026-12-02", "OPEN": 104.0, "HIGH": 107.0, "LOW": 102.0, "CLOSE": 106.0, "VOLUME": 610000, "% Dly Qt to Traded Qty": 58.0},
        ]
    )
    fake_jugaad_nse = types.SimpleNamespace(
        stock_df=lambda **kw: df,
        NSELive=lambda: types.SimpleNamespace(
            all_indices=lambda: {
                "data": [
                    {"index": "NIFTY 50", "last": 24500.0, "percentChange": 0.45, "advances": 32, "declines": 18, "unchanged": 0}
                ]
            }
        ),
    )
    monkeypatch.setitem(sys.modules, "jugaad_data", types.SimpleNamespace(nse=fake_jugaad_nse))
    monkeypatch.setitem(sys.modules, "jugaad_data.nse", fake_jugaad_nse)

    class FakeNSEClient:
        def get_fii_dii_activity(self):
            return pd.DataFrame([{"category": "FII/FPI", "date": "04-Dec-2026", "buyValue": 12000.0, "sellValue": 10500.0, "netValue": 1500.0}])

        def get_most_active_by_value(self):
            return pd.DataFrame([{"symbol": "RELIANCE", "lastPrice": 1350.0, "pChange": 1.1, "totalTradedValue": 2100.0}])

    monkeypatch.setitem(sys.modules, "nsefin", types.SimpleNamespace(NSEClient=FakeNSEClient))
    fake_cm = types.SimpleNamespace(
        top_gainers_or_losers=lambda to_get="gainers": pd.DataFrame([{"symbol": "BEL", "ltp": 312.5, "perChange": 3.4}])
        if to_get == "gainers"
        else pd.DataFrame([{"symbol": "INFY", "ltp": 1810.0, "perChange": -1.2}])
    )
    monkeypatch.setitem(sys.modules, "nselib", types.SimpleNamespace(capital_market=fake_cm))

    candles_res = nse_suite.fetch_nse_daily_candles("RELIANCE")
    assert candles_res is not None
    bars, provider = candles_res
    assert len(bars) == 2
    assert bars[0]["delivery_pct"] == 62.5
    assert "jugaad-data" in provider

    intel = nse_suite.get_nse_market_intelligence(force=True)
    assert intel["gainers"][0]["symbol"] == "BEL"
    assert intel["losers"][0]["symbol"] == "INFY"
    assert intel["fii_dii"][0]["category"] == "FII/FPI"
    assert intel["most_active"][0]["symbol"] == "RELIANCE"
    assert intel["breadth"]["advances"] == 32
    assert set(intel["sources"]) >= {"jugaad-data", "nsefin", "nselib"}
