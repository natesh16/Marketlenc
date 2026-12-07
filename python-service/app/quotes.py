"""Internal quote, candle and market-clock endpoints."""
from __future__ import annotations

import os
from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from providers import quotes
from providers.free_research_sources import fetch_monitoring_news
from providers.fundamental_engine import analyze_fundamentals
from providers.india_news import fetch_india_news_sections
from providers.market_clock import describe as market_describe, market_state
from providers.stock_directory import search_indian_stocks
from providers.nse_suite import get_nse_market_intelligence, get_nse_stock_analytics
from providers.translator import translate_texts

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


@router.get("/market/india-overview")
def india_overview(
    refresh: bool = Query(default=False),
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        return quotes.get_india_overview(force=refresh)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"India overview provider failed: {str(exc)[:200]}") from exc


@router.get("/market/nse-intelligence")
def nse_intelligence(
    refresh: bool = Query(default=False),
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        return get_nse_market_intelligence(force=refresh)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"NSE intelligence provider failed: {str(exc)[:200]}") from exc


@router.get("/market/nse-stock/{symbol}")
def nse_stock_analytics(
    symbol: str,
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        return get_nse_stock_analytics(symbol)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"NSE stock analytics failed: {str(exc)[:200]}") from exc


@router.get("/quotes")
def batch_quotes(
    symbols: str = Query(default=""),
    technicals: bool = Query(default=True),
    max_age: int | None = Query(default=None, ge=0, le=3600),
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    requested = [item.strip() for item in str(symbols).split(",") if item.strip()]
    if not requested:
        raise HTTPException(status_code=422, detail="Provide at least one symbol")
    if len(requested) > 60:
        raise HTTPException(status_code=422, detail="At most 60 symbols per request")
    return {
        "quotes": quotes.get_quotes(requested, include_technicals=technicals, max_age_seconds=max_age),
        "market_state": market_state(),
    }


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
    force: bool = Query(default=False),
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        return quotes.get_candles(symbol, interval=interval, range_=range, force=force)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Candle provider failed: {str(exc)[:200]}") from exc


@router.get("/news/india/sections")
def india_news_sections(
    section: str = Query(default="all"),
    limit: int = Query(default=12, ge=1, le=30),
    refresh: bool = Query(default=False),
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        return fetch_india_news_sections(section=section, limit=limit, force_refresh=refresh)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"India news provider failed: {str(exc)[:200]}") from exc


class TranslateNewsBody(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=80)
    source: str = Field(default="en")
    target: str = Field(default="ta")


@router.post("/news/translate")
def translate_news(
    body: TranslateNewsBody,
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        return translate_texts(body.texts, source=body.source, target=body.target)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Translation failed: {str(exc)[:200]}") from exc


@router.get("/news/{symbol}")
def symbol_news(
    symbol: str,
    company_name: str | None = Query(default=None),
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        items, status = fetch_monitoring_news(symbol, company_name=company_name)
        return {"symbol": symbol.strip().upper(), "news": items or [], "status": status}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"News provider failed: {str(exc)[:200]}") from exc


@router.get("/search")
def search_stocks(
    q: str = Query(default=""),
    limit: int = Query(default=20, ge=1, le=40),
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    return {"results": search_indian_stocks(q, limit=limit)}


@router.get("/fundamental/{symbol}")
def fundamental_analysis(
    symbol: str,
    refresh: bool = Query(default=False),
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        return analyze_fundamentals(symbol, force_refresh=refresh)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Fundamental analysis failed: {str(exc)[:200]}") from exc
