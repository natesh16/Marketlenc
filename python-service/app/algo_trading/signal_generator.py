"""Deterministic JSON condition-group evaluator & signal generator."""
from __future__ import annotations

from typing import Any


def _resolve_operand(
    operand: dict[str, Any] | str | float | int,
    indicators: dict[str, list[float | None]],
    bar_idx: int,
) -> float | None:
    if isinstance(operand, (int, float)):
        return float(operand)
    if isinstance(operand, str):
        series = indicators.get(operand)
        if series is None or bar_idx < 0 or bar_idx >= len(series):
            return None
        return series[bar_idx]
    if isinstance(operand, dict):
        kind = str(operand.get("kind") or operand.get("type") or "").lower()
        if kind == "number" or kind == "value" or "value" in operand and "indicator" not in operand:
            try:
                return float(operand["value"])
            except (TypeError, ValueError, KeyError):
                return None
        ind_key = str(operand.get("indicator") or operand.get("name") or operand.get("field") or "")
        series = indicators.get(ind_key)
        if series is None or bar_idx < 0 or bar_idx >= len(series):
            return None
        val = series[bar_idx]
        if val is None:
            return None
        mult = operand.get("multiplier")
        if mult is not None:
            try:
                val = val * float(mult)
            except (TypeError, ValueError):
                pass
        return val
    return None


def evaluate_rule(
    rule: dict[str, Any],
    indicators: dict[str, list[float | None]],
    bar_idx: int,
) -> tuple[bool, dict[str, Any]]:
    """Evaluate a single indicator condition strictly at `bar_idx` (no look-ahead)."""
    op = str(rule.get("operator") or "gt").lower()
    left_spec = rule.get("left")
    right_spec = rule.get("right")

    l_now = _resolve_operand(left_spec, indicators, bar_idx)
    r_now = _resolve_operand(right_spec, indicators, bar_idx)
    trace: dict[str, Any] = {
        "left": left_spec,
        "operator": op,
        "right": right_spec,
        "left_val": l_now,
        "right_val": r_now,
        "matched": False,
    }

    if l_now is None or r_now is None:
        return False, trace

    matched = False
    if op == "gt":
        matched = l_now > r_now
    elif op == "gte":
        matched = l_now >= r_now
    elif op == "lt":
        matched = l_now < r_now
    elif op == "lte":
        matched = l_now <= r_now
    elif op == "eq":
        matched = abs(l_now - r_now) < 1e-6
    elif op in ("crosses_above", "crosses_below"):
        if bar_idx < 1:
            return False, trace
        l_prev = _resolve_operand(left_spec, indicators, bar_idx - 1)
        r_prev = _resolve_operand(right_spec, indicators, bar_idx - 1)
        if l_prev is None or r_prev is None:
            return False, trace
        if op == "crosses_above":
            matched = l_prev <= r_prev and l_now > r_now
        else:
            matched = l_prev >= r_prev and l_now < r_now

    trace["matched"] = matched
    return matched, trace


def evaluate_condition_group(
    group: dict[str, Any] | None,
    indicators: dict[str, list[float | None]],
    bar_idx: int,
) -> tuple[bool, list[dict[str, Any]]]:
    """Evaluate an AND/OR condition group at `bar_idx`."""
    if not group:
        return False, []
    conditions = group.get("conditions") or []
    if not conditions:
        return False, []

    logic = str(group.get("logic") or "AND").upper()
    results: list[bool] = []
    traces: list[dict[str, Any]] = []

    for item in conditions:
        if isinstance(item, dict) and "conditions" in item:
            ok, sub_traces = evaluate_condition_group(item, indicators, bar_idx)
            results.append(ok)
            traces.extend(sub_traces)
        elif isinstance(item, dict):
            ok, trace = evaluate_rule(item, indicators, bar_idx)
            results.append(ok)
            traces.append(trace)

    if not results:
        return False, traces
    passed = all(results) if logic == "AND" else any(results)
    return passed, traces


def generate_bar_signal(
    direction: str,
    entry_group: dict[str, Any] | None,
    exit_group: dict[str, Any] | None,
    indicators: dict[str, list[float | None]],
    bar_idx: int,
    has_open_position: bool = False,
) -> dict[str, Any]:
    """Generate deterministic trading signal for a single bar."""
    entry_ok, entry_traces = evaluate_condition_group(entry_group, indicators, bar_idx)
    exit_ok, exit_traces = evaluate_condition_group(exit_group, indicators, bar_idx)

    dir_clean = str(direction or "LONG").upper()
    signal = "HOLD"
    if has_open_position and exit_ok:
        signal = "EXIT"
    elif not has_open_position and entry_ok:
        signal = "ENTER_SHORT" if dir_clean == "SHORT" else "ENTER_LONG"

    return {
        "signal": signal,
        "entry_matched": entry_ok,
        "exit_matched": exit_ok,
        "entry_traces": entry_traces,
        "exit_traces": exit_traces,
    }
