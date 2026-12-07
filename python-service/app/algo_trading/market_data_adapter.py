"""Market data adapter for algorithmic strategy evaluation and backtesting."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

import pandas as pd
import yfinance as yf

from providers import quotes
from providers.market_clock import market_state, now_utc

IST = ZoneInfo("Asia/Kolkata")


def _normalize_ticker(symbol: str, exchange: str = "NSE") -> str:
    clean = str(symbol or "").strip().upper()
    if not clean:
        raise ValueError("symbol is required")
    if clean.startswith("^") or clean.endswith((".NS", ".BO")):
        return clean
    suffix = ".BO" if exchange.upper() == "BSE" else ".NS"
    return f"{clean}{suffix}"


def _range_for_dates(start_date: str | None, end_date: str | None, timeframe: str) -> str:
    if not start_date:
        return "6mo" if timeframe == "1d" else "1mo" if timeframe in ("1h", "30m") else "5d"
    try:
        start_dt = datetime.fromisoformat(start_date[:10])
        end_dt = datetime.fromisoformat(end_date[:10]) if end_date else datetime.now()
        days = max(1, (end_dt - start_dt).days + 2)
    except ValueError:
        return "3mo" if timeframe == "1d" else "1mo"

    if timeframe == "1m":
        return "5d" if days > 1 else "1d"
    if timeframe in ("5m", "15m", "30m"):
        if days <= 5:
            return "5d"
        return "1mo"
    if timeframe == "1h":
        if days <= 30:
            return "1mo"
        return "3mo"
    if days <= 30:
        return "1mo"
    if days <= 90:
        return "3mo"
    if days <= 180:
        return "6mo"
    return "1y"


def fetch_historical_candles(
    symbol: str,
    exchange: str = "NSE",
    timeframe: str = "5m",
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    """Fetch OHLCV history with honest provenance and date-window quality warnings."""
    ticker = _normalize_ticker(symbol, exchange)
    warnings: list[str] = []

    candles: list[dict[str, Any]] = []
    provider = "Yahoo Finance via yfinance (unofficial, delayed)"
    delay_seconds = 900

    # For explicit date spans on daily/hourly intervals, query yfinance start/end directly first.
    if start_date and timeframe in ("1d", "1h", "30m", "15m", "5m"):
        try:
            start_dt = datetime.fromisoformat(start_date[:10])
            end_dt = (
                datetime.fromisoformat(end_date[:10]) + timedelta(days=1)
                if end_date
                else datetime.now() + timedelta(days=1)
            )
            # Yahoo caps intraday lookback (7d for 1m, 60d for 5m-30m, 730d for 1h).
            max_days = 7 if timeframe == "1m" else 58 if timeframe in ("5m", "15m", "30m") else 720 if timeframe == "1h" else 3650
            earliest = datetime.now() - timedelta(days=max_days)
            effective_start = start_dt
            if start_dt < earliest:
                effective_start = earliest
                warnings.append(
                    f"Intraday {timeframe} history from public feeds is limited to ~{max_days} days; trimmed start to {earliest.date().isoformat()}."
                )

            hist = yf.Ticker(ticker).history(
                start=effective_start.strftime("%Y-%m-%d"),
                end=end_dt.strftime("%Y-%m-%d"),
                interval=timeframe,
                auto_adjust=False,
                prepost=False,
            )
            if hist is not None and not hist.empty:
                for stamp, row in hist.iterrows():
                    o, h, l, c = row.get("Open"), row.get("High"), row.get("Low"), row.get("Close")
                    if pd.isna(o) or pd.isna(h) or pd.isna(l) or pd.isna(c):
                        continue
                    o_f, h_f, l_f, c_f = round(float(o), 2), round(float(h), 2), round(float(l), 2), round(float(c), 2)
                    if min(o_f, h_f, l_f, c_f) <= 0:
                        continue
                    candles.append(
                        {
                            "t": stamp.isoformat() if hasattr(stamp, "isoformat") else str(stamp),
                            "o": o_f,
                            "h": h_f,
                            "l": l_f,
                            "c": c_f,
                            "v": int(row["Volume"]) if pd.notna(row.get("Volume")) else 0,
                        }
                    )
        except Exception as exc:
            warnings.append(f"Date-range history lookup fell back to range feed: {str(exc)[:120]}")

    if not candles:
        try:
            rng = _range_for_dates(start_date, end_date, timeframe)
            payload = quotes.get_candles(ticker, interval=timeframe, range_=rng, force=False)
            candles = payload.get("candles") or []
            provider = str(payload.get("provider") or provider)
            delay_seconds = int(payload.get("delay_seconds") or 0)
        except Exception:
            candles = []

        if not candles and timeframe == "1d" and ticker.endswith(".NS"):
            try:
                from datetime import date as _date
                from providers.nse_suite import fetch_nse_daily_candles

                s_d = _date.fromisoformat(start_date[:10]) if start_date else None
                e_d = _date.fromisoformat(end_date[:10]) if end_date else None
                nse_res = fetch_nse_daily_candles(ticker, from_date=s_d, to_date=e_d)
                if nse_res and nse_res[0]:
                    candles, provider = nse_res
                    delay_seconds = 0
            except Exception:
                pass

        if start_date and candles:
            s_key = start_date[:10]
            e_key = (end_date or "9999-12-31")[:10]
            filtered = [bar for bar in candles if s_key <= str(bar.get("t", ""))[:10] <= e_key]
            if len(filtered) >= 5:
                candles = filtered
            elif candles:
                warnings.append("Requested date range had fewer than 5 bars in current feed window; using full available window.")

    if len(candles) < 30:
        warnings.append(f"Only {len(candles)} candles available; long-period indicators (EMA 50/200) may be incomplete.")

    return {
        "symbol": ticker,
        "exchange": exchange.upper(),
        "timeframe": timeframe,
        "candles": candles,
        "count": len(candles),
        "provider": provider,
        "delay_seconds": delay_seconds,
        "market_state": market_state(),
        "as_of": now_utc().isoformat(),
        "is_stale": False,
        "warnings": warnings,
    }


def fetch_live_context(symbol: str, exchange: str = "NSE", timeframe: str = "5m") -> dict[str, Any]:
    """Fetch recent candles + quote snapshot for deterministic signal evaluation."""
    ticker = _normalize_ticker(symbol, exchange)
    rng = "5d" if timeframe in ("1m", "5m", "15m") else "1mo" if timeframe in ("30m", "1h") else "1y"
    candle_payload = quotes.get_candles(ticker, interval=timeframe, range_=rng, force=True)
    quote_payload = quotes.get_quote(ticker, include_technicals=False)

    return {
        "symbol": ticker,
        "exchange": exchange.upper(),
        "timeframe": timeframe,
        "candles": candle_payload.get("candles") or [],
        "quote": quote_payload,
        "provider": quote_payload.get("provider") or candle_payload.get("provider"),
        "delay_seconds": quote_payload.get("delay_seconds", candle_payload.get("delay_seconds")),
        "market_state": quote_payload.get("market_state") or market_state(),
        "as_of": quote_payload.get("as_of") or now_utc().isoformat(),
        "is_stale": bool(quote_payload.get("is_stale")),
    }
