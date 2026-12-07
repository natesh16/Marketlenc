"""Deterministic position sizing and risk calculations."""
from __future__ import annotations

import math


def compute_position_quantity(
    available_capital: float,
    entry_price: float,
    sizing_method: str = "fixed_capital_pct",
    capital_pct: float = 20.0,
    risk_per_trade_pct: float = 1.0,
    stop_loss_pct: float | None = 2.0,
    fixed_qty: int = 1,
    max_position_value: float | None = None,
) -> int:
    if available_capital <= 0 or entry_price <= 0:
        return 0

    method = str(sizing_method or "fixed_capital_pct").lower()
    if method == "fixed_qty":
        qty = max(1, int(fixed_qty))
    elif method == "risk_per_trade" and stop_loss_pct and stop_loss_pct > 0:
        max_risk_amt = available_capital * (max(0.1, risk_per_trade_pct) / 100.0)
        risk_per_share = entry_price * (stop_loss_pct / 100.0)
        qty = math.floor(max_risk_amt / risk_per_share) if risk_per_share > 0 else 0
    else:
        alloc = available_capital * (max(1.0, min(100.0, capital_pct)) / 100.0)
        qty = math.floor(alloc / entry_price)

    if max_position_value and max_position_value > 0:
        qty = min(qty, math.floor(max_position_value / entry_price))
    max_affordable = math.floor(available_capital / entry_price)
    return max(0, min(qty, max_affordable))
