"""Internal quote, candle and market-clock endpoints."""
from __future__ import annotations

import os
from fastapi import APIRouter, Header, HTTPException, Query

from providers import quotes
from providers.market_clock import describe as market_describe, market_state

router = APIRouter(prefix="/internal", tags=["market-data"])


def _verify(token: str | None):
    import hmac
    expected = os.getenv("PYTHON_SERVICE_TOKEN", "")
    if expected and not hmac.compare_digest(str(token or ""), expected):
        raise HTTPException(status_code=401, detail="Invalid internal service token")


@router.get("/market/status")
def market_status(x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    return {**market_describe(), "market_data": quotes.provider_status()}


@router.get("/quotes")
def batch_quotes(symbols: str = Query(default=""), x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    requested = [item.strip() for item in str(symbols).split(",") if item.strip()]
    if not requested:
        raise HTTPException(status_code=422, detail="Provide at least one symbol")
    if len(requested) > 60:
        raise HTTPException(status_code=422, detail="At most 60 symbols per request")
    return {"quotes": quotes.get_quotes(requested), "market_state": market_state()}


@router.get("/quotes/{symbol}")
def single_quote(symbol: str, x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    try:
        return {"quote": quotes.get_quote(symbol), "market_state": market_state()}
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Quote provider failed: {str(exc)[:200]}") from exc


@router.get("/quotes/{symbol}/candles")
def candles(
    symbol: str,
    interval: str = Query(default="5m"),
    range: str = Query(default="1d"),
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        return quotes.get_candles(symbol, interval=interval, range_=range)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Candle provider failed: {str(exc)[:200]}") from exc
