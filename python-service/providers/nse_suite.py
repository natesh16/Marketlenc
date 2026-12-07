"""Unified NSE India data adapter combining nselib, nsepython, nsefin, and jugaad-data.

All four libraries are imported lazily inside helper functions so service startup
never blocks on NSE session/cookie initialization, and failures degrade cleanly.
"""
from __future__ import annotations

import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from typing import Any

import pandas as pd

_CACHE_LOCK = threading.Lock()
_CACHE: dict[str, tuple[float, Any]] = {}


def _cache_get(key: str, ttl_seconds: float) -> Any | None:
    now = time.time()
    with _CACHE_LOCK:
        hit = _CACHE.get(key)
        if hit and (now - hit[0]) < ttl_seconds:
            return hit[1]
    return None


def _cache_put(key: str, value: Any) -> Any:
    with _CACHE_LOCK:
        if len(_CACHE) >= 256:
            _CACHE.pop(next(iter(_CACHE)), None)
        _CACHE[key] = (time.time(), value)
    return value


def _base_nse_symbol(symbol: str) -> str:
    s = str(symbol or "").strip().upper()
    if s.startswith("NSE:"):
        s = s[4:].strip()
    if s.endswith(".NS"):
        s = s[:-3].strip()
    return s


def _num(val: Any) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, str):
        cleaned = val.replace(",", "").replace("%", "").strip()
        if not cleaned or cleaned in {"-", "NA", "N/A"}:
            return None
        val = cleaned
    try:
        out = float(val)
        return out if math.isfinite(out) else None
    except (TypeError, ValueError):
        return None


def _pick(row: dict[str, Any], *keys: str) -> Any:
    lower_map = {str(k).strip().lower(): v for k, v in row.items()}
    for k in keys:
        if k in row and row[k] not in (None, ""):
            return row[k]
        lk = k.strip().lower()
        if lk in lower_map and lower_map[lk] not in (None, ""):
            return lower_map[lk]
    return None


def _df_records(df: Any, limit: int = 20) -> list[dict[str, Any]]:
    if df is None or not isinstance(df, pd.DataFrame) or df.empty:
        return []
    return df.head(limit).where(pd.notna(df.head(limit)), None).to_dict(orient="records")


def fetch_nse_equity_directory() -> list[dict[str, str]]:
    """Fetch complete NSE listed equities using nselib -> nsefin -> nsepython."""
    cached = _cache_get("nse:equity_directory", ttl_seconds=86_400)
    if cached is not None:
        return cached

    rows: list[dict[str, str]] = []
    seen: set[str] = set()

    # 1. Primary: nselib.capital_market.equity_list()
    try:
        from nselib import capital_market

        df = capital_market.equity_list()
        for rec in _df_records(df, limit=5000):
            sym = str(_pick(rec, "SYMBOL", "symbol") or "").strip().upper()
            name = str(_pick(rec, "NAME OF COMPANY", "COMPANY NAME", "companyName", "name") or "").strip()
            series = str(_pick(rec, "SERIES", "series") or "EQ").strip().upper()
            if sym and name and sym not in seen:
                seen.add(sym)
                rows.append({"symbol": sym, "name": name, "exchange": "NSE", "sector": f"NSE {series}"})
    except Exception:
        pass

    # 2. Fallback: nsefin.NSEClient().get_equity_list()
    if not rows:
        try:
            import nsefin

            client = nsefin.NSEClient()
            df = client.get_equity_list()
            for rec in _df_records(df, limit=5000):
                sym = str(_pick(rec, "SYMBOL", "symbol") or "").strip().upper()
                name = str(_pick(rec, "NAME OF COMPANY", "COMPANY NAME", "name") or "").strip()
                if sym and name and sym not in seen:
                    seen.add(sym)
                    rows.append({"symbol": sym, "name": name, "exchange": "NSE", "sector": "NSE Equity"})
        except Exception:
            pass

    # 3. Fallback: nsepython.nse_eq_symbols()
    if not rows:
        try:
            import nsepython

            symbols = nsepython.nse_eq_symbols()
            for sym in symbols or []:
                clean = str(sym or "").strip().upper()
                if clean and clean not in seen:
                    seen.add(clean)
                    rows.append({"symbol": clean, "name": clean, "exchange": "NSE", "sector": "NSE Equity"})
        except Exception:
            pass

    if rows:
        return _cache_put("nse:equity_directory", rows)
    return []


def fetch_nse_live_quote(symbol: str) -> dict[str, Any] | None:
    """Fetch live NSE equity quote using jugaad-data NSELive -> nsepython nse_eq."""
    base = _base_nse_symbol(symbol)
    if not base or base.startswith("^") or base.endswith(".BO"):
        return None

    cached = _cache_get(f"nse:quote:{base}", ttl_seconds=12)
    if cached is not None:
        return {**cached, "cache": "hit"}

    # 1. Try jugaad_data.nse.NSELive().stock_quote
    try:
        from jugaad_data.nse import NSELive

        payload = NSELive().stock_quote(base)
        if isinstance(payload, dict) and payload.get("priceInfo"):
            pinfo = payload["priceInfo"]
            intra = pinfo.get("intraDayHighLow") or {}
            wh = pinfo.get("weekHighLow") or {}
            pre_open = payload.get("preOpenMarket") or {}
            meta = payload.get("metadata") or {}
            info = payload.get("info") or {}
            ind = payload.get("industryInfo") or {}
            sec_info = payload.get("securityInfo") or {}
            ltp = _num(pinfo.get("lastPrice"))
            prev_close = _num(pinfo.get("previousClose"))
            chg = _num(pinfo.get("change"))
            chg_pct = _num(pinfo.get("pChange"))
            if chg is None and ltp is not None and prev_close is not None:
                chg = round(ltp - prev_close, 2)
            if chg_pct is None and chg is not None and prev_close:
                chg_pct = round((chg / prev_close) * 100.0, 2)
            if ltp is not None:
                quote = {
                    "symbol": f"{base}.NS",
                    "company_name": info.get("companyName") or meta.get("companyName") or base,
                    "sector": ind.get("macro") or ind.get("sector") or meta.get("industry"),
                    "price": round(ltp, 2),
                    "previous_close": round(prev_close, 2) if prev_close is not None else None,
                    "change": round(chg, 2) if chg is not None else None,
                    "change_pct": round(chg_pct, 2) if chg_pct is not None else None,
                    "day_open": _num(pinfo.get("open")),
                    "day_high": _num(intra.get("max")),
                    "day_low": _num(intra.get("min")),
                    "year_high": _num(wh.get("max")),
                    "year_low": _num(wh.get("min")),
                    "vwap": _num(pinfo.get("vwap")),
                    "volume": int(_num(pre_open.get("totalTradedVolume")) or 0) or None,
                    "pe_ratio": _num(meta.get("pdSymbolPe")),
                    "sector_pe": _num(meta.get("pdSectorPe")),
                    "face_value": _num(sec_info.get("faceValue")),
                    "currency": "INR",
                    "provider": "NSE India Direct (jugaad-data)",
                    "provider_detail": "jugaad_data.nse.NSELive.stock_quote",
                    "delay_seconds": 0,
                    "as_of": datetime.now(timezone.utc).isoformat(),
                    "is_stale": False,
                    "cache": "miss",
                }
                return _cache_put(f"nse:quote:{base}", quote)
    except Exception:
        pass

    # 2. Fallback: nsepython.nse_eq
    try:
        import nsepython

        payload = nsepython.nse_eq(base)
        if isinstance(payload, dict) and payload.get("priceInfo"):
            pinfo = payload["priceInfo"]
            intra = pinfo.get("intraDayHighLow") or {}
            wh = pinfo.get("weekHighLow") or {}
            ltp = _num(pinfo.get("lastPrice"))
            prev_close = _num(pinfo.get("previousClose"))
            chg = _num(pinfo.get("change"))
            chg_pct = _num(pinfo.get("pChange"))
            if ltp is not None:
                quote = {
                    "symbol": f"{base}.NS",
                    "price": round(ltp, 2),
                    "previous_close": round(prev_close, 2) if prev_close is not None else None,
                    "change": round(chg, 2) if chg is not None else None,
                    "change_pct": round(chg_pct, 2) if chg_pct is not None else None,
                    "day_open": _num(pinfo.get("open")),
                    "day_high": _num(intra.get("max")),
                    "day_low": _num(intra.get("min")),
                    "year_high": _num(wh.get("max")),
                    "year_low": _num(wh.get("min")),
                    "vwap": _num(pinfo.get("vwap")),
                    "volume": None,
                    "currency": "INR",
                    "provider": "NSE India Direct (nsepython)",
                    "provider_detail": "nsepython.nse_eq",
                    "delay_seconds": 0,
                    "as_of": datetime.now(timezone.utc).isoformat(),
                    "is_stale": False,
                    "cache": "miss",
                }
                return _cache_put(f"nse:quote:{base}", quote)
    except Exception:
        pass

    return None


def _normalize_nse_daily_df(df: Any) -> list[dict[str, Any]]:
    if df is None or not isinstance(df, pd.DataFrame) or df.empty:
        return []
    candles: list[dict[str, Any]] = []
    for rec in df.to_dict(orient="records"):
        raw_dt = _pick(rec, "DATE", "Date", "CH_TIMESTAMP", "TIMESTAMP", "mTIMESTAMP")
        o = _num(_pick(rec, "OPEN", "Open Price", "OpenPrice", "CH_OPENING_PRICE"))
        h = _num(_pick(rec, "HIGH", "High Price", "HighPrice", "CH_TRADE_HIGH_PRICE"))
        l = _num(_pick(rec, "LOW", "Low Price", "LowPrice", "CH_TRADE_LOW_PRICE"))
        c = _num(_pick(rec, "CLOSE", "Close Price", "ClosePrice", "CH_CLOSING_PRICE", "LTP"))
        v = _num(_pick(rec, "VOLUME", "Total Traded Quantity", "TotalTradedQuantity", "CH_TOT_TRADED_QTY"))
        deliv_pct = _num(_pick(rec, "% Dly Qt to Traded Qty", "DeliverablePct", "DELIVERY_PCT"))
        if raw_dt is None or o is None or h is None or l is None or c is None or min(o, h, l, c) <= 0:
            continue
        ts_str = raw_dt.isoformat()[:10] if hasattr(raw_dt, "isoformat") else str(raw_dt)[:10]
        row: dict[str, Any] = {
            "t": f"{ts_str}T15:30:00+05:30",
            "o": round(o, 2),
            "h": round(h, 2),
            "l": round(l, 2),
            "c": round(c, 2),
            "v": int(v) if v is not None else None,
        }
        if deliv_pct is not None:
            row["delivery_pct"] = round(deliv_pct, 2)
        candles.append(row)
    candles.sort(key=lambda bar: bar["t"])
    # Deduplicate by date keeping latest
    by_day: dict[str, dict[str, Any]] = {}
    for bar in candles:
        by_day[bar["t"][:10]] = bar
    return [by_day[k] for k in sorted(by_day)]


def fetch_nse_daily_candles(
    symbol: str,
    from_date: date | None = None,
    to_date: date | None = None,
) -> tuple[list[dict[str, Any]], str] | None:
    """Fetch official NSE daily OHLCV candles via jugaad-data -> nsefin -> nselib."""
    base = _base_nse_symbol(symbol)
    if not base or base.startswith("^") or base.endswith(".BO"):
        return None

    end_d = to_date or date.today()
    start_d = from_date or (end_d - timedelta(days=180))
    cache_key = f"nse:daily:{base}:{start_d.isoformat()}:{end_d.isoformat()}"
    cached = _cache_get(cache_key, ttl_seconds=900)
    if cached is not None:
        return cached

    # 1. jugaad-data stock_df
    try:
        from jugaad_data.nse import stock_df

        df = stock_df(symbol=base, from_date=start_d, to_date=end_d, series="EQ")
        bars = _normalize_nse_daily_df(df)
        if bars:
            return _cache_put(cache_key, (bars, "NSE Archives via jugaad-data (official daily OHLCV)"))
    except Exception:
        pass

    # 2. nsefin get_equity_historical_data (DD-MM-YYYY format)
    try:
        import nsefin

        df = nsefin.NSEClient().get_equity_historical_data(
            base,
            start_d.strftime("%d-%m-%Y"),
            end_d.strftime("%d-%m-%Y"),
        )
        bars = _normalize_nse_daily_df(df)
        if bars:
            return _cache_put(cache_key, (bars, "NSE India via nsefin (official daily OHLCV)"))
    except Exception:
        pass

    # 3. nselib price_volume_and_deliverable_position_data (includes delivery %)
    try:
        from nselib import capital_market

        df = capital_market.price_volume_and_deliverable_position_data(
            symbol=base,
            from_date=start_d.strftime("%d-%m-%Y"),
            to_date=end_d.strftime("%d-%m-%Y"),
        )
        bars = _normalize_nse_daily_df(df)
        if bars:
            return _cache_put(cache_key, (bars, "NSE India via nselib (daily OHLCV + delivery %)"))
    except Exception:
        pass

    return None


def get_nse_market_intelligence(force: bool = False) -> dict[str, Any]:
    """Aggregate FII/DII flows, Top Gainers/Losers, Most Active, Sector Indices & Bulk Deals."""
    if not force:
        cached = _cache_get("nse:intelligence", ttl_seconds=180)
        if cached is not None:
            return {**cached, "cache": "hit"}

    sources: list[str] = []

    def _fii_dii() -> list[dict[str, Any]]:
        try:
            import nsefin

            recs = _df_records(nsefin.NSEClient().get_fii_dii_activity(), limit=10)
            if recs:
                sources.append("nsefin")
                return recs
        except Exception:
            pass
        try:
            import nsepython

            recs = _df_records(nsepython.nse_fiidii(), limit=10)
            if recs:
                sources.append("nsepython")
                return recs
        except Exception:
            pass
        return []

    def _gainers_losers() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        gainers: list[dict[str, Any]] = []
        losers: list[dict[str, Any]] = []
        try:
            from nselib import capital_market

            g_df = capital_market.top_gainers_or_losers("gainers")
            l_df = capital_market.top_gainers_or_losers("losers")
            for r in _df_records(g_df, limit=10):
                sym = _pick(r, "symbol", "SYMBOL")
                ltp = _num(_pick(r, "ltp", "lastPrice", "LTP"))
                pct = _num(_pick(r, "perChange", "pChange", "change_pct"))
                if sym and ltp is not None:
                    gainers.append({"symbol": str(sym), "ltp": round(ltp, 2), "change_pct": round(pct or 0.0, 2)})
            for r in _df_records(l_df, limit=10):
                sym = _pick(r, "symbol", "SYMBOL")
                ltp = _num(_pick(r, "ltp", "lastPrice", "LTP"))
                pct = _num(_pick(r, "perChange", "pChange", "change_pct"))
                if sym and ltp is not None:
                    losers.append({"symbol": str(sym), "ltp": round(ltp, 2), "change_pct": round(pct or 0.0, 2)})
            if gainers or losers:
                sources.append("nselib")
                return gainers, losers
        except Exception:
            pass

        try:
            import nsepython

            for r in _df_records(nsepython.nse_get_top_gainers(), limit=10):
                sym = _pick(r, "symbol", "SYMBOL")
                ltp = _num(_pick(r, "ltp", "lastPrice"))
                pct = _num(_pick(r, "perChange", "pChange"))
                if sym and ltp is not None:
                    gainers.append({"symbol": str(sym), "ltp": round(ltp, 2), "change_pct": round(pct or 0.0, 2)})
            for r in _df_records(nsepython.nse_get_top_losers(), limit=10):
                sym = _pick(r, "symbol", "SYMBOL")
                ltp = _num(_pick(r, "ltp", "lastPrice"))
                pct = _num(_pick(r, "perChange", "pChange"))
                if sym and ltp is not None:
                    losers.append({"symbol": str(sym), "ltp": round(ltp, 2), "change_pct": round(pct or 0.0, 2)})
            if gainers or losers:
                sources.append("nsepython")
        except Exception:
            pass
        return gainers, losers

    def _most_active() -> list[dict[str, Any]]:
        try:
            import nsefin

            df = nsefin.NSEClient().get_most_active_by_value()
            out = []
            for r in _df_records(df, limit=10):
                sym = _pick(r, "symbol", "SYMBOL")
                ltp = _num(_pick(r, "lastPrice", "ltp", "closePrice"))
                pct = _num(_pick(r, "pChange", "perChange"))
                val = _num(_pick(r, "totalTradedValue", "turnover", "value"))
                if sym:
                    out.append(
                        {
                            "symbol": str(sym),
                            "ltp": round(ltp, 2) if ltp is not None else None,
                            "change_pct": round(pct, 2) if pct is not None else None,
                            "value": val,
                        }
                    )
            if out:
                sources.append("nsefin")
                return out
        except Exception:
            pass
        try:
            from nselib import capital_market

            df = capital_market.most_active_equities()
            out = []
            for r in _df_records(df, limit=10):
                sym = _pick(r, "symbol", "SYMBOL")
                ltp = _num(_pick(r, "lastPrice", "ltp"))
                pct = _num(_pick(r, "pChange", "perChange"))
                if sym:
                    out.append({"symbol": str(sym), "ltp": ltp, "change_pct": pct})
            if out:
                sources.append("nselib")
                return out
        except Exception:
            pass
        return []

    def _sector_indices() -> tuple[list[dict[str, Any]], dict[str, Any]]:
        breadth: dict[str, Any] = {}
        sectors: list[dict[str, Any]] = []
        try:
            from jugaad_data.nse import NSELive

            raw = NSELive().all_indices()
            for item in (raw.get("data") or []) if isinstance(raw, dict) else []:
                idx_name = str(item.get("index") or "")
                last = _num(item.get("last"))
                pct = _num(item.get("percentChange"))
                if idx_name == "NIFTY 50":
                    breadth = {
                        "advances": _num(item.get("advances")),
                        "declines": _num(item.get("declines")),
                        "unchanged": _num(item.get("unchanged")),
                    }
                if idx_name in {
                    "NIFTY 50",
                    "NIFTY BANK",
                    "NIFTY IT",
                    "NIFTY PHARMA",
                    "NIFTY AUTO",
                    "NIFTY FMCG",
                    "NIFTY METAL",
                    "NIFTY ENERGY",
                    "NIFTY MIDCAP 100",
                    "INDIA VIX",
                } and last is not None:
                    sectors.append(
                        {
                            "index": idx_name,
                            "last": round(last, 2),
                            "change_pct": round(pct or 0.0, 2),
                        }
                    )
            if sectors:
                sources.append("jugaad-data")
                return sectors, breadth
        except Exception:
            pass
        try:
            from nselib import capital_market

            df = capital_market.market_watch_all_indices()
            for r in _df_records(df, limit=25):
                idx_name = str(_pick(r, "index", "INDEX") or "")
                last = _num(_pick(r, "last", "LAST"))
                pct = _num(_pick(r, "percentChange", "PERCENT_CHANGE"))
                if idx_name and last is not None:
                    sectors.append({"index": idx_name, "last": round(last, 2), "change_pct": round(pct or 0.0, 2)})
            if sectors:
                sources.append("nselib")
        except Exception:
            pass
        return sectors[:10], breadth

    with ThreadPoolExecutor(max_workers=4) as pool:
        fut_fii = pool.submit(_fii_dii)
        fut_gl = pool.submit(_gainers_losers)
        fut_act = pool.submit(_most_active)
        fut_idx = pool.submit(_sector_indices)
        fii_dii = fut_fii.result()
        gainers, losers = fut_gl.result()
        most_active = fut_act.result()
        sector_indices, breadth = fut_idx.result()

    unique_sources = sorted(set(sources))
    payload = {
        "fii_dii": fii_dii,
        "gainers": gainers,
        "losers": losers,
        "most_active": most_active,
        "sector_indices": sector_indices,
        "breadth": breadth,
        "sources": unique_sources,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "cache": "miss",
    }
    return _cache_put("nse:intelligence", payload)


def get_nse_stock_analytics(symbol: str) -> dict[str, Any]:
    """Fetch NSE delivery %, trade info & live quote metadata for a single NSE equity."""
    base = _base_nse_symbol(symbol)
    if not base or base.startswith("^") or base.endswith(".BO"):
        return {"symbol": symbol, "available": False, "reason": "Only NSE equities support NSE delivery analytics"}

    cached = _cache_get(f"nse:stock_analytics:{base}", ttl_seconds=300)
    if cached is not None:
        return cached

    delivery_history: list[dict[str, Any]] = []
    sources: list[str] = []

    try:
        from nselib import capital_market

        df = capital_market.price_volume_and_deliverable_position_data(symbol=base, period="1M")
        for rec in _df_records(df, limit=30)[-10:]:
            dt = _pick(rec, "Date", "DATE")
            close_p = _num(_pick(rec, "ClosePrice", "Close Price", "CLOSE"))
            tot_qty = _num(_pick(rec, "TotalTradedQuantity", "Total Traded Quantity", "VOLUME"))
            del_qty = _num(_pick(rec, "DeliverableQty", "Deliverable Qty"))
            del_pct = _num(_pick(rec, "%DlyQttoTradedQty", "% Dly Qt to Traded Qty"))
            if dt is not None:
                delivery_history.append(
                    {
                        "date": str(dt),
                        "close": close_p,
                        "traded_qty": int(tot_qty) if tot_qty else None,
                        "deliverable_qty": int(del_qty) if del_qty else None,
                        "delivery_pct": round(del_pct, 2) if del_pct is not None else None,
                    }
                )
        if delivery_history:
            sources.append("nselib")
    except Exception:
        pass

    live_quote = fetch_nse_live_quote(base)
    if live_quote:
        sources.append("jugaad-data")

    avg_del_pct = None
    pct_vals = [d["delivery_pct"] for d in delivery_history if d.get("delivery_pct") is not None]
    if pct_vals:
        avg_del_pct = round(sum(pct_vals) / len(pct_vals), 2)

    result = {
        "symbol": base,
        "available": bool(delivery_history or live_quote),
        "live_quote": live_quote,
        "avg_delivery_pct": avg_del_pct,
        "latest_delivery_pct": pct_vals[-1] if pct_vals else None,
        "delivery_history": delivery_history,
        "sources": sorted(set(sources)),
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }
    return _cache_put(f"nse:stock_analytics:{base}", result)
