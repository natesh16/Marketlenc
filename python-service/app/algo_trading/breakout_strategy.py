"""Causal 3-level NSE intraday breakout rules and level detection."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from app.algo_trading.indicator_engine import compute_indicators


def _day(value: Any) -> str:
    return str(value or "")[:10]


def _levels(candles: list[dict[str, Any]], idx: int, atr: float, config: dict[str, Any]) -> dict[str, Any]:
    """Use only pivots confirmed by idx (three right bars have elapsed)."""
    tol = max(atr * float(config.get("atrClusteringMultiplier", .25)), 1e-8)
    lookback = max(30, int(config.get("historicalLookback", 500)))
    start = max(0, idx - lookback)
    hi, lo = [], []
    for p in range(start + 3, idx - 2):
        if p + 3 > idx:
            continue
        ph = float(candles[p]["h"])
        pl = float(candles[p]["l"])
        if all(ph > float(candles[j]["h"]) for j in range(p - 3, p)) and all(ph >= float(candles[j]["h"]) for j in range(p + 1, p + 4)):
            hi.append((ph, p))
        if all(pl < float(candles[j]["l"]) for j in range(p - 3, p)) and all(pl <= float(candles[j]["l"]) for j in range(p + 1, p + 4)):
            lo.append((pl, p))
    # Previous session extrema are causal fallback candidates.
    current_day = _day(candles[idx].get("t"))
    prior = [b for b in candles[start:idx] if _day(b.get("t")) and _day(b.get("t")) < current_day]
    if prior:
        days = sorted({_day(b.get("t")) for b in prior})
        prev = [b for b in prior if _day(b.get("t")) == days[-1]]
        hi.extend((float(b["h"]), idx - 1) for b in [max(prev, key=lambda b: float(b["h"]))])
        lo.extend((float(b["l"]), idx - 1) for b in [min(prev, key=lambda b: float(b["l"]))])

    def cluster(points: list[tuple[float, int]], above: bool) -> list[dict[str, Any]]:
        groups: list[list[tuple[float, int]]] = []
        for point in sorted(points, key=lambda x: x[0]):
            if groups and abs(point[0] - sum(x[0] for x in groups[-1]) / len(groups[-1])) <= tol:
                groups[-1].append(point)
            else:
                groups.append([point])
        price = float(candles[idx]["c"])
        out = []
        for g in groups:
            level = sum(x[0] for x in g) / len(g)
            if (level > price if above else level < price):
                recency = sum(1 / (1 + (idx - p) / 100) for _, p in g)
                out.append({"price": round(level, 4), "touches": len(g), "strength": round(min(100, 25 * len(g) + 5 * recency), 1), "confirmed": True})
        out.sort(key=lambda x: x["price"], reverse=not above)
        return out[:3]
    resistances, supports = cluster(hi, True), cluster(lo, False)
    return {"resistances": resistances, "supports": supports, "tolerance": tol}


def evaluate_breakout(candles: list[dict[str, Any]], indicators: dict[str, list[Any]], idx: int, config: dict[str, Any], direction: str = "BOTH", state: dict[str, Any] | None = None) -> dict[str, Any]:
    state = state if state is not None else {}
    state["used"] = {tuple(x) for x in state.get("used", [])}
    bar = candles[idx]
    atr = indicators["atr_14"][idx] or 0
    day = _day(bar.get("t"))
    if state.get("day") != day:
        state.clear(); state.update({"day": day, "long_stage": 0, "short_stage": 0, "used": set()})
    if "session_levels" not in state:
        state["session_levels"] = _levels(candles, idx, float(atr), config)
    lv = state["session_levels"]
    close = float(bar["c"]); volume = float(bar.get("v") or 0)
    vol_sma = indicators["volume_sma_20"][idx] or 0
    rsi = indicators["rsi_14"][idx]; adx = indicators["adx_14"][idx]
    vwap = indicators["vwap"][idx]
    ema20 = indicators["ema_20"][idx]
    # Trend is evaluated on completed 15-minute candles supplied by the caller when available.
    trend = state.get("trend", "NEUTRAL")
    reasons: list[str] = []
    stage = None; side = None
    buffer = float(config.get("breakoutBufferAtr", .1)) * float(atr)
    volume_ok = vol_sma > 0 and volume >= float(config.get("volumeMultiplier", 1.5)) * vol_sma
    if direction in ("LONG", "BOTH"):
        n = int(state.get("long_stage", 0))
        levels = lv["resistances"]
        if n < len(levels):
            level = levels[n]["price"]
            key = ("LONG", n)
            if float(bar["h"]) > level and close <= level:
                reasons.append("False breakout rejected: candle closed back inside resistance")
            if close > level + (buffer if n == 0 else 0) and key not in state["used"]:
                stage = n + 1; side = "LONG"
                if not volume_ok: reasons.append("Volume below required threshold")
                if rsi is None or rsi <= 55: reasons.append("RSI is not above 55")
                if vwap is None or close <= vwap: reasons.append("Price is not above session VWAP")
                if trend != "BULLISH": reasons.append("15-minute trend is not bullish")
                if n == 2 and (adx is None or adx <= 20): reasons.append("ADX is not above 20")
                if n == 2 and (ema20 is None or close <= ema20): reasons.append("Price is not above EMA 20")
                if not reasons:
                    state["long_stage"] = n + 1; state["used"].add(key)
                    return {"signal": "ENTER_LONG", "stage": stage, "levels": lv, "rejection_reasons": [], "entry_allocation_pct": [40,35,25][n], "trend": trend, "session_state": _serial_state(state)}
    if direction in ("SHORT", "BOTH"):
        n = int(state.get("short_stage", 0))
        levels = lv["supports"]
        if n < len(levels):
            level = levels[n]["price"]
            key = ("SHORT", n)
            if float(bar["l"]) < level and close >= level:
                reasons.append("False breakdown rejected: candle closed back inside support")
            if close < level - (buffer if n == 0 else 0) and key not in state["used"]:
                stage = n + 1; side = "SHORT"
                if not volume_ok: reasons.append("Volume below required threshold")
                if rsi is None or rsi >= 45: reasons.append("RSI is not below 45")
                if vwap is None or close >= vwap: reasons.append("Price is not below session VWAP")
                if trend != "BEARISH": reasons.append("15-minute trend is not bearish")
                if n == 2 and (adx is None or adx <= 20): reasons.append("ADX is not above 20")
                if not reasons:
                    state["short_stage"] = n + 1; state["used"].add(key)
                    return {"signal": "ENTER_SHORT", "stage": stage, "levels": lv, "rejection_reasons": [], "entry_allocation_pct": [40,35,25][n], "trend": trend, "session_state": _serial_state(state)}
    if side:
        return {"signal": "HOLD", "stage": stage, "levels": lv, "rejection_reasons": reasons, "trend": trend, "session_state": _serial_state(state)}
    return {"signal": "HOLD", "stage": None, "levels": lv, "rejection_reasons": [], "trend": trend, "session_state": _serial_state(state)}


def _serial_state(state: dict[str, Any]) -> dict[str, Any]:
    return {**state, "used": [list(x) for x in state.get("used", set())]}


def run_breakout_backtest(candles: list[dict[str, Any]], strategy: dict[str, Any], config: dict[str, Any]) -> dict[str, Any]:
    """Causal bar-close signals, next-open fills, session-scoped sequencing and cost accounting."""
    from app.algo_trading.performance_analyzer import analyze_performance
    from app.algo_trading.execution_simulator import CostConfig, apply_slippage, calculate_order_charges
    if len(candles) < 60:
        raise ValueError("At least 60 real historical candles are required for breakout backtesting")
    strat_cfg = strategy.get("strategyConfig", strategy.get("strategy_config", {}))
    cfg = strat_cfg.get("breakout", {})
    risk_cfg = strategy.get("riskConfiguration", strategy.get("risk_configuration", {}))
    indicators = compute_indicators(candles, timeframe="5m")
    # Causal 15m trend proxy from completed resampled close series.
    import pandas as pd
    stamps = pd.to_datetime([b["t"] for b in candles], utc=True)
    frame = pd.DataFrame({"close":[float(b["c"]) for b in candles]}, index=stamps)
    resampled = frame.resample("15min", origin="start_day", offset="15min", label="right", closed="right").last().dropna()
    e20 = resampled.close.ewm(span=20, min_periods=20, adjust=False).mean()
    e50 = resampled.close.ewm(span=50, min_periods=50, adjust=False).mean()
    ema20_15=[]; ema50_15=[]
    for ts in stamps:
        completed = e20.index[e20.index <= ts]
        ema20_15.append(float(e20.loc[completed[-1]]) if len(completed) else None)
        ema50_15.append(float(e50.loc[completed[-1]]) if len(completed) else None)
    state: dict[str, Any] = {}; trades=[]; markers=[]; signals=[]; equity=[]
    capital=float(config.get("initialCapital") or cfg.get("capital") or 100000); initial=capital
    risk_pct=float(cfg.get("riskPerTradePct", risk_cfg.get("riskPerTradePct", .5))) / 100
    daily_loss_pct=float(cfg.get("maxDailyLossPct", 1.5)) / 100
    position=None; losses=0; day_pnl=0
    for i in range(60, len(candles)-1):
        bar=candles[i]; day=_day(bar.get("t"))
        if state.get("day") != day:
            state.clear(); state.update({"day":day,"long_stage":0,"short_stage":0,"used":set()}); day_pnl=0
        # Only prior completed 15-minute bars contribute to trend.
        prior15=max(0,i-2)
        state["trend"]="BULLISH" if ema20_15[prior15] and ema50_15[prior15] and ema20_15[prior15]>ema50_15[prior15] else "BEARISH" if ema20_15[prior15] and ema50_15[prior15] and ema20_15[prior15]<ema50_15[prior15] else "NEUTRAL"
        if position:
            px=float(bar["c"]); side=position["side"]
            stop=position["stop"]
            hit= float(bar["l"])<=stop if side=="LONG" else float(bar["h"])>=stop
            if hit or i==len(candles)-2 or _day(candles[i+1].get("t"))!=day:
                fill=apply_slippage(stop if hit else px,side,False,5)
                qty=position["qty"]; gross=(fill-position["entry"])*qty*(1 if side=="LONG" else -1)
                charges=position["charges"]+calculate_order_charges(fill*qty,side=="LONG",CostConfig())
                pnl=round(gross-charges,2); capital+=pnl; day_pnl+=pnl; losses=losses+1 if pnl<0 else 0
                trades.append({"side":side,"qty":qty,"entry_time":position["time"],"entry_price":position["entry"],"exit_time":str(bar["t"]),"exit_price":fill,"stop_loss":stop,"gross_pnl":round(gross,2),"charges":round(charges,2),"net_pnl":pnl,"exit_reason":"STOP_LOSS" if hit else "INTRADAY_SQUARE_OFF"})
                markers.append({"time":str(bar["t"]),"position":"aboveBar" if side=="LONG" else "belowBar","color":"#EA3943","shape":"arrowDown" if side=="LONG" else "arrowUp","text":f"EXIT {pnl:+.0f}"}); position=None
        if not position and losses < 3 and day_pnl > -initial*daily_loss_pct:
            result=evaluate_breakout(candles,indicators,i,cfg,strategy.get("direction","BOTH"),state)
            if result.get("stage"):
                signals.append({"time":str(bar["t"]),"signal":result["signal"],"price":float(bar["c"]),"kind":f"STAGE_{result['stage']}","rejection_reasons":result["rejection_reasons"],"levels":result["levels"]})
            if result["signal"].startswith("ENTER"):
                side="LONG" if result["signal"]=="ENTER_LONG" else "SHORT"; entry=apply_slippage(float(candles[i+1]["o"]),side,True,5)
                atr=float(indicators["atr_14"][i] or 0); stage_alloc=float(result.get("entry_allocation_pct", 100))/100
                qty=max(0,int((initial*risk_pct*stage_alloc)/max(abs(entry-float(bar["l"] if side=="LONG" else bar["h"])),atr*.5,entry*.001)))
                qty=min(qty,int(capital/entry))
                if qty:
                    sl=(min(result["levels"]["resistances"][0]["price"],float(bar["l"]))-.5*atr) if side=="LONG" else (max(result["levels"]["supports"][0]["price"],float(bar["h"]))+.5*atr)
                    charges=calculate_order_charges(entry*qty,side=="SHORT",CostConfig())
                    position={"side":side,"entry":entry,"time":str(candles[i+1]["t"]),"stop":sl,"qty":qty,"charges":charges}
                    markers.append({"time":position["time"],"position":"belowBar" if side=="LONG" else "aboveBar","color":"#16C784" if side=="LONG" else "#EA3943","shape":"arrowUp" if side=="LONG" else "arrowDown","text":f"STAGE {result['stage']} {side} @ {entry:.2f}"})
        equity.append({"t":str(bar["t"]),"equity":capital})
    perf=analyze_performance(trades,equity,initial,timeframe="5m")
    return {"performance_metrics":perf["metrics"],"equity_curve":equity,"drawdown_curve":perf["drawdown_curve"],"monthly_returns":perf["monthly_returns"],"trade_results":trades,"markers":markers,"signals":signals,"levels":_levels(candles,len(candles)-1,float(indicators["atr_14"][-1] or 0),cfg),"disclaimer":"Historical simulated results do not guarantee future performance."}
