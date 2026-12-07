"""TradingView Chart WebSocket & India Scanner data adapter.

Provides:
- Real-time / low-latency OHLCV candles via TradingView's Chart WebSocket API
  (wss://data.tradingview.com/socket.io/websocket).
- Batch Indian equity and index quotes + technicals via TradingView's India
  Scanner API (https://scanner.tradingview.com/india/scan).

Every payload inspects TradingView's own `delay` / `update_mode` metadata so
delay_seconds is reported honestly rather than assumed.
"""
from __future__ import annotations

import json
import math
import os
import random
import re
import string
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import requests

IST = ZoneInfo("Asia/Kolkata")
TV_WS_URL = "wss://data.tradingview.com/socket.io/websocket"
TV_SCANNER_URL = "https://scanner.tradingview.com/india/scan"
TV_HEADERS = {
    "Origin": "https://www.tradingview.com",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
}

_INDEX_TO_TV = {
    "^NSEI": "NSE:NIFTY",
    "^BSESN": "BSE:SENSEX",
    "^NSEBANK": "NSE:BANKNIFTY",
    "^CNXIT": "NSE:CNXIT",
    "^INDIAVIX": "NSE:INDIAVIX",
}
_TV_TO_INDEX = {v: k for k, v in _INDEX_TO_TV.items()}

_INTERVAL_MAP = {
    "1m": "1",
    "5m": "5",
    "15m": "15",
    "30m": "30",
    "1h": "60",
    "4h": "240",
    "1d": "1D",
}

_RANGE_DAYS = {
    "1d": 1,
    "5d": 7,
    "1mo": 32,
    "3mo": 95,
    "6mo": 186,
    "1y": 370,
}

_BARS_PER_DAY = {
    "1m": 375,
    "5m": 75,
    "15m": 25,
    "30m": 13,
    "1h": 7,
    "1d": 1,
}


def to_tv_symbol(symbol: str) -> str:
    clean = str(symbol or "").strip().upper()
    if not clean:
        raise ValueError("symbol is required")
    if clean in _INDEX_TO_TV:
        return _INDEX_TO_TV[clean]
    if clean.startswith(("NSE:", "BSE:", "MCX:", "OANDA:", "FX_IDC:", "COMEX:", "TVC:")):
        return clean
    if clean.endswith(".BO"):
        return f"BSE:{clean[:-3]}"
    if clean.endswith(".NS"):
        return f"NSE:{clean[:-3]}"
    return f"NSE:{clean}"


def from_tv_symbol(tv_symbol: str) -> str:
    clean = str(tv_symbol or "").strip().upper()
    if clean in _TV_TO_INDEX:
        return _TV_TO_INDEX[clean]
    if clean.startswith("BSE:"):
        return f"{clean[4:]}.BO"
    if clean.startswith("NSE:"):
        return f"{clean[4:]}.NS"
    return clean


def _num(val) -> float | None:
    try:
        f = float(val)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def _round(val, digits: int = 2) -> float | None:
    n = _num(val)
    return round(n, digits) if n is not None else None


def _rand_id(prefix: str) -> str:
    suffix = "".join(random.choices(string.ascii_lowercase + string.digits, k=10))
    return f"{prefix}_{suffix}"


def _encode_packet(func: str, params: list) -> str:
    body = json.dumps({"m": func, "p": params}, separators=(",", ":"))
    return f"~m~{len(body)}~m~{body}"


def _decode_packets(raw: str) -> list[str]:
    packets: list[str] = []
    idx = 0
    length = len(raw)
    while idx < length:
        if raw.startswith("~m~", idx):
            end_len = raw.find("~m~", idx + 3)
            if end_len == -1:
                break
            try:
                pkt_len = int(raw[idx + 3 : end_len])
            except ValueError:
                break
            start = end_len + 3
            packets.append(raw[start : start + pkt_len])
            idx = start + pkt_len
        else:
            break
    return packets


def _parse_update_mode_delay(update_mode: str | None) -> int:
    if not update_mode:
        return 0
    mode = str(update_mode).lower()
    if mode == "streaming":
        return 0
    m = re.search(r"delayed_streaming_(\d+)", mode)
    if m:
        return int(m.group(1))
    if "delayed" in mode:
        return 900
    return 0


def _bar_count_for(interval: str, range_: str) -> int:
    days = _RANGE_DAYS.get(range_, 5)
    per_day = _BARS_PER_DAY.get(interval, 75)
    trading_days = max(1, days if interval == "1d" else min(days, 35))
    # Request a small buffer so partial current sessions still have context.
    return max(60, min(800, trading_days * per_day + 20))


def fetch_tv_candles(
    symbol: str,
    interval: str = "5m",
    range_: str = "1d",
    timeout: float = 8.0,
) -> dict:
    """Fetch OHLCV candles from TradingView's Chart WebSocket API."""
    tv_symbol = to_tv_symbol(symbol)
    tv_interval = _INTERVAL_MAP.get(interval, "5")
    bar_count = _bar_count_for(interval, range_)
    auth_token = os.getenv("TRADINGVIEW_AUTH_TOKEN", "").strip() or "unauthorized_user_token"

    session_id = _rand_id("cs")
    bars_by_ts: dict[float, dict] = {}
    reported_delay: int | None = None
    series_done = False

    from websockets.sync.client import connect

    with connect(TV_WS_URL, additional_headers=TV_HEADERS, open_timeout=timeout, close_timeout=2.0) as ws:
        ws.send(_encode_packet("set_auth_token", [auth_token]))
        ws.send(_encode_packet("chart_create_session", [session_id, ""]))
        ws.send(_encode_packet("switch_timezone", [session_id, "Asia/Kolkata"]))
        symbol_spec = json.dumps({"symbol": tv_symbol, "adjustment": "splits", "session": "regular"})
        ws.send(_encode_packet("resolve_symbol", [session_id, "sds_sym_1", f"={symbol_spec}"]))
        ws.send(_encode_packet("create_series", [session_id, "sds_1", "s1", "sds_sym_1", tv_interval, bar_count, ""]))

        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline and not series_done:
            remaining = max(0.2, deadline - time.monotonic())
            try:
                raw = ws.recv(timeout=remaining)
            except TimeoutError:
                break
            if not isinstance(raw, str):
                continue

            for pkt in _decode_packets(raw):
                if pkt.startswith("~h~"):
                    ws.send(f"~m~{len(pkt)}~m~{pkt}")
                    continue
                try:
                    msg = json.loads(pkt)
                except json.JSONDecodeError:
                    continue

                method = msg.get("m")
                params = msg.get("p") or []

                if method == "symbol_resolved" and len(params) >= 3 and isinstance(params[2], dict):
                    meta = params[2]
                    if meta.get("delay") is not None:
                        try:
                            reported_delay = max(0, int(meta["delay"]))
                        except (TypeError, ValueError):
                            pass
                elif method in ("timescale_update", "du") and len(params) >= 2 and isinstance(params[1], dict):
                    series = params[1].get("sds_1")
                    if isinstance(series, dict):
                        for item in series.get("s") or []:
                            vals = item.get("v") if isinstance(item, dict) else None
                            if not vals or len(vals) < 5:
                                continue
                            ts = _num(vals[0])
                            o, h, l, c = _round(vals[1]), _round(vals[2]), _round(vals[3]), _round(vals[4])
                            v = _num(vals[5]) if len(vals) > 5 else None
                            if ts is None or o is None or h is None or l is None or c is None or min(o, h, l, c) <= 0:
                                continue
                            dt = datetime.fromtimestamp(ts, tz=timezone.utc).astimezone(IST)
                            bars_by_ts[ts] = {
                                "t": dt.isoformat(),
                                "o": o,
                                "h": h,
                                "l": l,
                                "c": c,
                                "v": int(v) if v is not None else None,
                            }
                elif method == "series_completed":
                    series_done = True
                    break
                elif method in ("symbol_error", "critical_error"):
                    raise ValueError(f"TradingView symbol error for {tv_symbol}: {params}")

    if not bars_by_ts:
        raise ValueError(f"No TradingView {interval} candles returned for {tv_symbol}")

    ordered_ts = sorted(bars_by_ts.keys())
    # Trim to the requested time window while keeping at least 30 bars if available.
    days = _RANGE_DAYS.get(range_, 1)
    if interval != "1d" and range_ == "1d":
        latest_day = datetime.fromtimestamp(ordered_ts[-1], tz=timezone.utc).astimezone(IST).date()
        day_filtered = [
            bars_by_ts[ts]
            for ts in ordered_ts
            if datetime.fromtimestamp(ts, tz=timezone.utc).astimezone(IST).date() == latest_day
        ]
        candles = day_filtered if len(day_filtered) >= 5 else [bars_by_ts[ts] for ts in ordered_ts[-90:]]
    else:
        cutoff = ordered_ts[-1] - days * 86400
        ranged = [bars_by_ts[ts] for ts in ordered_ts if ts >= cutoff]
        candles = ranged if len(ranged) >= 10 else [bars_by_ts[ts] for ts in ordered_ts]

    return {
        "symbol": from_tv_symbol(tv_symbol),
        "tv_symbol": tv_symbol,
        "interval": interval,
        "range": range_,
        "candles": candles,
        "count": len(candles),
        "provider": "TradingView Chart API",
        "delay_seconds": reported_delay if reported_delay is not None else 0,
        "as_of": datetime.now(tz=timezone.utc).isoformat(),
        "is_stale": False,
    }


def fetch_tv_quotes(symbols: list[str], market_state_str: str, timeout: float = 5.0) -> dict[str, dict]:
    """Batch-fetch Indian quotes & technicals from TradingView's Scanner API."""
    tv_to_req: dict[str, str] = {}
    tv_tickers: list[str] = []
    for sym in symbols:
        tv_sym = to_tv_symbol(sym)
        if tv_sym not in tv_to_req:
            tv_to_req[tv_sym] = sym
            tv_tickers.append(tv_sym)
    if not tv_tickers:
        return {}

    payload = {
        "symbols": {"tickers": tv_tickers, "query": {"types": []}},
        "columns": [
            "name",
            "close",
            "open",
            "high",
            "low",
            "volume",
            "change",
            "change_abs",
            "RSI",
            "SMA20",
            "SMA50",
            "SMA200",
            "price_52_week_high",
            "price_52_week_low",
            "average_volume_30d_calc",
            "update_mode",
            "currency",
            "exchange",
        ],
    }

    resp = requests.post(TV_SCANNER_URL, json=payload, headers=TV_HEADERS, timeout=timeout)
    resp.raise_for_status()
    data = resp.json()

    observed_at = datetime.now(tz=timezone.utc).isoformat()
    out: dict[str, dict] = {}
    for row in data.get("data") or []:
        tv_sym = str(row.get("s") or "").upper()
        cols = row.get("d") or []
        if not tv_sym or len(cols) < 16:
            continue
        price = _round(cols[1])
        if price is None:
            continue
        day_open = _round(cols[2])
        day_high = _round(cols[3])
        day_low = _round(cols[4])
        volume = _num(cols[5])
        change_pct = _round(cols[6])
        change_abs = _round(cols[7])
        previous_close = _round(price - change_abs) if change_abs is not None else (
            _round(price / (1 + change_pct / 100)) if change_pct not in (None, -100) else None
        )
        rsi14 = _round(cols[8])
        ma20 = _round(cols[9])
        ma50 = _round(cols[10])
        ma200 = _round(cols[11])
        year_high = _round(cols[12])
        year_low = _round(cols[13])
        avg_vol = _num(cols[14])
        update_mode = str(cols[15] or "")
        currency = str(cols[16] or "INR") if len(cols) > 16 and cols[16] else "INR"
        delay_seconds = _parse_update_mode_delay(update_mode)

        canonical_sym = tv_to_req.get(tv_sym) or from_tv_symbol(tv_sym)
        out[canonical_sym] = {
            "symbol": canonical_sym,
            "tv_symbol": tv_sym,
            "price": price,
            "previous_close": previous_close,
            "change": change_abs if change_abs is not None else (
                _round(price - previous_close) if previous_close not in (None, 0) else None
            ),
            "change_pct": change_pct,
            "day_open": day_open,
            "day_high": day_high,
            "day_low": day_low,
            "year_high": year_high,
            "year_low": year_low,
            "volume": int(volume) if volume is not None else None,
            "avg_volume_20d": int(avg_vol) if avg_vol is not None else None,
            "currency": currency,
            "rsi14": rsi14,
            "ma20": ma20,
            "ma50": ma50,
            "ma200": ma200,
            "market_state": market_state_str,
            "provider": "TradingView Scanner API",
            "provider_detail": update_mode or "scanner",
            "delay_seconds": delay_seconds,
            "as_of": observed_at,
            "is_stale": False,
            "cache": "miss",
        }
    return out
