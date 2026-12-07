"""Private MarketLens processing API: filing parsers, quotes and research."""
from __future__ import annotations

import hmac
import logging
import os
import sys
import time
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT.parent / ".env")
load_dotenv(ROOT / ".env", override=False)
sys.path.insert(0, str(ROOT))

from providers.india_official import parse_shareholding_file  # noqa: E402
from providers.xbrl_ingestion import parse_xbrl_file  # noqa: E402
from providers import quotes  # noqa: E402
from providers.market_clock import describe as market_describe  # noqa: E402
from app.research import router as research_router  # noqa: E402
from app.quotes import router as quotes_router  # noqa: E402
from app.intraday import router as intraday_router  # noqa: E402
from app.algo_trading.strategy_engine import router as algo_router  # noqa: E402
from app.gold_intelligence import router as gold_router  # noqa: E402

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper(), format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("marketlens.python")

app = FastAPI(title="MarketLens Processing and Research Service", version="0.4.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin for origin in os.getenv("PYTHON_ALLOWED_ORIGINS", "http://127.0.0.1:5000").split(",") if origin],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)
app.include_router(research_router)
app.include_router(quotes_router)
app.include_router(intraday_router)
app.include_router(algo_router)
app.include_router(gold_router)

MAX_UPLOAD = int(os.getenv("MAX_UPLOAD_MB", "25")) * 1024 * 1024
ALLOWED_SHARE = {".csv", ".xls", ".xlsx", ".xml", ".xbrl", ".zip"}
ALLOWED_XBRL = {".xml", ".xbrl", ".zip"}


@app.middleware("http")
async def request_timing(request: Request, call_next):
    started = time.perf_counter()
    response = await call_next(request)
    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
    response.headers["X-Process-Time-Ms"] = str(elapsed_ms)
    if request.url.path.startswith("/internal"):
        logger.info("%s %s %s %sms", request.method, request.url.path, response.status_code, elapsed_ms)
    return response


@app.exception_handler(Exception)
async def unhandled_exception(_request: Request, exc: Exception):
    logger.exception("Unhandled processing error")
    return JSONResponse(status_code=500, content={"detail": "Internal processing error"})


def verify_internal_token(token: str | None):
    expected = os.getenv("PYTHON_SERVICE_TOKEN", "")
    if expected and not hmac.compare_digest(str(token or ""), expected):
        raise HTTPException(status_code=401, detail="Invalid internal service token")


async def read_upload(file: UploadFile, allowed: set[str]) -> bytes:
    name = Path(file.filename or "upload").name
    if Path(name).suffix.lower() not in allowed:
        raise HTTPException(415, f"Unsupported file type. Allowed: {', '.join(sorted(allowed))}")
    data = await file.read(MAX_UPLOAD + 1)
    if not data:
        raise HTTPException(400, "Uploaded file is empty")
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "Upload exceeds configured size limit")
    return data


@app.get("/internal/health")
def health():
    return {
        "status": "ok",
        "service": "python-processing-research",
        "version": "0.4.0",
        "market": market_describe(),
        "market_data": quotes.provider_status(),
        "ai": {
            "gemini_configured": bool(os.getenv("GEMINI_API_KEY", "").strip()),
            "groq_configured": bool(os.getenv("GROQ_API_KEY", "").strip()),
            "primary": (os.getenv("AI_PRIMARY_PROVIDER", "gemini") or "gemini").strip().lower(),
        },
    }


@app.post("/internal/parse/shareholding")
async def parse_shareholding(file: UploadFile = File(...), x_service_token: str | None = Header(default=None)):
    verify_internal_token(x_service_token)
    name = Path(file.filename or "shareholding.xml").name
    payload = await read_upload(file, ALLOWED_SHARE)
    try:
        result = parse_shareholding_file(name, payload)
        return {"status": "parsed", "filing_type": "shareholding", "source_file": name,
                "size_bytes": len(payload), "data": result}
    except Exception as exc:
        raise HTTPException(422, f"Shareholding extraction failed: {exc}") from exc


@app.post("/internal/parse/financial-xbrl")
async def parse_financial_xbrl(
    file: UploadFile = File(...),
    symbol: str = Form(...),
    basis: str = Form("unspecified"),
    x_service_token: str | None = Header(default=None),
):
    verify_internal_token(x_service_token)
    name = Path(file.filename or "financial.xml").name
    payload = await read_upload(file, ALLOWED_XBRL)
    symbol = symbol.strip().upper()
    if not symbol:
        raise HTTPException(422, "symbol is required")
    if basis not in ("unspecified", "standalone", "consolidated"):
        raise HTTPException(422, "basis must be unspecified, standalone or consolidated")
    try:
        result = parse_xbrl_file(name, payload, symbol, basis=basis)
        return {"status": "parsed", "filing_type": "financial-xbrl", "source_file": name,
                "size_bytes": len(payload), "data": result}
    except Exception as exc:
        raise HTTPException(422, f"Financial XBRL extraction failed: {exc}") from exc
