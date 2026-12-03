from agents import intraday_play_agent as ipa


def test_compute_intraday_metrics_derives_rvol_gap_vwap_and_orb():
    quote = {
        "price": 1545.0,
        "previous_close": 1500.0,
        "day_open": 1530.0,
        "day_high": 1555.0,
        "day_low": 1525.0,
        "change": 45.0,
        "change_pct": 3.0,
        "volume": 5_000_000,
        "avg_volume_20d": 2_000_000,
        "rsi14": 68.4,
        "ma20": 1480.0,
        "market_state": "OPEN",
    }
    candles = [
        {"o": 1530.0, "h": 1540.0, "l": 1525.0, "c": 1535.0, "v": 1000},
        {"o": 1535.0, "h": 1548.0, "l": 1532.0, "c": 1545.0, "v": 2000},
    ]
    metrics = ipa._compute_intraday_metrics(quote, candles)
    assert metrics["rvol"] == 2.5
    assert metrics["rvol_abnormal"] is True
    assert metrics["gap_pct"] == 2.0
    assert metrics["day_range_pct"] == 2.0
    assert metrics["opening_range_high"] == 1548.0
    assert metrics["opening_range_low"] == 1525.0
    assert metrics["vwap"] is not None


def test_normalize_verdict_enforces_strict_schema():
    raw = {
        "ticker": "reliance",
        "in_play_status": "high conviction",
        "catalyst_type": "order-win",
        "directional_bias": "bullish",
        "catalyst_summary": "Won major contract.",
        "key_risk_or_trap": "Watch opening gap fade.",
        "intraday_execution_note": "Wait for ORB hold above VWAP.",
        "extra_field": "ignored",
    }
    verdict = ipa._normalize_verdict(raw, "RELIANCE")
    assert set(verdict.keys()) == {
        "ticker",
        "in_play_status",
        "catalyst_type",
        "directional_bias",
        "catalyst_summary",
        "key_risk_or_trap",
        "intraday_execution_note",
    }
    assert verdict["ticker"] == "RELIANCE"
    assert verdict["in_play_status"] == "HIGH_CONVICTION"
    assert verdict["catalyst_type"] == "ORDER_WIN"
    assert verdict["directional_bias"] == "BULLISH"


def test_deterministic_verdict_flags_high_conviction_and_ignore():
    high = ipa._deterministic_verdict(
        "TCS",
        {"rvol": 2.4, "change_pct": 3.1, "gap_pct": 1.8, "day_range_pct": 2.6, "vwap": 2600.0},
        [{"title": "TCS Q3 earnings beat estimates with raised FY guidance"}],
    )
    assert high["in_play_status"] == "HIGH_CONVICTION"
    assert high["catalyst_type"] == "EARNINGS"
    assert high["directional_bias"] == "BULLISH"

    low = ipa._deterministic_verdict(
        "ITC",
        {"rvol": 0.8, "change_pct": 0.1, "gap_pct": 0.0, "day_range_pct": 0.4},
        [],
    )
    assert low["in_play_status"] == "IGNORE"
    assert low["catalyst_type"] == "NONE"
    assert low["directional_bias"] == "NEUTRAL"


def test_analyze_stock_in_play_uses_ai_json_and_falls_back_cleanly(monkeypatch):
    monkeypatch.setattr(
        ipa.quotes,
        "get_quote",
        lambda *_a, **_kw: {
            "symbol": "HDFCBANK.NS",
            "price": 1700.0,
            "previous_close": 1660.0,
            "day_open": 1680.0,
            "day_high": 1710.0,
            "day_low": 1675.0,
            "change": 40.0,
            "change_pct": 2.41,
            "volume": 4_500_000,
            "avg_volume_20d": 1_800_000,
            "market_state": "OPEN",
        },
    )
    monkeypatch.setattr(ipa.quotes, "get_candles", lambda *_a, **_kw: {"candles": []})
    monkeypatch.setattr(
        ipa.quotes,
        "get_india_overview",
        lambda **_kw: {"indices": [{"symbol": "NIFTY 50", "price": 25600.0, "change_pct": -0.4}]},
    )
    monkeypatch.setattr(
        ipa,
        "fetch_monitoring_news",
        lambda *_a, **_kw: ([{"title": "HDFC Bank announces major block deal", "publisher": "Mint"}], "success"),
    )
    monkeypatch.setattr(ipa, "fetch_india_news_sections", lambda **_kw: {"sections": []})

    monkeypatch.setattr(
        ipa,
        "ask_json",
        lambda _prompt: (
            {
                "ticker": "HDFCBANK",
                "in_play_status": "HIGH_CONVICTION",
                "catalyst_type": "BLOCK_DEAL",
                "directional_bias": "BULLISH",
                "catalyst_summary": "Large institutional block deal driving 2.5x RVOL.",
                "key_risk_or_trap": "Watch supply overhead near 1710.",
                "intraday_execution_note": "Enter on 5m ORB above 1710 with VWAP support.",
            },
            {"provider": "gemini", "model": "gemini-2.5-flash", "attempted_providers": ["gemini"], "latency_ms": 120.0},
        ),
    )

    res = ipa.analyze_stock_in_play("HDFCBANK")
    assert res["verdict"]["in_play_status"] == "HIGH_CONVICTION"
    assert res["verdict"]["catalyst_type"] == "BLOCK_DEAL"
    assert res["metrics"]["rvol"] == 2.5
    assert res["meta"]["fallback"] is False

    monkeypatch.setattr(
        ipa,
        "ask_json",
        lambda _prompt: (None, {"provider": "none", "errors": ["rate limit"], "attempted_providers": ["gemini"], "latency_ms": 50.0}),
    )
    res_fb = ipa.analyze_stock_in_play("HDFCBANK")
    assert res_fb["verdict"]["ticker"] == "HDFCBANK"
    assert res_fb["meta"]["fallback"] is True
    assert res_fb["meta"]["provider"] == "deterministic"
