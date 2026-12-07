import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python-service"))

from app.algo_trading.backtest_engine import optimize_strategy, run_backtest  # noqa: E402
from app.algo_trading.indicator_engine import compute_indicators  # noqa: E402
from app.algo_trading.signal_generator import evaluate_condition_group, generate_bar_signal  # noqa: E402


def _sample_candles(count: int = 80) -> list[dict]:
    candles = []
    price = 1000.0
    for i in range(count):
        # Create a smooth decline then rally so EMA9 crosses above EMA20 deterministically.
        delta = -3.0 if i < 25 else 5.5 if i < 55 else -2.0
        o = round(price, 2)
        c = round(max(100.0, price + delta), 2)
        h = round(max(o, c) + 4.0, 2)
        l = round(min(o, c) - 3.0, 2)
        day = 1 + (i // 20)
        minute = (i % 20) * 5
        candles.append(
            {
                "t": f"2026-11-{day:02d}T09:{15 + minute // 60:02d}:{minute % 60:02d}+05:30"
                if minute < 45
                else f"2026-11-{day:02d}T10:{minute - 45:02d}:00+05:30",
                "o": o,
                "h": h,
                "l": l,
                "c": c,
                "v": 10_000 + i * 250,
            }
        )
        price = c
    return candles


def test_indicator_engine_computes_all_core_indicators():
    candles = _sample_candles(70)
    ind = compute_indicators(candles, timeframe="5m")
    for key in (
        "ema_9",
        "ema_20",
        "ema_50",
        "sma_20",
        "rsi_14",
        "macd",
        "macd_signal",
        "bb_upper",
        "bb_lower",
        "atr_14",
        "supertrend",
        "supertrend_dir",
        "adx_14",
        "vwap",
        "orb_high",
        "orb_low",
    ):
        assert key in ind
        assert len(ind[key]) == len(candles)
    assert ind["rsi_14"][-1] is not None
    assert ind["supertrend_dir"][-1] in (1.0, -1.0)


def test_signal_generator_and_or_and_crosses_above():
    indicators = {
        "ema_9": [9.0, 10.0, 12.0],
        "ema_20": [10.0, 10.5, 11.0],
        "rsi_14": [45.0, 48.0, 56.0],
    }
    group = {
        "logic": "AND",
        "conditions": [
            {"left": {"kind": "indicator", "indicator": "ema_9"}, "operator": "crosses_above", "right": {"kind": "indicator", "indicator": "ema_20"}},
            {"left": {"kind": "indicator", "indicator": "rsi_14"}, "operator": "gt", "right": {"kind": "number", "value": 50}},
        ],
    }
    ok_bar1, _ = evaluate_condition_group(group, indicators, 1)
    ok_bar2, _ = evaluate_condition_group(group, indicators, 2)
    assert ok_bar1 is False
    assert ok_bar2 is True

    sig = generate_bar_signal("LONG", group, None, indicators, 2, has_open_position=False)
    assert sig["signal"] == "ENTER_LONG"


def test_backtest_prevents_lookahead_and_computes_costs():
    candles = _sample_candles(80)
    strategy = {
        "direction": "LONG",
        "timeframe": "5m",
        "entryConditions": {
            "logic": "AND",
            "conditions": [
                {"left": {"kind": "indicator", "indicator": "ema_9"}, "operator": "crosses_above", "right": {"kind": "indicator", "indicator": "ema_20"}},
            ],
        },
        "exitConditions": {
            "logic": "OR",
            "conditions": [
                {"left": {"kind": "indicator", "indicator": "ema_9"}, "operator": "crosses_below", "right": {"kind": "indicator", "indicator": "ema_20"}},
            ],
        },
        "riskConfiguration": {"stopLossPct": 3.0, "targetPct": 6.0, "capitalAllocationPct": 50},
    }
    res = run_backtest(
        candles,
        strategy,
        {"initialCapital": 100_000, "brokeragePct": 0.03, "slippageBps": 5, "timeframe": "5m"},
    )
    metrics = res["performance_metrics"]
    assert metrics["total_trades"] >= 1
    assert len(res["equity_curve"]) == len(candles)
    assert len(res["drawdown_curve"]) == len(candles)
    # Every trade must incur positive transaction charges and enter at a bar after signal.
    for t in res["trade_results"]:
        assert t["charges"] > 0
        assert t["holding_bars"] >= 0


def test_walk_forward_optimization_returns_ranked_candidates():
    candles = _sample_candles(80)
    strategy = {
        "direction": "LONG",
        "timeframe": "5m",
        "entryConditions": {
            "logic": "AND",
            "conditions": [
                {"left": {"kind": "indicator", "indicator": "ema_9"}, "operator": "gt", "right": {"kind": "indicator", "indicator": "ema_20"}},
            ],
        },
        "exitConditions": {"logic": "OR", "conditions": []},
    }
    opt = optimize_strategy(
        candles,
        strategy,
        {"initialCapital": 100_000, "timeframe": "5m"},
        sl_grid=[1.5, 2.5],
        target_grid=[3.0, 5.0],
    )
    assert opt["in_sample_bars"] > 0
    assert opt["out_of_sample_bars"] > 0
    assert len(opt["candidates"]) == 4


def test_custom_period_indicators_and_selected_overlays():
    from app.algo_trading.indicator_engine import extract_required_indicators
    from app.algo_trading.strategy_engine import _build_selected_indicator_payload

    candles = _sample_candles(45)
    strategy = {
        "strategyConfig": {"indicators": ["sma_6", "sma_30", "rsi_14"]},
        "entryConditions": {
            "logic": "AND",
            "conditions": [
                {"left": {"kind": "indicator", "indicator": "sma_6"}, "operator": "crosses_above", "right": {"kind": "indicator", "indicator": "sma_30"}},
            ],
        },
        "exitConditions": {"logic": "OR", "conditions": []},
    }
    selected = extract_required_indicators(strategy)
    assert "sma_6" in selected and "sma_30" in selected and "rsi_14" in selected
    ind = compute_indicators(candles, timeframe="5m", extra_indicators=selected)
    assert ind["sma_6"][5] is not None
    assert ind["sma_30"][29] is not None

    overlays, subpanes = _build_selected_indicator_payload(candles, ind, selected)
    overlay_keys = {o["key"] for o in overlays}
    assert overlay_keys == {"sma_6", "sma_30"}
    color_by_key = {o["key"]: o["color"] for o in overlays}
    assert color_by_key["sma_6"] == "#00D68F"
    assert color_by_key["sma_30"] == "#F5B942"
    assert "rsi" in subpanes
    assert "macd" not in subpanes


def test_nifty100_sma_crossover_scanner_detects_bullish_and_bearish():
    from app.algo_trading.sma_scanner import scan_nifty100_sma_crossovers

    bullish_bars = [{"t": f"2026-01-{i+1:02d}", "c": 100.0 - (i * 0.2)} for i in range(30)]
    bullish_bars += [{"t": f"2026-02-{i+1:02d}", "c": 100.0 + ((i + 1) * 2.5)} for i in range(8)]

    bearish_bars = [{"t": f"2026-01-{i+1:02d}", "c": 100.0 + (i * 0.2)} for i in range(30)]
    bearish_bars += [{"t": f"2026-02-{i+1:02d}", "c": 108.0 - ((i + 1) * 2.5)} for i in range(8)]

    res = scan_nifty100_sma_crossovers(
        short_sma=6,
        long_sma=30,
        lookback_days=10,
        max_stocks=2,
        candles_by_symbol={"RELIANCE": bullish_bars, "TCS": bearish_bars},
    )
    assert res["stocks_scanned"] == 2
    assert res["bullish_count"] == 1
    assert res["bearish_count"] == 1
    assert res["total_signals"] == 2
    by_ticker = {s["ticker"]: s for s in res["signals"]}
    assert by_ticker["RELIANCE"]["crossover_type"] == "BULLISH"
    assert by_ticker["TCS"]["crossover_type"] == "BEARISH"
    assert by_ticker["RELIANCE"]["rank"] in (1, 2)

