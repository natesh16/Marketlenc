"""Deterministic order execution & Indian transaction-cost simulator."""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class CostConfig:
    brokerage_pct: float = 0.03       # % per side (e.g. 0.03%)
    brokerage_cap: float = 20.0       # INR flat cap per order (discount broker style)
    slippage_bps: float = 5.0         # basis points (0.05%)
    stt_pct: float = 0.025            # intraday equity sell STT ~0.025% (or delivery 0.1%)
    exchange_sebi_gst_pct: float = 0.01  # exchange txn + SEBI + GST estimate


def apply_slippage(price: float, side: str, is_entry: bool, slippage_bps: float) -> float:
    slip = max(0.0, slippage_bps) / 10_000.0
    buying = (side == "LONG" and is_entry) or (side == "SHORT" and not is_entry)
    factor = 1.0 + slip if buying else 1.0 - slip
    return round(max(0.05, price * factor), 2)


def calculate_order_charges(
    turnover: float,
    is_sell: bool,
    cfg: CostConfig,
) -> float:
    if turnover <= 0:
        return 0.0
    raw_brok = turnover * (max(0.0, cfg.brokerage_pct) / 100.0)
    brokerage = min(cfg.brokerage_cap, raw_brok) if cfg.brokerage_cap > 0 else raw_brok
    stt = turnover * (max(0.0, cfg.stt_pct) / 100.0) if is_sell else 0.0
    other = turnover * (max(0.0, cfg.exchange_sebi_gst_pct) / 100.0)
    return round(brokerage + stt + other, 2)


def check_intrabar_exit(
    side: str,
    bar_high: float,
    bar_low: float,
    stop_loss: float | None,
    target: float | None,
    trailing_stop: float | None,
) -> tuple[str | None, float | None]:
    """Check conservative worst-case exit order (stop-loss checked before target)."""
    effective_stop = stop_loss
    if trailing_stop is not None:
        if effective_stop is None:
            effective_stop = trailing_stop
        elif side == "LONG":
            effective_stop = max(effective_stop, trailing_stop)
        else:
            effective_stop = min(effective_stop, trailing_stop)

    if side == "LONG":
        if effective_stop is not None and bar_low <= effective_stop:
            reason = "TRAILING_STOP" if trailing_stop is not None and effective_stop == trailing_stop and (stop_loss is None or trailing_stop > stop_loss) else "STOP_LOSS"
            return reason, effective_stop
        if target is not None and bar_high >= target:
            return "TARGET", target
    else:
        if effective_stop is not None and bar_high >= effective_stop:
            reason = "TRAILING_STOP" if trailing_stop is not None and effective_stop == trailing_stop and (stop_loss is None or trailing_stop < stop_loss) else "STOP_LOSS"
            return reason, effective_stop
        if target is not None and bar_low <= target:
            return "TARGET", target
    return None, None
