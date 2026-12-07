"""Live-ish quote and candle provider.

The default adapter is Yahoo Finance via yfinance, which is an unofficial,
typically delayed feed (about 15 minutes for NSE/BSE). Every payload states the
provider, the delay, the market state and when the value was observed, so the
application never implies exchange-real-time data it does not have.

To add a licensed or broker feed later, implement the same `get_quote`,
`get_quotes`, `get_candles` signatures in a new module and switch on
MARKET_DATA_PROVIDER.
"""
from __future__ import annotations

import math
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import pandas as pd
import requests
import yfinance as yf

from providers.market_clock import market_state, now_utc, quote_ttl_seconds, technicals_ttl_seconds
from providers.tradingview_feed import fetch_tv_candles, fetch_tv_quotes

_LOCK = threading.Lock()
_SYMBOL_LOCKS: dict[str, threading.Lock] = {}
_RATE_LIMITED_UNTIL = 0.0
_QUOTE_CACHE: dict[str, tuple[float, dict]] = {}
_CANDLE_CACHE: dict[str, tuple[float, dict]] = {}
_TECH_CACHE: dict[str, tuple[float, dict]] = {}
_DELAY_SECONDS = int(os.getenv("MARKET_DATA_DELAY_SECONDS", "900"))
_PROVIDER = "Yahoo Finance via yfinance (unofficial, delayed)"
_ALLOWED_INTERVALS = {"1m", "5m", "15m", "30m", "1h", "1d"}
_ALLOWED_RANGES = {"1d", "5d", "1mo", "3mo", "6mo", "1y"}
_UPSTOX_BASE = "https://api.upstox.com/v2"
_UPSTOX_INSTRUMENTS: dict[str, tuple[float, str]] = {}


def _use_tradingview() -> bool:
    return os.getenv("MARKET_DATA_PROVIDER", "tradingview").strip().lower() == "tradingview"


def _upstox_enabled() -> bool:
    return os.getenv("MARKET_DATA_PROVIDER", "tradingview").strip().lower() == "upstox"


def _upstox_headers() -> dict[str, str]:
    token = os.getenv("UPSTOX_ACCESS_TOKEN", "").strip()
    if not token:
        raise ValueError("Set UPSTOX_ACCESS_TOKEN to use Upstox market data")
    return {"Authorization": f"Bearer {token}", "Accept": "application/json"}


def _upstox_instrument_key(ticker: str) -> str:
    cached = _UPSTOX_INSTRUMENTS.get(ticker)
    if cached and time.time() - cached[0] < 86400:
        return cached[1]
    symbol = ticker.rsplit(".", 1)[0]
    response = requests.get(f"{_UPSTOX_BASE}/instruments/search", params={
        "query": symbol, "exchanges": "NSE", "segments": "EQ", "records": 30,
    }, headers=_upstox_headers(), timeout=12)
    response.raise_for_status()
    rows = response.json().get("data", [])
    match = next((row for row in rows if row.get("trading_symbol", "").upper() == symbol.upper()
                  and row.get("segment") == "NSE_EQ"), None)
    if not match:
        raise ValueError(f"Upstox could not find NSE equity instrument {symbol}")
    key = match["instrument_key"]
    _UPSTOX_INSTRUMENTS[ticker] = (time.time(), key)
    return key


def _upstox_quotes(tickers: list[str]) -> dict[str, dict]:
    keys = {ticker: _upstox_instrument_key(ticker) for ticker in tickers}
    response = requests.get(f"{_UPSTOX_BASE}/market-quote/quotes", params={
        "instrument_key": ",".join(keys.values()),
    }, headers=_upstox_headers(), timeout=15)
    response.raise_for_status()
    payload = response.json().get("data", {})
    by_key = {item.get("instrument_token"): item for item in payload.values()}
    results = {}
    for ticker, key in keys.items():
        item = by_key.get(key)
        if not item:
            continue
        ohlc = item.get("ohlc") or {}
        ltp = _num(item.get("last_price"))
        close = _num(ohlc.get("close"))
        change = ltp - close if ltp is not None and close is not None else None
        results[ticker] = {
            "symbol": ticker, "price": _round(ltp), "previous_close": _round(close),
            "change": _round(change), "change_pct": _round(change / close * 100 if change is not None and close else None),
            "day_open": _round(ohlc.get("open")), "day_high": _round(ohlc.get("high")),
            "day_low": _round(ohlc.get("low")), "volume": item.get("volume"),
            "currency": "INR", "market_state": market_state(), "provider": "Upstox API",
            "provider_detail": "Upstox Full Market Quotes API", "delay_seconds": 0,
            "as_of": now_utc().isoformat(), "is_stale": False, "cache": "miss",
        }
    return results


def normalize_symbol(symbol: str) -> str:
    ticker = str(symbol or "").strip().upper()
    if not ticker:
        raise ValueError("symbol is required")
    if ticker.startswith("^") or ticker.endswith((".NS", ".BO")):
        return ticker
    return f"{ticker}.NS"


def _num(value):
    try:
        number = float(value)
        return number if math.isfinite(number) else None
    except (TypeError, ValueError):
        return None


def _round(value, digits=2):
    number = _num(value)
    return round(number, digits) if number is not None else None


def _fast_get(fast, *keys):
    for key in keys:
        try:
            value = fast[key]
        except Exception:
            try:
                value = getattr(fast, key)
            except Exception:
                continue
        if value is not None:
            return value
    return None


def _cache_get(cache, key, max_age_seconds: int | None = None):
    with _LOCK:
        hit = cache.get(key)
    if not hit:
        return None
    stored_at, value = hit
    if cache is _QUOTE_CACHE:
        ttl = max_age_seconds if max_age_seconds is not None else quote_ttl_seconds()
    else:
        ttl = technicals_ttl_seconds()
    if time.time() - stored_at > ttl:
        return None
    return value


def _cache_put(cache, key, value):
    with _LOCK:
        cache[key] = (time.time(), value)


def _technicals(ticker: str) -> dict:
    cached = _cache_get(_TECH_CACHE, ticker)
    if cached is not None:
        return cached
    result = {
        "rsi14": None, "ma20": None, "ma50": None, "ma200": None,
        "year_high": None, "year_low": None, "avg_volume_20d": None,
        "history_points": 0, "last_bar_date": None,
    }
    try:
        history = yf.Ticker(ticker).history(period="1y", interval="1d", auto_adjust=False)
        if history is not None and not history.empty:
            close = history["Close"].dropna()
            if len(close) >= 15:
                delta = close.diff()
                gain = delta.clip(lower=0).rolling(14).mean()
                loss = (-delta.clip(upper=0)).rolling(14).mean()
                rs = gain / loss.replace(0, pd.NA)
                result["rsi14"] = _round((100 - (100 / (1 + rs))).iloc[-1])
            if len(close) >= 20:
                result["ma20"] = _round(close.tail(20).mean())
            if len(close) >= 50:
                result["ma50"] = _round(close.tail(50).mean())
            if len(close) >= 100:
                result["ma200"] = _round(close.tail(200).mean())
            if "High" in history:
                result["year_high"] = _round(history["High"].max())
            if "Low" in history:
                result["year_low"] = _round(history["Low"].min())
            if "Volume" in history and len(history["Volume"].dropna()) >= 5:
                result["avg_volume_20d"] = int(history["Volume"].dropna().tail(20).mean())
            result["history_points"] = int(len(close))
            result["last_bar_date"] = str(close.index[-1].date())
    except Exception:
        pass
    _cache_put(_TECH_CACHE, ticker, result)
    return result


def _symbol_lock(ticker: str) -> threading.Lock:
    with _LOCK:
        lock = _SYMBOL_LOCKS.get(ticker)
        if lock is None:
            lock = threading.Lock()
            _SYMBOL_LOCKS[ticker] = lock
        return lock


def _is_rate_limit_exc(exc: Exception) -> bool:
    text = str(exc).lower()
    return "429" in text or "too many requests" in text or "rate limit" in text


def _quote_one(symbol: str, include_technicals: bool = True, max_age_seconds: int | None = None) -> dict:
    global _RATE_LIMITED_UNTIL
    ticker = normalize_symbol(symbol)
    cache_key = ticker if include_technicals else f"lite:{ticker}"
    cached = _cache_get(_QUOTE_CACHE, cache_key, max_age_seconds=max_age_seconds)
    if cached is not None:
        return {**cached, "cache": "hit"}

    with _symbol_lock(cache_key):
        cached = _cache_get(_QUOTE_CACHE, cache_key, max_age_seconds=max_age_seconds)
        if cached is not None:
            return {**cached, "cache": "hit"}
        if time.time() < _RATE_LIMITED_UNTIL:
            raise ValueError(f"Upstream quote provider is cooling down after rate limiting for {ticker}.")

        observed_at = now_utc().isoformat()
        state = market_state()
        price = previous_close = day_open = day_high = day_low = None
        year_high = year_low = volume = currency = None
        source_detail = "fast_info"
        try:
            instrument = yf.Ticker(ticker)
            fast = instrument.fast_info
            price = _num(_fast_get(fast, "last_price", "lastPrice"))
            previous_close = _num(_fast_get(fast, "previous_close", "previousClose", "regular_market_previous_close"))
            day_open = _num(_fast_get(fast, "open"))
            day_high = _num(_fast_get(fast, "day_high", "dayHigh"))
            day_low = _num(_fast_get(fast, "day_low", "dayLow"))
            year_high = _num(_fast_get(fast, "year_high", "yearHigh"))
            year_low = _num(_fast_get(fast, "year_low", "yearLow"))
            volume = _num(_fast_get(fast, "last_volume", "lastVolume"))
            currency = _fast_get(fast, "currency") or "INR"
        except Exception as exc:
            if _is_rate_limit_exc(exc):
                _RATE_LIMITED_UNTIL = time.time() + 30.0

        # Fallback: derive the quote from the most recent daily bars.
        if price is None or previous_close is None:
            try:
                daily = yf.Ticker(ticker).history(period="1mo", interval="1d", auto_adjust=False)
                close = daily["Close"].dropna()
                if not close.empty:
                    price = price if price is not None else _num(close.iloc[-1])
                    previous_close = previous_close if previous_close is not None else (
                        _num(close.iloc[-2]) if len(close) > 1 else None)
                    day_open = day_open if day_open is not None else _num(daily["Open"].iloc[-1])
                    day_high = day_high if day_high is not None else _num(daily["High"].iloc[-1])
                    day_low = day_low if day_low is not None else _num(daily["Low"].iloc[-1])
                    volume = volume if volume is not None else _num(daily["Volume"].iloc[-1])
                    source_detail = "daily_history"
            except Exception as exc:
                if _is_rate_limit_exc(exc):
                    _RATE_LIMITED_UNTIL = time.time() + 30.0

        if price is None and ticker.endswith(".NS"):
            try:
                from providers.nse_suite import fetch_nse_live_quote

                nse_q = fetch_nse_live_quote(ticker)
                if nse_q and nse_q.get("price") is not None:
                    price = nse_q.get("price")
                    previous_close = previous_close if previous_close is not None else nse_q.get("previous_close")
                    day_open = day_open if day_open is not None else nse_q.get("day_open")
                    day_high = day_high if day_high is not None else nse_q.get("day_high")
                    day_low = day_low if day_low is not None else nse_q.get("day_low")
                    year_high = year_high if year_high is not None else nse_q.get("year_high")
                    year_low = year_low if year_low is not None else nse_q.get("year_low")
                    volume = volume if volume is not None else nse_q.get("volume")
                    source_detail = str(nse_q.get("provider_detail") or "nse_suite")
            except Exception:
                pass

        if price is None:
            raise ValueError(f"No quote available for {ticker}. Check the NSE/BSE symbol or provider availability.")

        tech = _technicals(ticker) if include_technicals else {}
        if year_high is None:
            year_high = tech.get("year_high")
        if year_low is None:
            year_low = tech.get("year_low")

        change = price - previous_close if previous_close not in (None, 0) else None
        change_pct = (change / previous_close * 100) if change is not None and previous_close else None
        quote = {
            "symbol": ticker,
            "price": _round(price),
            "previous_close": _round(previous_close),
            "change": _round(change),
            "change_pct": _round(change_pct),
            "day_open": _round(day_open),
            "day_high": _round(day_high),
            "day_low": _round(day_low),
            "year_high": _round(year_high),
            "year_low": _round(year_low),
            "volume": int(volume) if volume is not None else None,
            "avg_volume_20d": tech.get("avg_volume_20d"),
            "currency": currency or "INR",
            "rsi14": tech.get("rsi14"),
            "ma20": tech.get("ma20"),
            "ma50": tech.get("ma50"),
            "ma200": tech.get("ma200"),
            "history_points": tech.get("history_points"),
            "last_bar_date": tech.get("last_bar_date"),
            "market_state": state,
            "provider": _PROVIDER,
            "provider_detail": source_detail,
            "delay_seconds": _DELAY_SECONDS,
            "as_of": observed_at,
            "is_stale": False,
            "cache": "miss",
        }
        _cache_put(_QUOTE_CACHE, cache_key, {k: v for k, v in quote.items() if k != "cache"})
        return quote


def get_quote(symbol: str, include_technicals: bool = True, max_age_seconds: int | None = None) -> dict:
    ticker = normalize_symbol(symbol)
    cache_key = ticker if include_technicals else f"lite:{ticker}"
    cached = _cache_get(_QUOTE_CACHE, cache_key, max_age_seconds=max_age_seconds)
    if cached is not None:
        return {**cached, "cache": "hit"}
    if _upstox_enabled():
        try:
            quote = _upstox_quotes([ticker]).get(ticker)
            if quote and quote.get("price") is not None:
                if include_technicals:
                    tech = _technicals(ticker)
                    quote.update(tech)
                _cache_put(_QUOTE_CACHE, cache_key, {k: v for k, v in quote.items() if k != "cache"})
                return quote
        except Exception:
            pass
    if _use_tradingview():
        try:
            tv_map = fetch_tv_quotes([ticker], market_state())
            tv_quote = tv_map.get(ticker)
            if tv_quote and tv_quote.get("price") is not None:
                _cache_put(_QUOTE_CACHE, cache_key, {k: v for k, v in tv_quote.items() if k != "cache"})
                return tv_quote
        except Exception:
            pass
    return _quote_one(symbol, include_technicals=include_technicals, max_age_seconds=max_age_seconds)


def get_quotes(
    symbols: list[str],
    include_technicals: bool = True,
    max_age_seconds: int | None = None,
) -> list[dict]:
    unique: list[str] = []
    seen = set()
    for symbol in symbols:
        try:
            ticker = normalize_symbol(symbol)
        except ValueError:
            continue
        if ticker not in seen:
            seen.add(ticker)
            unique.append(ticker)
    if not unique:
        return []

    by_symbol: dict[str, dict] = {}
    missing: list[str] = []
    for ticker in unique:
        cache_key = ticker if include_technicals else f"lite:{ticker}"
        cached = _cache_get(_QUOTE_CACHE, cache_key, max_age_seconds=max_age_seconds)
        if cached is not None:
            by_symbol[ticker] = {**cached, "cache": "hit"}
        else:
            missing.append(ticker)

    if missing and _use_tradingview():
        try:
            tv_map = fetch_tv_quotes(missing, market_state())
            for ticker, tv_quote in tv_map.items():
                if tv_quote and tv_quote.get("price") is not None:
                    by_symbol[ticker] = tv_quote
                    cache_key = ticker if include_technicals else f"lite:{ticker}"
                    _cache_put(_QUOTE_CACHE, cache_key, {k: v for k, v in tv_quote.items() if k != "cache"})
            missing = [ticker for ticker in missing if ticker not in by_symbol]
        except Exception:
            pass

    if missing and _upstox_enabled():
        try:
            upstox_map = _upstox_quotes(missing)
            for ticker, quote in upstox_map.items():
                if quote.get("price") is not None:
                    if include_technicals:
                        quote.update(_technicals(ticker))
                    by_symbol[ticker] = quote
                    cache_key = ticker if include_technicals else f"lite:{ticker}"
                    _cache_put(_QUOTE_CACHE, cache_key, {k: v for k, v in quote.items() if k != "cache"})
            missing = [ticker for ticker in missing if ticker not in by_symbol]
        except Exception:
            pass

    if missing:
        with ThreadPoolExecutor(max_workers=min(8, len(missing))) as pool:
            futures = {
                pool.submit(_quote_one_safe, ticker, include_technicals, max_age_seconds): ticker
                for ticker in missing
            }
            for future, ticker in futures.items():
                by_symbol[ticker] = future.result()

    return [by_symbol[ticker] for ticker in unique if ticker in by_symbol]


def _quote_one_safe(ticker: str, include_technicals: bool = True, max_age_seconds: int | None = None) -> dict:
    try:
        return _quote_one(ticker, include_technicals=include_technicals, max_age_seconds=max_age_seconds)
    except Exception as exc:
        return {
            "symbol": ticker, "error": str(exc)[:220], "market_state": market_state(),
            "provider": _PROVIDER, "delay_seconds": _DELAY_SECONDS,
            "as_of": now_utc().isoformat(), "is_stale": True,
        }


def get_candles(symbol: str, interval: str = "5m", range_: str = "1d", force: bool = False) -> dict:
    ticker = normalize_symbol(symbol)
    interval = interval if interval in _ALLOWED_INTERVALS else "5m"
    range_ = range_ if range_ in _ALLOWED_RANGES else "1d"
    if interval == "1m" and range_ not in ("1d", "5d"):
        range_ = "1d"

    cache_key = f"{ticker}:{interval}:{range_}"
    candle_ttl = 2.0 if interval in ("1m", "5m") else 5.0
    if not force:
        with _LOCK:
            hit = _CANDLE_CACHE.get(cache_key)
        if hit and (time.time() - hit[0]) < candle_ttl:
            return {**hit[1], "cache": "hit"}

    if _use_tradingview():
        try:
            tv_payload = fetch_tv_candles(ticker, interval=interval, range_=range_)
            result = {**tv_payload, "symbol": ticker, "market_state": market_state()}
            with _LOCK:
                if len(_CANDLE_CACHE) >= 200:
                    _CANDLE_CACHE.pop(next(iter(_CANDLE_CACHE)), None)
                _CANDLE_CACHE[cache_key] = (time.time(), result)
            return {**result, "cache": "miss"}
        except Exception:
            pass

    candles: list[dict] = []
    used_provider = _PROVIDER
    used_delay = _DELAY_SECONDS
    try:
        history = yf.Ticker(ticker).history(period=range_, interval=interval, auto_adjust=False, prepost=False)
        if history is not None and not history.empty:
            for stamp, row in history.iterrows():
                try:
                    o = _round(row.get("Open"))
                    h = _round(row.get("High"))
                    l = _round(row.get("Low"))
                    c = _round(row.get("Close"))
                    if o is None or h is None or l is None or c is None or min(o, h, l, c) <= 0:
                        continue
                    candles.append({
                        "t": stamp.isoformat() if hasattr(stamp, "isoformat") else str(stamp),
                        "o": o, "h": h, "l": l, "c": c,
                        "v": int(row["Volume"]) if pd.notna(row.get("Volume")) else None,
                    })
                except Exception:
                    continue
    except Exception:
        candles = []

    if not candles and interval == "1d" and ticker.endswith(".NS"):
        try:
            from providers.nse_suite import fetch_nse_daily_candles

            nse_res = fetch_nse_daily_candles(ticker)
            if nse_res and nse_res[0]:
                candles, used_provider = nse_res
                used_delay = 0
        except Exception:
            pass

    if not candles:
        raise ValueError(f"No {interval} candles returned for {ticker}")
    result = {
        "symbol": ticker, "interval": interval, "range": range_, "candles": candles,
        "count": len(candles), "market_state": market_state(),
        "provider": used_provider, "delay_seconds": used_delay,
        "as_of": now_utc().isoformat(), "is_stale": False,
    }
    with _LOCK:
        if len(_CANDLE_CACHE) >= 200:
            _CANDLE_CACHE.pop(next(iter(_CANDLE_CACHE)), None)
        _CANDLE_CACHE[cache_key] = (time.time(), result)
    return {**result, "cache": "miss"}


def provider_status() -> dict:
    tv_active = _use_tradingview()
    provider_mode = os.getenv("MARKET_DATA_PROVIDER", "tradingview").strip().lower()
    if provider_mode == "upstox":
        return {
            "provider": "Upstox API" if os.getenv("UPSTOX_ACCESS_TOKEN", "").strip() else "Upstox API (token required)",
            "mode": provider_mode, "configured": bool(os.getenv("UPSTOX_ACCESS_TOKEN", "").strip()),
            "delay_seconds": 0, "quote_cache_ttl_seconds": quote_ttl_seconds(),
            "technicals_cache_ttl_seconds": technicals_ttl_seconds(),
            "as_of": datetime.now(tz=timezone.utc).isoformat(),
        }
    return {
        "provider": "TradingView Chart & Scanner API (with Yahoo fallback)" if tv_active else _PROVIDER,
        "mode": os.getenv("MARKET_DATA_PROVIDER", "tradingview"),
        "delay_seconds": None if tv_active else _DELAY_SECONDS,
        "quote_cache_ttl_seconds": quote_ttl_seconds(),
        "technicals_cache_ttl_seconds": technicals_ttl_seconds(),
        "as_of": datetime.now(tz=timezone.utc).isoformat(),
    }


_INDIA_INDICES = [
    {"symbol": "^NSEI", "label": "NIFTY 50", "exchange": "NSE", "kind": "index"},
    {"symbol": "^BSESN", "label": "SENSEX", "exchange": "BSE", "kind": "index"},
    {"symbol": "^NSEBANK", "label": "NIFTY BANK", "exchange": "NSE", "kind": "index"},
    {"symbol": "^CNXIT", "label": "NIFTY IT", "exchange": "NSE", "kind": "index"},
    {"symbol": "^INDIAVIX", "label": "INDIA VIX", "exchange": "NSE", "kind": "index"},
]

_INDIA_BENCHMARKS = [
    {"symbol": "RELIANCE.NS", "label": "RELIANCE", "exchange": "NSE", "kind": "stock"},
    {"symbol": "TCS.NS", "label": "TCS", "exchange": "NSE", "kind": "stock"},
    {"symbol": "HDFCBANK.NS", "label": "HDFCBANK", "exchange": "NSE", "kind": "stock"},
    {"symbol": "INFY.NS", "label": "INFY", "exchange": "NSE", "kind": "stock"},
    {"symbol": "SBIN.NS", "label": "SBIN", "exchange": "NSE", "kind": "stock"},
    {"symbol": "ITC.NS", "label": "ITC", "exchange": "NSE", "kind": "stock"},
]


def _fetch_overview_item(meta: dict, force: bool = False) -> dict:
    sym = meta["symbol"]
    cache_key = f"lite:{sym}"
    if force:
        with _LOCK:
            _QUOTE_CACHE.pop(cache_key, None)
    try:
        q = _quote_one(sym, include_technicals=False)
        return {
            "symbol": meta["label"],
            "ticker": sym,
            "exchange": meta["exchange"],
            "kind": meta["kind"],
            "price": q.get("price"),
            "previous_close": q.get("previous_close"),
            "change": q.get("change"),
            "change_pct": q.get("change_pct"),
            "day_high": q.get("day_high"),
            "day_low": q.get("day_low"),
            "as_of": q.get("as_of"),
            "is_stale": bool(q.get("is_stale")),
        }
    except Exception as exc:
        return {
            "symbol": meta["label"],
            "ticker": sym,
            "exchange": meta["exchange"],
            "kind": meta["kind"],
            "price": None,
            "change": None,
            "change_pct": None,
            "error": str(exc)[:180],
            "is_stale": True,
        }


def get_india_overview(force: bool = False) -> dict:
    """Return live/delayed quotes for Indian national indices and key benchmark stocks."""
    if not force:
        cached = _cache_get(_QUOTE_CACHE, "india:overview")
        if cached is not None:
            return {**cached, "cache": "hit"}

    all_meta = _INDIA_INDICES + _INDIA_BENCHMARKS
    tv_quotes: dict[str, dict] = {}
    if _use_tradingview():
        try:
            tv_quotes = fetch_tv_quotes([m["symbol"] for m in all_meta], market_state())
        except Exception:
            tv_quotes = {}

    def _resolve_item(meta: dict) -> dict:
        sym = meta["symbol"]
        tv_q = tv_quotes.get(sym)
        if tv_q and tv_q.get("price") is not None:
            return {
                "symbol": meta["label"],
                "ticker": sym,
                "exchange": meta["exchange"],
                "kind": meta["kind"],
                "price": tv_q.get("price"),
                "previous_close": tv_q.get("previous_close"),
                "change": tv_q.get("change"),
                "change_pct": tv_q.get("change_pct"),
                "day_high": tv_q.get("day_high"),
                "day_low": tv_q.get("day_low"),
                "as_of": tv_q.get("as_of"),
                "is_stale": bool(tv_q.get("is_stale")),
                "_delay_seconds": tv_q.get("delay_seconds"),
            }
        return _fetch_overview_item(meta, force=force)

    missing_meta = [m for m in all_meta if not (tv_quotes.get(m["symbol"]) and tv_quotes[m["symbol"]].get("price") is not None)]
    fallback_items: dict[str, dict] = {}
    if missing_meta:
        with ThreadPoolExecutor(max_workers=min(8, len(missing_meta))) as pool:
            for meta, res in zip(missing_meta, pool.map(lambda m: _fetch_overview_item(m, force=force), missing_meta)):
                fallback_items[meta["symbol"]] = res

    fetched = []
    delays = []
    for meta in all_meta:
        sym = meta["symbol"]
        if sym in fallback_items:
            fetched.append(fallback_items[sym])
            delays.append(_DELAY_SECONDS)
        else:
            item = _resolve_item(meta)
            d = item.pop("_delay_seconds", None)
            if d is not None:
                delays.append(int(d))
            fetched.append(item)

    indices = [item for item in fetched if item["kind"] == "index"]
    stocks = [item for item in fetched if item["kind"] == "stock"]
    used_tv = any(m["symbol"] in tv_quotes for m in all_meta)
    observed_delay = max(delays) if delays else (_DELAY_SECONDS if not used_tv else 0)
    payload = {
        "market_state": market_state(),
        "provider": "TradingView Scanner API" if used_tv else _PROVIDER,
        "delay_seconds": observed_delay,
        "fetched_at": now_utc().isoformat(),
        "indices": indices,
        "stocks": stocks,
        "cache": "miss",
    }
    _cache_put(_QUOTE_CACHE, "india:overview", {k: v for k, v in payload.items() if k != "cache"})
    return payload
