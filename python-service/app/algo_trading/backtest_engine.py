"""Deterministic historical backtest & walk-forward optimization engine (zero look-ahead bias)."""
from __future__ import annotations

from copy import deepcopy
from typing import Any

from app.algo_trading.execution_simulator import (
    CostConfig,
    apply_slippage,
    calculate_order_charges,
    check_intrabar_exit,
)
from app.algo_trading.indicator_engine import compute_indicators, extract_required_indicators
from app.algo_trading.performance_analyzer import analyze_performance
from app.algo_trading.portfolio_engine import mark_to_market
from app.algo_trading.risk_engine import compute_position_quantity
from app.algo_trading.signal_generator import evaluate_condition_group


def run_backtest(
    candles: list[dict[str, Any]],
    strategy: dict[str, Any],
    config: dict[str, Any],
) -> dict[str, Any]:
    """Simulate a strategy deterministically bar-by-bar without look-ahead bias.

    Signals evaluated on bar `i` close are queued and executed at bar `i+1` open
    (plus slippage), preventing future price leakage.
    """
    if len(candles) < 5:
        raise ValueError("At least 5 historical candles are required to run a backtest")

    timeframe = str(config.get("timeframe") or strategy.get("timeframe") or "5m")
    direction = str(strategy.get("direction") or "LONG").upper()
    entry_conditions = strategy.get("entryConditions") or strategy.get("entry_conditions") or {}
    exit_conditions = strategy.get("exitConditions") or strategy.get("exit_conditions") or {}
    risk_cfg = strategy.get("riskConfiguration") or strategy.get("risk_configuration") or {}

    initial_capital = max(1000.0, float(config.get("initialCapital") or 100_000.0))
    sizing_method = str(config.get("positionSizing") or "fixed_capital_pct")
    capital_pct = float(config.get("capitalPct") or risk_cfg.get("capitalAllocationPct") or 25.0)
    risk_per_trade_pct = float(risk_cfg.get("riskPerTradePct") or 1.0)
    fixed_qty = int(config.get("fixedQty") or 10)

    sl_pct = config.get("stopLossPct")
    if sl_pct is None:
        sl_pct = risk_cfg.get("stopLossPct")
    sl_pct = float(sl_pct) if sl_pct is not None and float(sl_pct) > 0 else None

    tgt_pct = config.get("targetPct")
    if tgt_pct is None:
        tgt_pct = risk_cfg.get("targetPct")
    tgt_pct = float(tgt_pct) if tgt_pct is not None and float(tgt_pct) > 0 else None

    trail_pct = config.get("trailingStopPct")
    if trail_pct is None:
        trail_pct = risk_cfg.get("trailingStopPct")
    trail_pct = float(trail_pct) if trail_pct is not None and float(trail_pct) > 0 else None

    cost_cfg = CostConfig(
        brokerage_pct=float(config.get("brokeragePct") if config.get("brokeragePct") is not None else 0.03),
        brokerage_cap=float(config.get("brokerageCap") if config.get("brokerageCap") is not None else 20.0),
        slippage_bps=float(config.get("slippageBps") if config.get("slippageBps") is not None else 5.0),
        stt_pct=float(config.get("sttPct") if config.get("sttPct") is not None else 0.025),
    )

    extra_indicators = extract_required_indicators(strategy)
    indicators = compute_indicators(candles, timeframe=timeframe, extra_indicators=extra_indicators)

    cash = initial_capital
    position: dict[str, Any] | None = None
    pending_entry: dict[str, Any] | None = None
    pending_exit: str | None = None

    trades: list[dict[str, Any]] = []
    markers: list[dict[str, Any]] = []
    equity_curve: list[dict[str, Any]] = []

    for i, bar in enumerate(candles):
        bar_open = float(bar["o"])
        bar_high = float(bar["h"])
        bar_low = float(bar["l"])
        bar_close = float(bar["c"])
        bar_time = str(bar["t"])

        # 1. Execute any pending exit signal generated on previous bar close at this bar's open.
        if position is not None and pending_exit is not None:
            fill_price = apply_slippage(bar_open, position["side"], is_entry=False, slippage_bps=cost_cfg.slippage_bps)
            qty = position["qty"]
            exit_charges = calculate_order_charges(fill_price * qty, is_sell=(position["side"] == "LONG"), cfg=cost_cfg)
            gross_pnl = (
                (fill_price - position["entry_price"]) * qty
                if position["side"] == "LONG"
                else (position["entry_price"] - fill_price) * qty
            )
            net_pnl = round(gross_pnl - position["entry_charges"] - exit_charges, 2)
            cash += (qty * fill_price - exit_charges) if position["side"] == "LONG" else (qty * position["entry_price"] + gross_pnl - exit_charges)

            trades.append(
                {
                    "side": position["side"],
                    "qty": qty,
                    "signal_time": position.get("signal_time") or position["entry_time"],
                    "signal_price": position.get("signal_price") or position["entry_price"],
                    "entry_time": position["entry_time"],
                    "entry_price": position["entry_price"],
                    "exit_time": bar_time,
                    "exit_price": fill_price,
                    "stop_loss": position["stop_loss"],
                    "target": position["target"],
                    "gross_pnl": round(gross_pnl, 2),
                    "charges": round(position["entry_charges"] + exit_charges, 2),
                    "net_pnl": net_pnl,
                    "return_pct": round((net_pnl / (position["entry_price"] * qty)) * 100.0, 2),
                    "exit_reason": pending_exit,
                    "holding_bars": i - position["entry_bar"],
                }
            )
            markers.append(
                {
                    "time": bar_time,
                    "position": "aboveBar" if position["side"] == "LONG" else "belowBar",
                    "color": "#16C784" if net_pnl > 0 else "#EA3943",
                    "shape": "arrowDown" if position["side"] == "LONG" else "arrowUp",
                    "text": f"EXIT ({pending_exit}) {net_pnl:+.0f}",
                }
            )
            position = None
            pending_exit = None

        # 2. Execute any pending entry signal generated on previous bar close at this bar's open.
        if position is None and pending_entry is not None:
            side = str(pending_entry["side"])
            signal_time = str(pending_entry["signal_time"])
            signal_price = float(pending_entry["signal_price"])
            pending_entry = None
            fill_price = apply_slippage(bar_open, side, is_entry=True, slippage_bps=cost_cfg.slippage_bps)
            qty = compute_position_quantity(
                available_capital=cash,
                entry_price=fill_price,
                sizing_method=sizing_method,
                capital_pct=capital_pct,
                risk_per_trade_pct=risk_per_trade_pct,
                stop_loss_pct=sl_pct,
                fixed_qty=fixed_qty,
            )
            if qty > 0:
                entry_charges = calculate_order_charges(fill_price * qty, is_sell=(side == "SHORT"), cfg=cost_cfg)
                if cash >= fill_price * qty + entry_charges:
                    cash -= fill_price * qty + entry_charges
                    sl_price = (
                        round(fill_price * (1.0 - sl_pct / 100.0), 2)
                        if sl_pct and side == "LONG"
                        else round(fill_price * (1.0 + sl_pct / 100.0), 2)
                        if sl_pct
                        else None
                    )
                    tgt_price = (
                        round(fill_price * (1.0 + tgt_pct / 100.0), 2)
                        if tgt_pct and side == "LONG"
                        else round(fill_price * (1.0 - tgt_pct / 100.0), 2)
                        if tgt_pct
                        else None
                    )
                    trail_price = (
                        round(bar_high * (1.0 - trail_pct / 100.0), 2)
                        if trail_pct and side == "LONG"
                        else round(bar_low * (1.0 + trail_pct / 100.0), 2)
                        if trail_pct
                        else None
                    )
                    position = {
                        "side": side,
                        "qty": qty,
                        "entry_bar": i,
                        "signal_time": signal_time,
                        "signal_price": signal_price,
                        "entry_time": bar_time,
                        "entry_price": fill_price,
                        "entry_charges": entry_charges,
                        "stop_loss": sl_price,
                        "target": tgt_price,
                        "trailing_stop": trail_price,
                        "extreme": bar_high if side == "LONG" else bar_low,
                    }
                    markers.append(
                        {
                            "time": bar_time,
                            "position": "belowBar" if side == "LONG" else "aboveBar",
                            "color": "#16C784" if side == "LONG" else "#EA3943",
                            "shape": "arrowUp" if side == "LONG" else "arrowDown",
                            "text": f"{'BUY' if side == 'LONG' else 'SELL'} @ {fill_price}",
                        }
                    )

        # 3. Check intra-bar stop-loss / target / trailing stop on active position.
        if position is not None:
            if trail_pct:
                if position["side"] == "LONG":
                    position["extreme"] = max(position["extreme"], bar_high)
                    position["trailing_stop"] = round(position["extreme"] * (1.0 - trail_pct / 100.0), 2)
                else:
                    position["extreme"] = min(position["extreme"], bar_low)
                    position["trailing_stop"] = round(position["extreme"] * (1.0 + trail_pct / 100.0), 2)

            hit_reason, hit_price = check_intrabar_exit(
                side=position["side"],
                bar_high=bar_high,
                bar_low=bar_low,
                stop_loss=position["stop_loss"],
                target=position["target"],
                trailing_stop=position["trailing_stop"],
            )
            if hit_reason and hit_price is not None:
                fill_price = apply_slippage(hit_price, position["side"], is_entry=False, slippage_bps=cost_cfg.slippage_bps)
                qty = position["qty"]
                exit_charges = calculate_order_charges(fill_price * qty, is_sell=(position["side"] == "LONG"), cfg=cost_cfg)
                gross_pnl = (
                    (fill_price - position["entry_price"]) * qty
                    if position["side"] == "LONG"
                    else (position["entry_price"] - fill_price) * qty
                )
                net_pnl = round(gross_pnl - position["entry_charges"] - exit_charges, 2)
                cash += (qty * fill_price - exit_charges) if position["side"] == "LONG" else (qty * position["entry_price"] + gross_pnl - exit_charges)
                trades.append(
                    {
                        "side": position["side"],
                        "qty": qty,
                        "signal_time": position.get("signal_time") or position["entry_time"],
                        "signal_price": position.get("signal_price") or position["entry_price"],
                        "entry_time": position["entry_time"],
                        "entry_price": position["entry_price"],
                        "exit_time": bar_time,
                        "exit_price": fill_price,
                        "stop_loss": position["stop_loss"],
                        "target": position["target"],
                        "gross_pnl": round(gross_pnl, 2),
                        "charges": round(position["entry_charges"] + exit_charges, 2),
                        "net_pnl": net_pnl,
                        "return_pct": round((net_pnl / (position["entry_price"] * qty)) * 100.0, 2),
                        "exit_reason": hit_reason,
                        "holding_bars": i - position["entry_bar"],
                    }
                )
                markers.append(
                    {
                        "time": bar_time,
                        "position": "aboveBar" if position["side"] == "LONG" else "belowBar",
                        "color": "#16C784" if net_pnl > 0 else "#EA3943",
                        "shape": "arrowDown" if position["side"] == "LONG" else "arrowUp",
                        "text": f"{hit_reason} {net_pnl:+.0f}",
                    }
                )
                position = None
                pending_exit = None

        # 4. Evaluate indicator conditions at bar `i` close (queued for bar `i+1` open).
        if i < len(candles) - 1:
            if position is not None:
                exit_ok, _ = evaluate_condition_group(exit_conditions, indicators, i)
                if exit_ok:
                    pending_exit = "SIGNAL_EXIT"
            else:
                entry_ok, _ = evaluate_condition_group(entry_conditions, indicators, i)
                if entry_ok:
                    pending_entry = {
                        "side": "SHORT" if direction == "SHORT" else "LONG",
                        "signal_time": bar_time,
                        "signal_price": bar_close,
                    }

        # 5. Record mark-to-market equity.
        eq = mark_to_market(
            cash=cash,
            side=position["side"] if position else None,
            qty=position["qty"] if position else 0,
            entry_price=position["entry_price"] if position else 0.0,
            mark_price=bar_close,
        )
        equity_curve.append({"t": bar_time, "equity": eq})

    # Close any open position at the final bar close for complete reporting.
    if position is not None:
        last_bar = candles[-1]
        fill_price = apply_slippage(float(last_bar["c"]), position["side"], is_entry=False, slippage_bps=cost_cfg.slippage_bps)
        qty = position["qty"]
        exit_charges = calculate_order_charges(fill_price * qty, is_sell=(position["side"] == "LONG"), cfg=cost_cfg)
        gross_pnl = (
            (fill_price - position["entry_price"]) * qty
            if position["side"] == "LONG"
            else (position["entry_price"] - fill_price) * qty
        )
        net_pnl = round(gross_pnl - position["entry_charges"] - exit_charges, 2)
        trades.append(
            {
                "side": position["side"],
                "qty": qty,
                "signal_time": position.get("signal_time") or position["entry_time"],
                "signal_price": position.get("signal_price") or position["entry_price"],
                "entry_time": position["entry_time"],
                "entry_price": position["entry_price"],
                "exit_time": str(last_bar["t"]),
                "exit_price": fill_price,
                "stop_loss": position["stop_loss"],
                "target": position["target"],
                "gross_pnl": round(gross_pnl, 2),
                "charges": round(position["entry_charges"] + exit_charges, 2),
                "net_pnl": net_pnl,
                "return_pct": round((net_pnl / (position["entry_price"] * qty)) * 100.0, 2),
                "exit_reason": "END_OF_DATA",
                "holding_bars": len(candles) - 1 - position["entry_bar"],
            }
        )

    perf = analyze_performance(trades, equity_curve, initial_capital, timeframe=timeframe)
    return {
        "performance_metrics": perf["metrics"],
        "equity_curve": equity_curve,
        "drawdown_curve": perf["drawdown_curve"],
        "monthly_returns": perf["monthly_returns"],
        "trade_results": trades,
        "markers": markers,
        "disclaimer": (
            "Historical backtest results are simulated using past candles and configured cost/slippage assumptions. "
            "They are not evidence or a guarantee of future profitability."
        ),
    }


def optimize_strategy(
    candles: list[dict[str, Any]],
    strategy: dict[str, Any],
    base_config: dict[str, Any],
    sl_grid: list[float],
    target_grid: list[float],
) -> dict[str, Any]:
    """Run in-sample + out-of-sample (70/30 walk-forward split) parameter grid search."""
    if len(candles) < 30:
        raise ValueError("At least 30 candles are required for walk-forward parameter optimization")

    split_idx = max(20, int(len(candles) * 0.7))
    in_sample = candles[:split_idx]
    out_sample = candles[split_idx:]

    results: list[dict[str, Any]] = []
    for sl in sl_grid[:5]:
        for tgt in target_grid[:5]:
            cfg = deepcopy(base_config)
            cfg["stopLossPct"] = float(sl)
            cfg["targetPct"] = float(tgt)
            is_res = run_backtest(in_sample, strategy, cfg)
            oos_res = run_backtest(out_sample, strategy, cfg) if len(out_sample) >= 5 else is_res
            results.append(
                {
                    "stop_loss_pct": float(sl),
                    "target_pct": float(tgt),
                    "in_sample": is_res["performance_metrics"],
                    "out_of_sample": oos_res["performance_metrics"],
                }
            )

    results.sort(
        key=lambda r: (
            r["out_of_sample"].get("net_return_pct", 0.0),
            r["in_sample"].get("profit_factor", 0.0),
        ),
        reverse=True,
    )
    return {
        "split_index": split_idx,
        "in_sample_bars": len(in_sample),
        "out_of_sample_bars": len(out_sample),
        "candidates": results,
        "disclaimer": "Out-of-sample walk-forward checks reduce curve-fitting risk but do not guarantee live performance.",
    }
