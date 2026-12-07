"""Deterministic backtest & portfolio performance analyzer."""
from __future__ import annotations

import math
from collections import defaultdict
from typing import Any


def analyze_performance(
    trades: list[dict[str, Any]],
    equity_curve: list[dict[str, Any]],
    initial_capital: float,
    timeframe: str = "5m",
) -> dict[str, Any]:
    total_trades = len(trades)
    wins = [t for t in trades if float(t.get("net_pnl", 0)) > 0]
    losses = [t for t in trades if float(t.get("net_pnl", 0)) <= 0]

    gross_profit = round(sum(float(t["net_pnl"]) for t in wins), 2)
    gross_loss = round(abs(sum(float(t["net_pnl"]) for t in losses)), 2)
    net_profit = round(sum(float(t["net_pnl"]) for t in trades), 2)
    net_return_pct = round((net_profit / initial_capital) * 100.0, 2) if initial_capital > 0 else 0.0
    win_rate = round((len(wins) / total_trades) * 100.0, 2) if total_trades > 0 else 0.0

    profit_factor = (
        round(gross_profit / gross_loss, 2)
        if gross_loss > 0
        else (round(gross_profit, 2) if gross_profit > 0 else 0.0)
    )
    avg_profit = round(gross_profit / len(wins), 2) if wins else 0.0
    avg_loss = round(gross_loss / len(losses), 2) if losses else 0.0
    avg_rr = round(avg_profit / avg_loss, 2) if avg_loss > 0 else None

    holding_bars = [int(t.get("holding_bars", 0)) for t in trades if t.get("holding_bars") is not None]
    avg_holding_bars = round(sum(holding_bars) / len(holding_bars), 1) if holding_bars else 0.0

    # Drawdown curve & max drawdown
    peak = initial_capital
    max_dd = 0.0
    max_dd_pct = 0.0
    drawdown_curve: list[dict[str, Any]] = []
    for pt in equity_curve:
        eq = float(pt["equity"])
        if eq > peak:
            peak = eq
        dd = max(0.0, peak - eq)
        dd_pct = (dd / peak) * 100.0 if peak > 0 else 0.0
        if dd > max_dd:
            max_dd = dd
        if dd_pct > max_dd_pct:
            max_dd_pct = dd_pct
        drawdown_curve.append({"t": pt["t"], "drawdown": round(dd, 2), "drawdown_pct": round(dd_pct, 2)})

    # Sharpe ratio when sufficient bars exist
    sharpe_ratio: float | None = None
    if len(equity_curve) >= 20:
        returns: list[float] = []
        for i in range(1, len(equity_curve)):
            prev_eq = float(equity_curve[i - 1]["equity"])
            cur_eq = float(equity_curve[i]["equity"])
            if prev_eq > 0:
                returns.append((cur_eq - prev_eq) / prev_eq)
        if len(returns) >= 15:
            mean_r = sum(returns) / len(returns)
            var_r = sum((r - mean_r) ** 2 for r in returns) / max(1, len(returns) - 1)
            std_r = math.sqrt(var_r)
            if std_r > 1e-12:
                bars_per_year = 252 if timeframe == "1d" else 252 * 75
                sharpe_ratio = round((mean_r / std_r) * math.sqrt(bars_per_year), 2)

    # Monthly P&L breakdown
    monthly_map: dict[str, dict[str, Any]] = defaultdict(lambda: {"month": "", "net_pnl": 0.0, "trades": 0, "wins": 0})
    for t in trades:
        month = str(t.get("exit_time") or t.get("entry_time") or "")[:7]
        if not month:
            continue
        bucket = monthly_map[month]
        bucket["month"] = month
        pnl = float(t.get("net_pnl", 0.0))
        bucket["net_pnl"] = round(bucket["net_pnl"] + pnl, 2)
        bucket["trades"] += 1
        if pnl > 0:
            bucket["wins"] += 1

    monthly_returns = [monthly_map[k] for k in sorted(monthly_map.keys())]

    return {
        "metrics": {
            "total_trades": total_trades,
            "winning_trades": len(wins),
            "losing_trades": len(losses),
            "win_rate": win_rate,
            "net_profit": net_profit,
            "net_return_pct": net_return_pct,
            "gross_profit": gross_profit,
            "gross_loss": gross_loss,
            "profit_factor": profit_factor,
            "avg_profit_per_trade": avg_profit,
            "avg_loss_per_trade": avg_loss,
            "max_drawdown": round(max_dd, 2),
            "max_drawdown_pct": round(max_dd_pct, 2),
            "sharpe_ratio": sharpe_ratio,
            "avg_holding_bars": avg_holding_bars,
            "avg_rr_ratio": avg_rr,
            "final_equity": round(initial_capital + net_profit, 2),
        },
        "drawdown_curve": drawdown_curve,
        "monthly_returns": monthly_returns,
    }
