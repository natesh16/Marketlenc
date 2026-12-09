"""Internal, authenticated-by-service-token Gold Intelligence endpoints."""
from __future__ import annotations

import hmac
import os
from typing import Any

from fastapi import APIRouter, Header, HTTPException, Query

from providers.gold_intelligence import fetch_instrument, fetch_news, overview, summary

router = APIRouter(prefix="/internal/gold", tags=["gold-intelligence"])


def _verify(token: str | None):
    expected=os.getenv("PYTHON_SERVICE_TOKEN","")
    if expected and not hmac.compare_digest(str(token or ""),expected):
        raise HTTPException(status_code=401,detail="Invalid internal service token")


@router.get("/overview")
def gold_overview(timeframe: str = Query(default="5m"), refresh: bool = False, x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    try: return overview(timeframe,refresh)
    except ValueError as exc: raise HTTPException(status_code=422,detail=str(exc)) from exc
    except Exception as exc: raise HTTPException(status_code=502,detail=f"Gold overview failed: {str(exc)[:180]}") from exc


@router.get("/summary")
def gold_summary(refresh: bool = False, x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    try: return summary(refresh)
    except Exception as exc: raise HTTPException(status_code=502,detail=f"Gold summary failed: {str(exc)[:180]}") from exc


@router.get("/price/{instrument}")
def gold_price(instrument: str, timeframe: str = Query(default="5m"), refresh: bool = False, x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    try: return fetch_instrument(instrument,timeframe,refresh)
    except ValueError as exc: raise HTTPException(status_code=422,detail=str(exc)) from exc
    except Exception as exc: raise HTTPException(status_code=502,detail=f"Gold price unavailable: {str(exc)[:180]}") from exc


@router.get("/news")
def gold_news(limit: int = Query(default=20,ge=1,le=40), refresh: bool = False, x_service_token: str | None = Header(default=None)):
    _verify(x_service_token)
    try: return fetch_news(limit,refresh)
    except Exception as exc: raise HTTPException(status_code=502,detail=f"Gold news unavailable: {str(exc)[:180]}") from exc
