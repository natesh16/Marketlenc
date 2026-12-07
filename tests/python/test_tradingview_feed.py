import json
import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python-service"))

from providers import quotes, tradingview_feed  # noqa: E402


def test_symbol_mapping_roundtrip():
    assert tradingview_feed.to_tv_symbol("^NSEI") == "NSE:NIFTY"
    assert tradingview_feed.to_tv_symbol("^BSESN") == "BSE:SENSEX"
    assert tradingview_feed.to_tv_symbol("^NSEBANK") == "NSE:BANKNIFTY"
    assert tradingview_feed.to_tv_symbol("RELIANCE.NS") == "NSE:RELIANCE"
    assert tradingview_feed.to_tv_symbol("TCS.BO") == "BSE:TCS"
    assert tradingview_feed.to_tv_symbol("INFY") == "NSE:INFY"

    assert tradingview_feed.from_tv_symbol("NSE:NIFTY") == "^NSEI"
    assert tradingview_feed.from_tv_symbol("BSE:SENSEX") == "^BSESN"
    assert tradingview_feed.from_tv_symbol("NSE:RELIANCE") == "RELIANCE.NS"
    assert tradingview_feed.from_tv_symbol("BSE:TCS") == "TCS.BO"


def test_parse_update_mode_delay():
    assert tradingview_feed._parse_update_mode_delay("streaming") == 0
    assert tradingview_feed._parse_update_mode_delay("delayed_streaming_900") == 900
    assert tradingview_feed._parse_update_mode_delay("delayed_streaming_600") == 600
    assert tradingview_feed._parse_update_mode_delay(None) == 0


def test_packet_encode_decode_roundtrip():
    pkt = tradingview_feed._encode_packet("set_auth_token", ["unauthorized_user_token"])
    decoded = tradingview_feed._decode_packets(pkt + "~m~4~m~~h~1")
    assert len(decoded) == 2
    assert json.loads(decoded[0]) == {"m": "set_auth_token", "p": ["unauthorized_user_token"]}
    assert decoded[1] == "~h~1"


def test_fetch_tv_quotes_parses_scanner_payload():
    fake_resp = MagicMock()
    fake_resp.json.return_value = {
        "data": [
            {
                "s": "NSE:RELIANCE",
                "d": [
                    "RELIANCE",
                    1310.5,
                    1300.0,
                    1315.0,
                    1295.0,
                    5_400_000,
                    1.25,
                    16.18,
                    58.4,
                    1290.0,
                    1275.0,
                    1250.0,
                    1600.0,
                    1100.0,
                    4_200_000,
                    "streaming",
                    "INR",
                    "NSE",
                ],
            }
        ]
    }
    fake_resp.raise_for_status.return_value = None

    with patch.object(tradingview_feed.requests, "post", return_value=fake_resp):
        result = tradingview_feed.fetch_tv_quotes(["RELIANCE.NS"], "OPEN")

    assert "RELIANCE.NS" in result
    q = result["RELIANCE.NS"]
    assert q["price"] == 1310.5
    assert q["previous_close"] == 1294.32
    assert q["change_pct"] == 1.25
    assert q["rsi14"] == 58.4
    assert q["delay_seconds"] == 0
    assert q["provider"] == "TradingView Scanner API"


def test_fetch_tv_candles_parses_ws_frames_and_echoes_heartbeat():
    frame1 = tradingview_feed._encode_packet(
        "symbol_resolved",
        ["cs_test", "sds_sym_1", {"delay": 0, "pro_name": "NSE:NIFTY"}],
    )
    frame2 = tradingview_feed._encode_packet(
        "timescale_update",
        [
            "cs_test",
            {
                "sds_1": {
                    "s": [
                        {"i": 0, "v": [1764820000, 24000.0, 24020.0, 23990.0, 24015.0, 1000]},
                        {"i": 1, "v": [1764820300, 24015.0, 24040.0, 24010.0, 24035.0, 1500]},
                    ]
                }
            },
        ],
    )
    frame3 = tradingview_feed._encode_packet("series_completed", ["cs_test", "sds_1", "ok", "s1"])

    fake_ws = MagicMock()
    fake_ws.recv.side_effect = ["~m~4~m~~h~1", frame1 + frame2 + frame3]
    fake_cm = MagicMock()
    fake_cm.__enter__.return_value = fake_ws
    fake_cm.__exit__.return_value = False

    with patch("websockets.sync.client.connect", return_value=fake_cm):
        payload = tradingview_feed.fetch_tv_candles("^NSEI", interval="5m", range_="1d")

    assert payload["symbol"] == "^NSEI"
    assert payload["tv_symbol"] == "NSE:NIFTY"
    assert payload["provider"] == "TradingView Chart API"
    assert payload["delay_seconds"] == 0
    assert payload["count"] == 2
    assert payload["candles"][-1]["c"] == 24035.0
    # Verify heartbeat echo was sent back to keep socket alive.
    sent_calls = [call.args[0] for call in fake_ws.send.call_args_list]
    assert "~m~4~m~~h~1" in sent_calls


def test_quotes_get_candles_uses_tradingview_first(monkeypatch):
    quotes._CANDLE_CACHE.clear()
    monkeypatch.setenv("MARKET_DATA_PROVIDER", "tradingview")
    expected = {
        "symbol": "TCS.NS",
        "tv_symbol": "NSE:TCS",
        "interval": "5m",
        "range": "1d",
        "candles": [{"t": "2026-12-04T10:00:00+05:30", "o": 4100.0, "h": 4110.0, "l": 4095.0, "c": 4108.0, "v": 100}],
        "count": 1,
        "provider": "TradingView Chart API",
        "delay_seconds": 0,
        "as_of": "2026-12-04T04:30:00+00:00",
        "is_stale": False,
    }
    monkeypatch.setattr(quotes, "fetch_tv_candles", lambda *_a, **_kw: expected)

    out = quotes.get_candles("TCS", interval="5m", range_="1d", force=True)
    assert out["provider"] == "TradingView Chart API"
    assert out["delay_seconds"] == 0
    assert out["count"] == 1
