"""Deterministic technical indicator calculations without look-ahead bias."""
from __future__ import annotations

import math
import re
from typing import Any

import numpy as np
import pandas as pd


SUPPORTED_INDICATORS = {
    "close",
    "open",
    "high",
    "low",
    "volume",
    "prev_close",
    "ema_9",
    "ema_20",
    "ema_50",
    "ema_200",
    "sma_20",
    "sma_50",
    "volume_sma_20",
    "rsi_14",
    "macd",
    "macd_signal",
    "macd_hist",
    "vwap",
    "bb_upper",
    "bb_basis",
    "bb_lower",
    "atr_14",
    "supertrend",
    "supertrend_dir",
    "adx_14",
    "orb_high",
    "orb_low",
}

_PARAM_PATTERN = re.compile(r"^(sma|ema|rsi)_(\d{1,3})$")


def _to_float_list(series: pd.Series, digits: int = 4) -> list[float | None]:
    out: list[float | None] = []
    for val in series.tolist():
        try:
            f = float(val)
            out.append(round(f, digits) if math.isfinite(f) else None)
        except (TypeError, ValueError):
            out.append(None)
    return out


def _wilder_rsi(close: pd.Series, period: int = 14) -> pd.Series:
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = -delta.clip(upper=0.0)
    avg_gain = gain.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    rsi = 100.0 - (100.0 / (1.0 + rs))
    return rsi.where(avg_loss != 0.0, 100.0)


def _wilder_atr(high: pd.Series, low: pd.Series, close: pd.Series, period: int = 14) -> pd.Series:
    prev_close = close.shift(1)
    tr = pd.concat(
        [
            high - low,
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    return tr.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()


def _supertrend(
    high: pd.Series,
    low: pd.Series,
    close: pd.Series,
    period: int = 10,
    multiplier: float = 3.0,
) -> tuple[pd.Series, pd.Series]:
    atr = _wilder_atr(high, low, close, period=period)
    hl2 = (high + low) / 2.0
    upper_basic = hl2 + multiplier * atr
    lower_basic = hl2 - multiplier * atr

    n = len(close)
    final_upper = upper_basic.to_numpy(dtype=float).copy()
    final_lower = lower_basic.to_numpy(dtype=float).copy()
    c_arr = close.to_numpy(dtype=float)
    st = np.full(n, np.nan, dtype=float)
    direction = np.full(n, np.nan, dtype=float)

    first_valid = int(np.argmax(np.isfinite(atr.to_numpy(dtype=float))))
    if not np.isfinite(atr.iloc[first_valid]):
        return pd.Series(st, index=close.index), pd.Series(direction, index=close.index)

    direction[first_valid] = 1.0
    st[first_valid] = final_lower[first_valid]

    for i in range(first_valid + 1, n):
        if np.isnan(final_upper[i]) or np.isnan(final_lower[i]):
            continue
        prev_u = final_upper[i - 1]
        prev_l = final_lower[i - 1]
        if np.isfinite(prev_u) and not (final_upper[i] < prev_u or c_arr[i - 1] > prev_u):
            final_upper[i] = prev_u
        if np.isfinite(prev_l) and not (final_lower[i] > prev_l or c_arr[i - 1] < prev_l):
            final_lower[i] = prev_l

        prev_st = st[i - 1]
        if np.isnan(prev_st):
            direction[i] = 1.0 if c_arr[i] >= final_lower[i] else -1.0
            st[i] = final_lower[i] if direction[i] == 1.0 else final_upper[i]
        elif prev_st == prev_u:
            if c_arr[i] <= final_upper[i]:
                direction[i] = -1.0
                st[i] = final_upper[i]
            else:
                direction[i] = 1.0
                st[i] = final_lower[i]
        else:
            if c_arr[i] >= final_lower[i]:
                direction[i] = 1.0
                st[i] = final_lower[i]
            else:
                direction[i] = -1.0
                st[i] = final_upper[i]

    return pd.Series(st, index=close.index), pd.Series(direction, index=close.index)


def _adx(high: pd.Series, low: pd.Series, close: pd.Series, period: int = 14) -> pd.Series:
    up_move = high.diff()
    down_move = -low.diff()
    plus_dm = up_move.where((up_move > down_move) & (up_move > 0), 0.0)
    minus_dm = down_move.where((down_move > up_move) & (down_move > 0), 0.0)
    atr = _wilder_atr(high, low, close, period=period).replace(0.0, np.nan)
    plus_di = 100.0 * (plus_dm.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean() / atr)
    minus_di = 100.0 * (minus_dm.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean() / atr)
    dx = 100.0 * ((plus_di - minus_di).abs() / (plus_di + minus_di).replace(0.0, np.nan))
    return dx.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()


def _intraday_vwap_and_orb(candles: list[dict[str, Any]], orb_bars: int = 3) -> tuple[list[float | None], list[float | None], list[float | None]]:
    vwap_out: list[float | None] = []
    orb_high_out: list[float | None] = []
    orb_low_out: list[float | None] = []

    current_day = ""
    cum_pv = 0.0
    cum_v = 0.0
    day_bar_idx = 0
    orb_h: float | None = None
    orb_l: float | None = None

    for bar in candles:
        day_key = str(bar.get("t") or "")[:10]
        if day_key != current_day:
            current_day = day_key
            cum_pv = 0.0
            cum_v = 0.0
            day_bar_idx = 0
            orb_h = None
            orb_l = None

        h = float(bar["h"])
        l = float(bar["l"])
        c = float(bar["c"])
        v = float(bar.get("v") or 0.0)
        if v > 0:
            cum_pv += ((h + l + c) / 3.0) * v
            cum_v += v
            vwap_out.append(round(cum_pv / cum_v, 4))
        elif cum_v > 0:
            vwap_out.append(round(cum_pv / cum_v, 4))
        else:
            vwap_out.append(round((h + l + c) / 3.0, 4))

        if day_bar_idx < orb_bars:
            orb_h = h if orb_h is None else max(orb_h, h)
            orb_l = l if orb_l is None else min(orb_l, l)
        day_bar_idx += 1
        orb_high_out.append(round(orb_h, 4) if orb_h is not None else None)
        orb_low_out.append(round(orb_l, 4) if orb_l is not None else None)

    return vwap_out, orb_high_out, orb_low_out


def extract_required_indicators(strategy: dict[str, Any]) -> list[str]:
    """Collect all indicator identifiers referenced in strategy config or condition rules."""
    keys: list[str] = []
    seen: set[str] = set()

    def _add(key: str | None):
        if not key:
            return
        clean = str(key).strip().lower()
        if clean and clean not in seen:
            seen.add(clean)
            keys.append(clean)

    strat_cfg = strategy.get("strategyConfig") or strategy.get("strategy_config") or {}
    for item in strat_cfg.get("indicators") or strategy.get("indicators") or []:
        if isinstance(item, str):
            _add(item)
        elif isinstance(item, dict):
            if item.get("key"):
                _add(str(item["key"]))
            else:
                itype = str(item.get("type") or "").lower()
                period = item.get("period")
                if itype in ("sma", "ema", "rsi") and period:
                    _add(f"{itype}_{int(period)}")
                elif itype:
                    _add(itype)

    def _walk_group(group: Any):
        if not isinstance(group, dict):
            return
        for cond in group.get("conditions") or []:
            if not isinstance(cond, dict):
                continue
            if "conditions" in cond:
                _walk_group(cond)
                continue
            for side in ("left", "right"):
                op = cond.get(side)
                if isinstance(op, dict) and op.get("kind") == "indicator":
                    _add(op.get("indicator"))
                elif isinstance(op, str):
                    _add(op)

    _walk_group(strategy.get("entryConditions") or strategy.get("entry_conditions"))
    _walk_group(strategy.get("exitConditions") or strategy.get("exit_conditions"))
    return keys


def compute_indicators(
    candles: list[dict[str, Any]],
    timeframe: str = "5m",
    extra_indicators: list[str] | None = None,
) -> dict[str, list[float | None]]:
    """Compute all built-in + custom-period deterministic technical indicators."""
    if not candles:
        out = {name: [] for name in SUPPORTED_INDICATORS}
        for key in extra_indicators or []:
            out.setdefault(key, [])
        return out

    df = pd.DataFrame(
        {
            "open": [float(c["o"]) for c in candles],
            "high": [float(c["h"]) for c in candles],
            "low": [float(c["l"]) for c in candles],
            "close": [float(c["c"]) for c in candles],
            "volume": [float(c.get("v") or 0.0) for c in candles],
        }
    )

    close = df["close"]
    high = df["high"]
    low = df["low"]
    vol = df["volume"]

    ema_9 = close.ewm(span=9, min_periods=9, adjust=False).mean()
    ema_20 = close.ewm(span=20, min_periods=20, adjust=False).mean()
    ema_50 = close.ewm(span=50, min_periods=50, adjust=False).mean()
    ema_200 = close.ewm(span=200, min_periods=200, adjust=False).mean()

    sma_20 = close.rolling(20, min_periods=20).mean()
    sma_50 = close.rolling(50, min_periods=50).mean()
    vol_sma_20 = vol.rolling(20, min_periods=5).mean()

    bb_std = close.rolling(20, min_periods=20).std(ddof=0)
    bb_upper = sma_20 + 2.0 * bb_std
    bb_lower = sma_20 - 2.0 * bb_std

    ema_12 = close.ewm(span=12, min_periods=12, adjust=False).mean()
    ema_26 = close.ewm(span=26, min_periods=26, adjust=False).mean()
    macd = ema_12 - ema_26
    macd_signal = macd.ewm(span=9, min_periods=9, adjust=False).mean()
    macd_hist = macd - macd_signal

    rsi_14 = _wilder_rsi(close, 14)
    atr_14 = _wilder_atr(high, low, close, 14)
    st_val, st_dir = _supertrend(high, low, close, period=10, multiplier=3.0)
    adx_14 = _adx(high, low, close, 14)

    orb_bars = 15 if timeframe == "1m" else 3 if timeframe == "5m" else 1
    vwap, orb_high, orb_low = _intraday_vwap_and_orb(candles, orb_bars=orb_bars)

    result: dict[str, list[float | None]] = {
        "close": _to_float_list(close),
        "open": _to_float_list(df["open"]),
        "high": _to_float_list(high),
        "low": _to_float_list(low),
        "volume": _to_float_list(vol, 0),
        "prev_close": _to_float_list(close.shift(1)),
        "ema_9": _to_float_list(ema_9),
        "ema_20": _to_float_list(ema_20),
        "ema_50": _to_float_list(ema_50),
        "ema_200": _to_float_list(ema_200),
        "sma_20": _to_float_list(sma_20),
        "sma_50": _to_float_list(sma_50),
        "volume_sma_20": _to_float_list(vol_sma_20, 0),
        "rsi_14": _to_float_list(rsi_14, 2),
        "macd": _to_float_list(macd),
        "macd_signal": _to_float_list(macd_signal),
        "macd_hist": _to_float_list(macd_hist),
        "vwap": vwap,
        "bb_upper": _to_float_list(bb_upper),
        "bb_basis": _to_float_list(sma_20),
        "bb_lower": _to_float_list(bb_lower),
        "atr_14": _to_float_list(atr_14),
        "supertrend": _to_float_list(st_val),
        "supertrend_dir": _to_float_list(st_dir, 0),
        "adx_14": _to_float_list(adx_14, 2),
        "orb_high": orb_high,
        "orb_low": orb_low,
    }

    for key in extra_indicators or []:
        if key in result:
            continue
        m = _PARAM_PATTERN.match(str(key).strip().lower())
        if not m:
            continue
        kind, period_str = m.group(1), m.group(2)
        period = max(2, min(400, int(period_str)))
        if kind == "sma":
            result[key] = _to_float_list(close.rolling(period, min_periods=period).mean())
        elif kind == "ema":
            result[key] = _to_float_list(close.ewm(span=period, min_periods=period, adjust=False).mean())
        elif kind == "rsi":
            result[key] = _to_float_list(_wilder_rsi(close, period), 2)

    return result
