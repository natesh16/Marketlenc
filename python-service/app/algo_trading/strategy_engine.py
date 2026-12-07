"""FastAPI internal endpoints for algorithmic strategy evaluation, backtesting, and optimization."""
from __future__ import annotations

import hmac
import os
from typing import Any

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.algo_trading.backtest_engine import optimize_strategy, run_backtest
from app.algo_trading.indicator_engine import (
    SUPPORTED_INDICATORS,
    compute_indicators,
    extract_required_indicators,
)
from app.algo_trading.market_data_adapter import fetch_historical_candles, fetch_live_context
from app.algo_trading.sma_scanner import scan_nifty100_sma_crossovers
from app.algo_trading.signal_generator import evaluate_condition_group, generate_bar_signal
from app.algo_trading.breakout_strategy import _levels, evaluate_breakout, run_breakout_backtest

router = APIRouter(prefix="/internal/algo", tags=["algo-trading"])


def _verify(token: str | None):
    expected = os.getenv("PYTHON_SERVICE_TOKEN", "")
    if expected and not hmac.compare_digest(str(token or ""), expected):
        raise HTTPException(status_code=401, detail="Invalid internal service token")


class BacktestRequest(BaseModel):
    symbol: str
    exchange: str = "NSE"
    timeframe: str = "5m"
    startDate: str | None = None
    endDate: str | None = None
    initialCapital: float = Field(default=100_000.0, ge=1000.0)
    positionSizing: str = "fixed_capital_pct"
    capitalPct: float = Field(default=25.0, ge=1.0, le=100.0)
    fixedQty: int = Field(default=10, ge=1)
    brokeragePct: float = Field(default=0.03, ge=0.0, le=5.0)
    brokerageCap: float = Field(default=20.0, ge=0.0)
    slippageBps: float = Field(default=5.0, ge=0.0, le=500.0)
    sttPct: float = Field(default=0.025, ge=0.0, le=2.0)
    stopLossPct: float | None = None
    targetPct: float | None = None
    trailingStopPct: float | None = None
    strategy: dict[str, Any]


class EvaluateRequest(BaseModel):
    symbol: str
    exchange: str = "NSE"
    timeframe: str = "5m"
    direction: str = "LONG"
    entryConditions: dict[str, Any] = Field(default_factory=dict)
    exitConditions: dict[str, Any] = Field(default_factory=dict)
    hasOpenPosition: bool = False
    strategyConfig: dict[str, Any] = Field(default_factory=dict)
    runtimeState: dict[str, Any] = Field(default_factory=dict)


class OptimizeRequest(BacktestRequest):
    slGrid: list[float] = Field(default_factory=lambda: [1.0, 1.5, 2.0])
    targetGrid: list[float] = Field(default_factory=lambda: [2.0, 3.0, 4.5])


class VisualizeRequest(BaseModel):
    symbol: str
    exchange: str = "NSE"
    timeframe: str = "5m"
    startDate: str | None = None
    endDate: str | None = None
    mode: str = "signals"  # "signals" | "backtest"
    initialCapital: float = Field(default=100_000.0, ge=1000.0)
    strategy: dict[str, Any]


class SmaScannerRequest(BaseModel):
    shortSma: int = Field(default=6, ge=1, le=99)
    longSma: int = Field(default=30, ge=2, le=200)
    lookbackDays: int = Field(default=10, ge=1, le=90)
    maxStocks: int = Field(default=100, ge=1, le=100)


_OVERLAY_COLORS = ["#00D68F", "#F5B942", "#22D3EE", "#9B8AFB", "#4C9AFF", "#16C784", "#EA3943"]

_INDICATOR_COLOR_MAP = {
    "sma_6": "#00D68F",
    "sma_9": "#00D68F",
    "sma_20": "#F5B942",
    "sma_30": "#F5B942",
    "sma_50": "#9B8AFB",
    "ema_9": "#22D3EE",
    "ema_20": "#4C9AFF",
    "ema_50": "#9B8AFB",
    "vwap": "#4C9AFF",
    "supertrend": "#16C784",
}


def _build_selected_indicator_payload(
    candles: list[dict[str, Any]],
    indicators: dict[str, list[float | None]],
    selected: list[str],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    overlays: list[dict[str, Any]] = []
    subpanes: dict[str, Any] = {}
    seen_overlay: set[str] = set()
    color_idx = 0

    def _points(key: str):
        vals = indicators.get(key) or []
        return [
            {"t": candles[i]["t"], "v": vals[i]}
            for i in range(min(len(candles), len(vals)))
            if vals[i] is not None
        ]

    for key in selected:
        k = key.lower()
        if k.startswith("rsi"):
            subpanes["rsi"] = {"key": k, "label": k.upper().replace("_", " "), "data": _points(k)}
            continue
        if k in ("macd", "macd_signal", "macd_hist"):
            subpanes["macd"] = {
                "macd": _points("macd"),
                "signal": _points("macd_signal"),
                "histogram": _points("macd_hist"),
            }
            continue
        if k in ("bb_upper", "bb_basis", "bb_lower", "bollinger"):
            for bk, bcolor, label in (
                ("bb_upper", "rgba(76, 154, 255, 0.68)", "BB Upper"),
                ("bb_basis", "rgba(148, 163, 184, 0.55)", "BB Basis"),
                ("bb_lower", "rgba(76, 154, 255, 0.68)", "BB Lower"),
            ):
                if bk not in seen_overlay:
                    seen_overlay.add(bk)
                    overlays.append({"key": bk, "label": label, "color": bcolor, "data": _points(bk)})
            continue
        if k in ("close", "open", "high", "low", "volume", "volume_sma_20", "atr_14", "adx_14", "supertrend_dir", "prev_close"):
            continue
        if k in indicators and k not in seen_overlay:
            seen_overlay.add(k)
            color = _INDICATOR_COLOR_MAP.get(k)
            if color is None:
                color = _OVERLAY_COLORS[color_idx % len(_OVERLAY_COLORS)]
                color_idx += 1
            overlays.append(
                {
                    "key": k,
                    "label": k.upper().replace("_", " "),
                    "color": color,
                    "dashed": k == "vwap",
                    "data": _points(k),
                }
            )
    return overlays, subpanes


@router.get("/indicators")
def list_indicators(x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    return {"indicators": sorted(SUPPORTED_INDICATORS)}


@router.post("/backtest")
def backtest_endpoint(body: BacktestRequest, x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    try:
        data = fetch_historical_candles(
            symbol=body.symbol,
            exchange=body.exchange,
            timeframe=body.timeframe,
            start_date=body.startDate,
            end_date=body.endDate,
        )
        result = run_breakout_backtest(data["candles"], body.strategy, body.model_dump()) if (body.strategy.get("strategyConfig") or {}).get("strategyType") == "three_level_breakout" else run_backtest(
            candles=data["candles"],
            strategy=body.strategy,
            config=body.model_dump(),
        )
        return {
            **result,
            "candles": data["candles"][-250:],
            "data_quality": {
                "symbol": data["symbol"],
                "exchange": data["exchange"],
                "timeframe": data["timeframe"],
                "candle_count": data["count"],
                "provider": data["provider"],
                "delay_seconds": data["delay_seconds"],
                "as_of": data["as_of"],
                "warnings": data["warnings"],
            },
        }
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Backtest execution failed: {str(exc)[:200]}") from exc


@router.post("/optimize")
def optimize_endpoint(body: OptimizeRequest, x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    try:
        data = fetch_historical_candles(
            symbol=body.symbol,
            exchange=body.exchange,
            timeframe=body.timeframe,
            start_date=body.startDate,
            end_date=body.endDate,
        )
        opt = optimize_strategy(
            candles=data["candles"],
            strategy=body.strategy,
            base_config=body.model_dump(),
            sl_grid=body.slGrid,
            target_grid=body.targetGrid,
        )
        return {
            **opt,
            "data_quality": {
                "symbol": data["symbol"],
                "candle_count": data["count"],
                "provider": data["provider"],
                "warnings": data["warnings"],
            },
        }
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Optimization failed: {str(exc)[:200]}") from exc


@router.post("/evaluate")
def evaluate_endpoint(body: EvaluateRequest, x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    try:
        ctx = fetch_live_context(symbol=body.symbol, exchange=body.exchange, timeframe=body.timeframe)
        candles = ctx["candles"]
        if len(candles) < 2:
            raise ValueError(f"Insufficient candles for {body.symbol} ({body.timeframe})")
        if body.strategyConfig.get("strategyType") == "three_level_breakout":
            if body.timeframe != "5m":
                raise ValueError("3-Level breakout execution requires 5-minute candles")
            eval_idx = len(candles) - 2 if ctx["market_state"] == "OPEN" and len(candles) >= 3 else len(candles) - 1
            ind = compute_indicators(candles, timeframe="5m")
            trend_ctx = fetch_live_context(symbol=body.symbol, exchange=body.exchange, timeframe="15m")
            trend_candles = trend_ctx["candles"]
            trend_ind = compute_indicators(trend_candles, timeframe="15m") if len(trend_candles) >= 50 else {}
            t_idx = len(trend_candles) - 2 if trend_ctx.get("market_state") == "OPEN" and len(trend_candles) >= 3 else len(trend_candles) - 1
            state = dict(body.runtimeState or {}); state["trend"] = "NEUTRAL"
            if trend_ind and trend_ind["ema_20"][t_idx] is not None and trend_ind["ema_50"][t_idx] is not None:
                state["trend"] = "BULLISH" if trend_ind["ema_20"][t_idx] > trend_ind["ema_50"][t_idx] else "BEARISH"
            result = evaluate_breakout(candles, ind, eval_idx, body.strategyConfig.get("breakout", {}), body.direction, state)
            return {"symbol": ctx["symbol"], "exchange": ctx["exchange"], "timeframe": "5m", "candle_timestamp": str(candles[eval_idx]["t"]), "last_price": float(candles[eval_idx]["c"]), "signal": result["signal"], "evaluated_conditions": result, "indicators": {k:v[eval_idx] for k,v in ind.items() if eval_idx < len(v)}, "market_data_reference": {"provider":ctx["provider"],"delay_seconds":ctx["delay_seconds"],"market_state":ctx["market_state"],"as_of":ctx["as_of"],"is_stale":ctx["is_stale"]}}
        extra_indicators = extract_required_indicators(
            {"entryConditions": body.entryConditions, "exitConditions": body.exitConditions}
        )
        indicators = compute_indicators(candles, timeframe=body.timeframe, extra_indicators=extra_indicators)
        # Evaluate on the latest completed candle (`-2`) when market is OPEN and `-1` may still be forming,
        # falling back to `-1` when closed or very few bars.
        eval_idx = len(candles) - 2 if (ctx["market_state"] == "OPEN" and len(candles) >= 3) else len(candles) - 1
        sig = generate_bar_signal(
            direction=body.direction,
            entry_group=body.entryConditions,
            exit_group=body.exitConditions,
            indicators=indicators,
            bar_idx=eval_idx,
            has_open_position=body.hasOpenPosition,
        )
        latest_snapshot = {k: vals[eval_idx] for k, vals in indicators.items() if eval_idx < len(vals)}
        last_price = ctx["quote"].get("price") or candles[-1]["c"]
        return {
            "symbol": ctx["symbol"],
            "exchange": ctx["exchange"],
            "timeframe": body.timeframe,
            "candle_timestamp": str(candles[eval_idx]["t"]),
            "last_price": float(last_price),
            "signal": sig["signal"],
            "evaluated_conditions": {
                "entry_matched": sig["entry_matched"],
                "exit_matched": sig["exit_matched"],
                "entry_traces": sig["entry_traces"],
                "exit_traces": sig["exit_traces"],
            },
            "indicators": latest_snapshot,
            "market_data_reference": {
                "provider": ctx["provider"],
                "delay_seconds": ctx["delay_seconds"],
                "market_state": ctx["market_state"],
                "as_of": ctx["as_of"],
                "is_stale": ctx["is_stale"],
            },
        }
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Strategy evaluation failed: {str(exc)[:200]}") from exc


@router.post("/visualize")
def visualize_endpoint(body: VisualizeRequest, x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    try:
        data = fetch_historical_candles(
            symbol=body.symbol,
            exchange=body.exchange,
            timeframe=body.timeframe,
            start_date=body.startDate,
            end_date=body.endDate,
        )
        candles = data["candles"]
        if len(candles) < 5:
            raise ValueError(f"At least 5 candles are required for {body.symbol} ({body.timeframe})")

        if (body.strategy.get("strategyConfig") or {}).get("strategyType") == "three_level_breakout":
            if body.timeframe != "5m":
                raise ValueError("3-Level breakout backtests require 5-minute candles")
            bt = run_breakout_backtest(candles, body.strategy, {"initialCapital":body.initialCapital,"timeframe":"5m"}) if body.mode == "backtest" else None
            indicator_data = compute_indicators(candles, timeframe="5m")
            overlay_series, subpane_series = _build_selected_indicator_payload(candles, indicator_data, ["ema_20","ema_50","vwap"])
            lv = (bt or {}).get("levels") or _levels(candles, len(candles) - 1, float(indicator_data["atr_14"][-1] or 0), body.strategy.get("strategyConfig", {}).get("breakout", {}))
            if lv:
                for label, group, color in (("R",lv["resistances"],"#EA3943"),("S",lv["supports"],"#16C784")):
                    for n, level in enumerate(group,1):
                        overlay_series.append({"key":f"{label}{n}","label":f"{label}{n} ₹{level['price']}","color":color,"data":[{"t":c["t"],"v":level["price"]} for c in candles]})
            return {"candles":candles,"overlay_series":overlay_series,"subpane_series":subpane_series,"signals":(bt or {}).get("signals",[]),"markers":(bt or {}).get("markers",[]),"trades":(bt or {}).get("trade_results",[]),"performance_metrics":(bt or {}).get("performance_metrics"),"levels":lv,"data_quality":{"symbol":data["symbol"],"exchange":data["exchange"],"timeframe":data["timeframe"],"candle_count":data["count"],"provider":data["provider"],"delay_seconds":data["delay_seconds"],"warnings":data["warnings"]}}
        selected = extract_required_indicators(body.strategy)
        indicators = compute_indicators(candles, timeframe=body.timeframe, extra_indicators=selected)
        overlay_series, subpane_series = _build_selected_indicator_payload(candles, indicators, selected)

        entry_conditions = body.strategy.get("entryConditions") or body.strategy.get("entry_conditions") or {}
        exit_conditions = body.strategy.get("exitConditions") or body.strategy.get("exit_conditions") or {}
        direction = str(body.strategy.get("direction") or "LONG").upper()

        signals: list[dict[str, Any]] = []
        signal_markers: list[dict[str, Any]] = []
        for i, bar in enumerate(candles):
            entry_ok, _ = evaluate_condition_group(entry_conditions, indicators, i)
            exit_ok, _ = evaluate_condition_group(exit_conditions, indicators, i)
            if entry_ok:
                sig_label = "SELL" if direction == "SHORT" else "BUY"
                signals.append({"time": bar["t"], "signal": sig_label, "price": bar["c"], "kind": "ENTRY"})
                signal_markers.append(
                    {
                        "time": bar["t"],
                        "position": "aboveBar" if sig_label == "SELL" else "belowBar",
                        "color": "#EA3943" if sig_label == "SELL" else "#16C784",
                        "shape": "arrowDown" if sig_label == "SELL" else "arrowUp",
                        "text": f"{sig_label} @ {bar['c']}",
                    }
                )
            elif exit_ok:
                sig_label = "BUY" if direction == "SHORT" else "SELL"
                signals.append({"time": bar["t"], "signal": sig_label, "price": bar["c"], "kind": "EXIT"})
                signal_markers.append(
                    {
                        "time": bar["t"],
                        "position": "belowBar" if sig_label == "BUY" else "aboveBar",
                        "color": "#F5B942",
                        "shape": "arrowUp" if sig_label == "BUY" else "arrowDown",
                        "text": f"EXIT @ {bar['c']}",
                    }
                )

        backtest_payload: dict[str, Any] | None = None
        if body.mode == "backtest":
            backtest_payload = run_backtest(
                candles=candles,
                strategy=body.strategy,
                config={
                    "timeframe": body.timeframe,
                    "initialCapital": body.initialCapital,
                    **(body.strategy.get("riskConfiguration") or {}),
                },
            )

        return {
            "candles": candles,
            "overlay_series": overlay_series,
            "subpane_series": subpane_series,
            "signals": signals,
            "markers": backtest_payload["markers"] if backtest_payload else signal_markers,
            "trades": backtest_payload["trade_results"] if backtest_payload else [],
            "performance_metrics": backtest_payload["performance_metrics"] if backtest_payload else None,
            "data_quality": {
                "symbol": data["symbol"],
                "exchange": data["exchange"],
                "timeframe": data["timeframe"],
                "candle_count": data["count"],
                "provider": data["provider"],
                "delay_seconds": data["delay_seconds"],
                "warnings": data["warnings"],
            },
        }
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Strategy visualization failed: {str(exc)[:200]}") from exc


@router.post("/sma-scanner")
def sma_scanner_endpoint(body: SmaScannerRequest, x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    try:
        return scan_nifty100_sma_crossovers(
            short_sma=body.shortSma,
            long_sma=body.longSma,
            lookback_days=body.lookbackDays,
            max_stocks=body.maxStocks,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SMA scanner failed: {str(exc)[:200]}") from exc
