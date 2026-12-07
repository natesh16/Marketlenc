"""Portfolio-level equity & unrealized P&L calculations."""
from __future__ import annotations


def mark_to_market(
    cash: float,
    side: str | None,
    qty: int,
    entry_price: float,
    mark_price: float,
) -> float:
    if qty <= 0 or not side:
        return round(cash, 2)
    if side == "LONG":
        return round(cash + qty * mark_price, 2)
    # SHORT: cash holds initial cash + proceeds? Tracked via cash + margin + unrealized
    unrealized = (entry_price - mark_price) * qty
    return round(cash + qty * entry_price + unrealized, 2)
