"""Internal FastAPI routes for institutional intraday 'Stock in Play' analysis."""
from __future__ import annotations

import hmac
import os

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from agents.intraday_play_agent import analyze_stock_in_play, scan_watchlist_in_play

router = APIRouter(prefix="/internal/intraday", tags=["intraday"])


class StockInPlayRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    sector: str | None = Field(default=None, max_length=120)
    news_feed: str | None = Field(default=None, max_length=8000)
    market_data: str | None = Field(default=None, max_length=4000)
    macro_context: str | None = Field(default=None, max_length=4000)
    refresh: bool = False


class WatchlistScanRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    symbols: list[str] = Field(default_factory=list, max_length=20)
    refresh: bool = False


def _verify(token: str | None):
    expected = os.getenv("PYTHON_SERVICE_TOKEN", "")
    if expected and not hmac.compare_digest(str(token or ""), expected):
        raise HTTPException(status_code=401, detail="Invalid internal service token")


@router.post("/stock-in-play/{symbol}")
def stock_in_play(
    symbol: str,
    body: StockInPlayRequest | None = None,
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        req = body or StockInPlayRequest()
        return analyze_stock_in_play(
            symbol,
            sector=req.sector,
            news_feed=req.news_feed,
            market_data=req.market_data,
            macro_context=req.macro_context,
            refresh=req.refresh,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Stock in Play analysis failed: {str(exc)[:220]}") from exc


@router.post("/watchlist-scan")
def watchlist_scan(
    body: WatchlistScanRequest,
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    try:
        return scan_watchlist_in_play(body.symbols, refresh=body.refresh)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Watchlist scan failed: {str(exc)[:220]}") from exc
