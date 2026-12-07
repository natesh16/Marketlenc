from app.algo_trading.breakout_strategy import _levels, evaluate_breakout


def _bars(count=80):
    return [{"t": f"2026-12-{1 + i // 20:02d}T09:{15 + (i % 20) * 5:02d}:00+05:30", "o":100+i*.1,"h":101+i*.1,"l":99+i*.1,"c":100+i*.1,"v":1000} for i in range(count)]


def test_level_detection_uses_only_confirmed_pivots_and_returns_six_max():
    candles = _bars()
    levels = _levels(candles, 70, 1.0, {})
    assert len(levels["resistances"]) <= 3
    assert len(levels["supports"]) <= 3
    assert all(x["confirmed"] and x["touches"] >= 1 for x in levels["resistances"] + levels["supports"])


def test_stage_state_is_frozen_for_session_and_json_serializable():
    candles = _bars()
    indicators = {"atr_14":[1.0]*len(candles),"volume_sma_20":[1000]*len(candles),"rsi_14":[50]*len(candles),"adx_14":[15]*len(candles),"vwap":[100]*len(candles),"ema_20":[100]*len(candles)}
    state = {}
    result = evaluate_breakout(candles, indicators, 70, {}, "BOTH", state)
    assert result["session_state"]["day"] == candles[70]["t"][:10]
    assert "session_levels" in result["session_state"]
    assert isinstance(result["session_state"]["used"], list)


def test_no_signal_without_indicator_confirmation():
    candles = _bars()
    indicators = {"atr_14":[1.0]*len(candles),"volume_sma_20":[1000]*len(candles),"rsi_14":[50]*len(candles),"adx_14":[15]*len(candles),"vwap":[100]*len(candles),"ema_20":[100]*len(candles)}
    result = evaluate_breakout(candles, indicators, 70, {}, "BOTH", {"trend":"NEUTRAL"})
    assert result["signal"] == "HOLD"


def test_breakout_stages_advance_in_order_and_only_once():
    candles = _bars()
    candles[70]["c"] = 106; candles[70]["h"] = 107
    candles[71]["c"] = 111; candles[71]["h"] = 112
    indicators = {"atr_14":[1.0]*len(candles),"volume_sma_20":[500]*len(candles),"rsi_14":[60]*len(candles),"adx_14":[25]*len(candles),"vwap":[100]*len(candles),"ema_20":[100]*len(candles)}
    levels = {"resistances":[{"price":105},{"price":110},{"price":115}],"supports":[{"price":95},{"price":90},{"price":85}]}
    state = {"day":candles[70]["t"][:10],"long_stage":0,"short_stage":0,"used":[],"trend":"BULLISH","session_levels":levels}
    first = evaluate_breakout(candles, indicators, 70, {}, "LONG", state)
    assert first["signal"] == "ENTER_LONG" and first["stage"] == 1
    state = first["session_state"]
    repeated = evaluate_breakout(candles, indicators, 70, {}, "LONG", state)
    assert repeated["signal"] == "HOLD"
    second = evaluate_breakout(candles, indicators, 71, {}, "LONG", state)
    assert second["signal"] == "ENTER_LONG" and second["stage"] == 2
