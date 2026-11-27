"""Indian equity market clock (Asia/Kolkata).

Every market-data response carries an explicit market state so the UI never
presents delayed or stale data as if it were live. Trading holidays can be
overridden with NSE_HOLIDAYS="2026-01-26,2026-03-04".
"""
from __future__ import annotations

import os
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
PRE_OPEN_START = time(9, 0)
OPEN_TIME = time(9, 15)
CLOSE_TIME = time(15, 30)

# Fixed-date NSE holidays. Verify against the official NSE circular each year.
DEFAULT_HOLIDAYS = {
    "2026-01-26",  # Republic Day
    "2026-04-03",  # Good Friday
    "2026-05-01",  # Maharashtra Day
    "2026-10-02",  # Gandhi Jayanti
    "2026-12-25",  # Christmas
}


def holidays() -> set[str]:
    raw = os.getenv("NSE_HOLIDAYS", "").strip()
    if not raw:
        return set(DEFAULT_HOLIDAYS)
    return {item.strip() for item in raw.split(",") if item.strip()}


def now_ist() -> datetime:
    return datetime.now(tz=IST)


def now_utc() -> datetime:
    return datetime.now(tz=timezone.utc)


def is_trading_day(day: date | None = None) -> bool:
    day = day or now_ist().date()
    return day.weekday() < 5 and day.isoformat() not in holidays()


def market_state(current: datetime | None = None) -> str:
    current = current or now_ist()
    if not is_trading_day(current.date()):
        return "HOLIDAY"
    clock = current.time().replace(tzinfo=None)
    if PRE_OPEN_START <= clock < OPEN_TIME:
        return "PRE_OPEN"
    if OPEN_TIME <= clock <= CLOSE_TIME:
        return "OPEN"
    return "CLOSED"


def is_market_open(current: datetime | None = None) -> bool:
    return market_state(current) == "OPEN"


def quote_ttl_seconds() -> int:
    """Cache lifetime for live quotes based on the session state."""
    state = market_state()
    if state == "OPEN":
        return max(5, int(os.getenv("QUOTE_TTL_OPEN_SECONDS", "20")))
    if state == "PRE_OPEN":
        return max(15, int(os.getenv("QUOTE_TTL_PREOPEN_SECONDS", "60")))
    return max(60, int(os.getenv("QUOTE_TTL_CLOSED_SECONDS", "300")))


def technicals_ttl_seconds() -> int:
    return max(60, int(os.getenv("TECHNICALS_TTL_SECONDS", "900")))


def next_session_open(current: datetime | None = None) -> datetime:
    current = current or now_ist()
    candidate = current
    for _ in range(10):
        if is_trading_day(candidate.date()) and candidate.time().replace(tzinfo=None) < CLOSE_TIME:
            return candidate.replace(hour=OPEN_TIME.hour, minute=OPEN_TIME.minute, second=0, microsecond=0)
        candidate = datetime.combine(candidate.date() + timedelta(days=1), OPEN_TIME, tzinfo=IST)
    return candidate


def describe() -> dict:
    current = now_ist()
    state = market_state(current)
    return {
        "state": state,
        "is_open": state == "OPEN",
        "is_trading_day": is_trading_day(current.date()),
        "now_ist": current.isoformat(),
        "now_utc": now_utc().isoformat(),
        "opens_at": current.replace(hour=OPEN_TIME.hour, minute=OPEN_TIME.minute, second=0, microsecond=0).isoformat(),
        "closes_at": current.replace(hour=CLOSE_TIME.hour, minute=CLOSE_TIME.minute, second=0, microsecond=0).isoformat(),
        "next_open": next_session_open(current).isoformat(),
        "timezone": "Asia/Kolkata",
        "quote_ttl_seconds": quote_ttl_seconds(),
        "holidays": sorted(holidays()),
    }
