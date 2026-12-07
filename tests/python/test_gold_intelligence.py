"""Focused tests for sourced Gold Intelligence calculations and missing-data behavior."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python-service"))

from providers import gold_intelligence as gold  # noqa: E402


def _candles(closes):
    return [
        {"t": f"2026-01-{i + 1:02d}T10:00:00+00:00", "o": close - 0.2,
         "h": close + 0.5, "l": close - 0.5, "c": close, "v": 1000 + i * 10}
        for i, close in enumerate(closes)
    ]


def test_pivots_require_three_completed_right_bars_and_cluster_levels():
    candles = _candles([10, 11, 12, 15, 12, 11, 10, 11, 13, 11, 10, 9, 10, 11, 10])
    levels = gold._pivot_levels(candles)

    assert levels["pivotBarsLeft"] == 3
    assert levels["pivotBarsRight"] == 3
    assert any(level["price"] == 15.5 for level in levels["resistances"])
    assert all(level["confirmed"] and level["touches"] >= 1 for level in levels["resistances"])


def test_technical_indicators_report_missing_values_until_warmup():
    result = gold._technical(_candles(list(range(100, 110))))

    assert result["status"] == "available"
    assert result["ema20"] is None
    assert result["rsi14"] is None
    assert result["volumeSma20"] is not None


def test_unavailable_provider_never_creates_a_market_quote(monkeypatch):
    monkeypatch.setattr(gold, "fetch_tv_candles", lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("offline")))
    result = gold.fetch_instrument("MCX_GOLD", "5m", refresh=True)

    assert result["quote"] is None
    assert result["candles"] == []
    assert result["stale"] is True
    assert "unavailable" in result["error"].lower()


def test_overview_withholds_score_when_required_live_inputs_are_missing(monkeypatch):
    unavailable = {"quote": None, "candles": [], "technical": None, "stale": True}
    monkeypatch.setattr(gold, "fetch_instrument", lambda *args, **kwargs: {**unavailable, "instrument": args[0]})
    monkeypatch.setattr(gold, "fetch_news", lambda *args, **kwargs: {"articles": [], "ai": {"provider": "none"}})
    monkeypatch.setattr(gold, "fetch_economic_events", lambda *args, **kwargs: {"status": "unavailable", "events": []})

    result = gold.overview("5m", refresh=True)

    assert result["intelligenceScore"]["score"] is None
    assert result["intelligenceScore"]["missingData"]
    assert "withheld" in result["intelligenceScore"]["explanation"]
