"""Nifty 100 SMA Crossover Scanner for Bullish and Bearish daily signals."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import pandas as pd
import yfinance as yf

# Representative Nifty 100 large-cap NSE constituents (symbol, company name).
NIFTY_100_UNIVERSE: list[tuple[str, str]] = [
    ("RELIANCE", "Reliance Industries Ltd"),
    ("TCS", "Tata Consultancy Services Ltd"),
    ("HDFCBANK", "HDFC Bank Ltd"),
    ("BHARTIARTL", "Bharti Airtel Ltd"),
    ("ICICIBANK", "ICICI Bank Ltd"),
    ("INFY", "Infosys Ltd"),
    ("SBIN", "State Bank of India"),
    ("HINDUNILVR", "Hindustan Unilever Ltd"),
    ("ITC", "ITC Ltd"),
    ("LT", "Larsen & Toubro Ltd"),
    ("KOTAKBANK", "Kotak Mahindra Bank Ltd"),
    ("AXISBANK", "Axis Bank Ltd"),
    ("BAJFINANCE", "Bajaj Finance Ltd"),
    ("HCLTECH", "HCL Technologies Ltd"),
    ("MARUTI", "Maruti Suzuki India Ltd"),
    ("SUNPHARMA", "Sun Pharmaceutical Industries Ltd"),
    ("ASIANPAINT", "Asian Paints Ltd"),
    ("NTPC", "NTPC Ltd"),
    ("ONGC", "Oil & Natural Gas Corporation Ltd"),
    ("TITAN", "Titan Company Ltd"),
    ("ULTRACEMCO", "UltraTech Cement Ltd"),
    ("WIPRO", "Wipro Ltd"),
    ("ADANIENT", "Adani Enterprises Ltd"),
    ("ADANIPORTS", "Adani Ports & Special Economic Zone Ltd"),
    ("POWERGRID", "Power Grid Corporation of India Ltd"),
    ("M&M", "Mahindra & Mahindra Ltd"),
    ("TATAMOTORS", "Tata Motors Ltd"),
    ("TATASTEEL", "Tata Steel Ltd"),
    ("JSWSTEEL", "JSW Steel Ltd"),
    ("COALINDIA", "Coal India Ltd"),
    ("BAJAJFINSV", "Bajaj Finserv Ltd"),
    ("BAJAJ-AUTO", "Bajaj Auto Ltd"),
    ("NESTLEIND", "Nestle India Ltd"),
    ("TECHM", "Tech Mahindra Ltd"),
    ("GRASIM", "Grasim Industries Ltd"),
    ("HINDALCO", "Hindalco Industries Ltd"),
    ("INDUSINDBK", "IndusInd Bank Ltd"),
    ("CIPLA", "Cipla Ltd"),
    ("DRREDDY", "Dr. Reddy's Laboratories Ltd"),
    ("APOLLOHOSP", "Apollo Hospitals Enterprise Ltd"),
    ("EICHERMOT", "Eicher Motors Ltd"),
    ("HEROMOTOCO", "Hero MotoCorp Ltd"),
    ("BRITANNIA", "Britannia Industries Ltd"),
    ("BPCL", "Bharat Petroleum Corporation Ltd"),
    ("IOC", "Indian Oil Corporation Ltd"),
    ("TATACONSUM", "Tata Consumer Products Ltd"),
    ("DIVISLAB", "Divi's Laboratories Ltd"),
    ("SHRIRAMFIN", "Shriram Finance Ltd"),
    ("TRENT", "Trent Ltd"),
    ("BEL", "Bharat Electronics Ltd"),
    ("HAL", "Hindustan Aeronautics Ltd"),
    ("DMART", "Avenue Supermarts Ltd"),
    ("SIEMENS", "Siemens Ltd"),
    ("ABB", "ABB India Ltd"),
    ("DLF", "DLF Ltd"),
    ("PIDILITIND", "Pidilite Industries Ltd"),
    ("GODREJCP", "Godrej Consumer Products Ltd"),
    ("DABUR", "Dabur India Ltd"),
    ("MARICO", "Marico Ltd"),
    ("COLPAL", "Colgate-Palmolive (India) Ltd"),
    ("HAVELLS", "Havells India Ltd"),
    ("ICICIGI", "ICICI Lombard General Insurance Co Ltd"),
    ("ICICIPRULI", "ICICI Prudential Life Insurance Co Ltd"),
    ("SBILIFE", "SBI Life Insurance Company Ltd"),
    ("HDFCLIFE", "HDFC Life Insurance Company Ltd"),
    ("LICI", "Life Insurance Corporation of India"),
    ("CHOLAFIN", "Cholamandalam Investment & Finance Co Ltd"),
    ("BANKBARODA", "Bank of Baroda"),
    ("PNB", "Punjab National Bank"),
    ("CANBK", "Canara Bank"),
    ("INDIGO", "InterGlobe Aviation Ltd"),
    ("GAIL", "GAIL (India) Ltd"),
    ("VEDL", "Vedanta Ltd"),
    ("AMBUJACEM", "Ambuja Cements Ltd"),
    ("SHREECEM", "Shree Cement Ltd"),
    ("TORNTPHARM", "Torrent Pharmaceuticals Ltd"),
    ("LUPIN", "Lupin Ltd"),
    ("ZYDUSLIFE", "Zydus Lifesciences Ltd"),
    ("BOSCHLTD", "Bosch Ltd"),
    ("MOTHERSON", "Samvardhana Motherson International Ltd"),
    ("TVSMOTOR", "TVS Motor Company Ltd"),
    ("TIINDIA", "Tube Investments of India Ltd"),
    ("JINDALSTEL", "Jindal Steel & Power Ltd"),
    ("ADANIGREEN", "Adani Green Energy Ltd"),
    ("ADANIPOWER", "Adani Power Ltd"),
    ("ATGL", "Adani Total Gas Ltd"),
    ("TATAPOWER", "Tata Power Company Ltd"),
    ("RECLTD", "REC Ltd"),
    ("PFC", "Power Finance Corporation Ltd"),
    ("IRCTC", "Indian Railway Catering & Tourism Corp Ltd"),
    ("IRFC", "Indian Railway Finance Corporation Ltd"),
    ("VBL", "Varun Beverages Ltd"),
    ("UNITDSPR", "United Spirits Ltd"),
    ("NAUKRI", "Info Edge (India) Ltd"),
    ("ZOMATO", "Eternal Ltd"),
    ("JIOFIN", "Jio Financial Services Ltd"),
    ("LODHA", "Macrotech Developers Ltd"),
    ("CGPOWER", "CG Power & Industrial Solutions Ltd"),
    ("POLYCAB", "Polycab India Ltd"),
    ("LTIM", "LTIMindtree Ltd"),
]


def detect_sma_crossover_for_symbol(
    symbol: str,
    company: str,
    bars: list[dict[str, Any]],
    short_sma: int = 6,
    long_sma: int = 30,
    lookback_days: int = 10,
) -> dict[str, Any] | None:
    """Return latest SMA crossover signal within lookback_days, or None."""
    if len(bars) < long_sma + 2:
        return None

    closes = [float(b["c"]) for b in bars]
    dates = [str(b["t"])[:10] for b in bars]
    series = pd.Series(closes, dtype="float64")
    sma_s = series.rolling(short_sma).mean()
    sma_l = series.rolling(long_sma).mean()

    start_idx = max(long_sma, len(bars) - lookback_days)
    latest_signal: dict[str, Any] | None = None

    latest_close = closes[-1]
    prev_close = closes[-2] if len(closes) >= 2 else latest_close
    day_change_pct = ((latest_close - prev_close) / prev_close * 100.0) if prev_close else 0.0
    latest_sma_s = float(sma_s.iloc[-1]) if pd.notna(sma_s.iloc[-1]) else None
    latest_sma_l = float(sma_l.iloc[-1]) if pd.notna(sma_l.iloc[-1]) else None

    for idx in range(start_idx, len(bars)):
        prev_s, cur_s = sma_s.iloc[idx - 1], sma_s.iloc[idx]
        prev_l, cur_l = sma_l.iloc[idx - 1], sma_l.iloc[idx]
        if pd.isna(prev_s) or pd.isna(cur_s) or pd.isna(prev_l) or pd.isna(cur_l):
            continue

        crossover_type: str | None = None
        if prev_s <= prev_l and cur_s > cur_l:
            crossover_type = "BULLISH"
        elif prev_s >= prev_l and cur_s < cur_l:
            crossover_type = "BEARISH"

        if crossover_type is None or latest_sma_s is None or latest_sma_l is None:
            continue

        cross_close = closes[idx]
        since_cross_pct = ((latest_close - cross_close) / cross_close * 100.0) if cross_close else 0.0
        spread_pct = ((latest_sma_s - latest_sma_l) / latest_sma_l * 100.0) if latest_sma_l else 0.0
        bars_ago = (len(bars) - 1) - idx

        latest_signal = {
            "ticker": symbol,
            "company": company,
            "crossover_type": crossover_type,
            "crossover_date": dates[idx],
            "close": round(latest_close, 2),
            "crossover_price": round(cross_close, 2),
            "sma_short": round(latest_sma_s, 2),
            "sma_long": round(latest_sma_l, 2),
            "spread_pct": round(spread_pct, 2),
            "day_change_pct": round(day_change_pct, 2),
            "since_crossover_pct": round(since_cross_pct, 2),
            "bars_ago": int(bars_ago),
        }

    return latest_signal


def _download_nifty100_daily_bars(symbols: list[str], period: str) -> tuple[dict[str, list[dict[str, Any]]], int]:
    """Batch download NSE daily candles via yfinance and normalize into per-symbol bar lists."""
    yf_tickers = [f"{s}.NS" for s in symbols]
    raw = yf.download(
        tickers=yf_tickers,
        period=period,
        interval="1d",
        group_by="ticker",
        auto_adjust=False,
        progress=False,
        threads=True,
    )
    out: dict[str, list[dict[str, Any]]] = {}
    failed = 0

    if raw is None or raw.empty:
        return out, len(symbols)

    single_mode = not isinstance(raw.columns, pd.MultiIndex)
    for sym, yf_sym in zip(symbols, yf_tickers):
        try:
            df = raw if single_mode else raw[yf_sym]
            if df is None or df.empty or "Close" not in df:
                failed += 1
                continue
            closes = df["Close"].dropna()
            bars = [
                {"t": stamp.strftime("%Y-%m-%d"), "c": float(val)}
                for stamp, val in closes.items()
                if pd.notna(val) and float(val) > 0
            ]
            if bars:
                out[sym] = bars
            else:
                failed += 1
        except Exception:
            failed += 1
    return out, failed


def scan_nifty100_sma_crossovers(
    short_sma: int = 6,
    long_sma: int = 30,
    lookback_days: int = 10,
    max_stocks: int = 100,
    candles_by_symbol: dict[str, list[dict[str, Any]]] | None = None,
) -> dict[str, Any]:
    """Scan Nifty 100 constituents for recent SMA crossovers."""
    if short_sma < 1 or long_sma < 2 or short_sma >= long_sma:
        raise ValueError("Short SMA must be at least 1 and strictly less than Long SMA")
    if lookback_days < 1 or lookback_days > 90:
        raise ValueError("Lookback days must be between 1 and 90")
    if max_stocks < 1 or max_stocks > 100:
        raise ValueError("Max stocks must be between 1 and 100")

    universe = NIFTY_100_UNIVERSE[:max_stocks]
    symbols = [s for s, _ in universe]
    company_map = dict(universe)

    if candles_by_symbol is not None:
        bar_map = candles_by_symbol
        failed_count = sum(1 for s in symbols if not bar_map.get(s))
    else:
        period = "1y" if (long_sma + lookback_days) > 120 else "6mo"
        bar_map, failed_count = _download_nifty100_daily_bars(symbols, period=period)

    signals: list[dict[str, Any]] = []
    stocks_scanned = 0
    for sym in symbols:
        bars = bar_map.get(sym)
        if not bars:
            continue
        stocks_scanned += 1
        sig = detect_sma_crossover_for_symbol(
            symbol=sym,
            company=company_map.get(sym, sym),
            bars=bars,
            short_sma=short_sma,
            long_sma=long_sma,
            lookback_days=lookback_days,
        )
        if sig is not None:
            signals.append(sig)

    signals.sort(key=lambda s: (s["crossover_date"], abs(s["spread_pct"])), reverse=True)
    for idx, sig in enumerate(signals, start=1):
        sig["rank"] = idx

    bullish_count = sum(1 for s in signals if s["crossover_type"] == "BULLISH")
    bearish_count = sum(1 for s in signals if s["crossover_type"] == "BEARISH")

    return {
        "short_sma": short_sma,
        "long_sma": long_sma,
        "lookback_days": lookback_days,
        "max_stocks": max_stocks,
        "stocks_scanned": stocks_scanned,
        "failed_symbols": failed_count,
        "bullish_count": bullish_count,
        "bearish_count": bearish_count,
        "total_signals": len(signals),
        "signals": signals,
        "scanned_at": datetime.now(timezone.utc).isoformat(),
        "provider": "Yahoo Finance via yfinance (NSE daily close, delayed public feed)",
        "disclaimer": "Technical SMA crossover screen for research and educational analysis only; not investment advice.",
    }
