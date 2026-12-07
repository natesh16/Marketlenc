"""Internal quote, candle and market-clock endpoints."""
from __future__ import annotations

import os
import time
import threading
import requests
from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from providers import quotes
from providers.free_research_sources import fetch_monitoring_news
from providers.fundamental_engine import analyze_fundamentals
from providers.india_news import fetch_india_news_sections
from providers.market_clock import describe as market_describe, market_state
from providers.translator import translate_texts

router = APIRouter(prefix="/internal", tags=["market-data"])

_SEARCH_CACHE: dict[str, tuple[float, list[dict]]] = {}
_SEARCH_LOCK = threading.Lock()
_STOCK_DIRECTORY = [
    {"symbol": "ITC", "name": "ITC Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "TCS", "name": "Tata Consultancy Services Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "INFY", "name": "Infosys Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "RELIANCE", "name": "Reliance Industries Limited", "exchange": "NSE", "sector": "Energy & Telecom"},
    {"symbol": "HDFCBANK", "name": "HDFC Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "ICICIBANK", "name": "ICICI Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "SBIN", "name": "State Bank of India", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "BHARTIARTL", "name": "Bharti Airtel Limited", "exchange": "NSE", "sector": "Telecom"},
    {"symbol": "LT", "name": "Larsen & Toubro Limited", "exchange": "NSE", "sector": "Infrastructure & Engineering"},
    {"symbol": "HINDUNILVR", "name": "Hindustan Unilever Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "KOTAKBANK", "name": "Kotak Mahindra Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "AXISBANK", "name": "Axis Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "BAJFINANCE", "name": "Bajaj Finance Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "MARUTI", "name": "Maruti Suzuki India Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "TATAMOTORS", "name": "Tata Motors Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "TATASTEEL", "name": "Tata Steel Limited", "exchange": "NSE", "sector": "Metals & Mining"},
    {"symbol": "SUNPHARMA", "name": "Sun Pharmaceutical Industries Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "TITAN", "name": "Titan Company Limited", "exchange": "NSE", "sector": "Consumer Discretionary"},
    {"symbol": "ASIANPAINT", "name": "Asian Paints Limited", "exchange": "NSE", "sector": "Materials"},
    {"symbol": "WIPRO", "name": "Wipro Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "HCLTECH", "name": "HCL Technologies Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "NTPC", "name": "NTPC Limited", "exchange": "NSE", "sector": "Utilities"},
    {"symbol": "POWERGRID", "name": "Power Grid Corporation of India Limited", "exchange": "NSE", "sector": "Utilities"},
    {"symbol": "ONGC", "name": "Oil and Natural Gas Corporation Limited", "exchange": "NSE", "sector": "Energy"},
    {"symbol": "COALINDIA", "name": "Coal India Limited", "exchange": "NSE", "sector": "Metals & Mining"},
    {"symbol": "ADANIENT", "name": "Adani Enterprises Limited", "exchange": "NSE", "sector": "Conglomerate"},
    {"symbol": "ADANIPORTS", "name": "Adani Ports and Special Economic Zone Limited", "exchange": "NSE", "sector": "Infrastructure"},
    {"symbol": "ULTRACEMCO", "name": "UltraTech Cement Limited", "exchange": "NSE", "sector": "Materials"},
    {"symbol": "NESTLEIND", "name": "Nestle India Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "JSWSTEEL", "name": "JSW Steel Limited", "exchange": "NSE", "sector": "Metals & Mining"},
    {"symbol": "ZOMATO", "name": "Eternal Limited (Zomato)", "exchange": "NSE", "sector": "Consumer Tech"},
    {"symbol": "DMART", "name": "Avenue Supermarts Limited", "exchange": "NSE", "sector": "Retail"},
]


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
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    term = q.strip()
    if not term:
        return {"results": _STOCK_DIRECTORY[:10]}

    lower = term.lower()
    local_matches = [
        item
        for item in _STOCK_DIRECTORY
        if lower in item["symbol"].lower()
        or lower in item["name"].lower()
        or lower in item["sector"].lower()
    ]

    with _SEARCH_LOCK:
        cached = _SEARCH_CACHE.get(lower)
        if cached and time.time() - cached[0] < 600:
            return {"results": cached[1]}

    seen = {item["symbol"] for item in local_matches}
    merged = list(local_matches)
    if len(term) >= 2:
        try:
            resp = requests.get(
                "https://query2.finance.yahoo.com/v1/finance/search",
                params={"q": term, "quotesCount": 12, "newsCount": 0},
                headers={"User-Agent": "MarketLensResearch/14.0"},
                timeout=3.5,
            )
            if resp.ok:
                for row in resp.json().get("quotes", []):
                    raw_sym = str(row.get("symbol") or "").upper()
                    if not raw_sym.endswith((".NS", ".BO")):
                        continue
                    base = raw_sym.rsplit(".", 1)[0]
                    if not base or base in seen:
                        continue
                    seen.add(base)
                    merged.append(
                        {
                            "symbol": base,
                            "name": str(row.get("longname") or row.get("shortname") or base),
                            "exchange": "BSE" if raw_sym.endswith(".BO") else "NSE",
                            "sector": str(row.get("sectorDisp") or row.get("industryDisp") or row.get("quoteType") or "Equity"),
                        }
                    )
        except Exception:
            pass

    results = merged[:10]
    with _SEARCH_LOCK:
        _SEARCH_CACHE[lower] = (time.time(), results)
    return {"results": results}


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
