"""V24 research orchestration exposed through the temporary FastAPI service."""
from __future__ import annotations

import hmac
import os
from typing import Any

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

router = APIRouter(prefix="/internal/research", tags=["research"])


class ResearchRequest(BaseModel):
    """Research invocation. `evidence` is assembled by Express from MongoDB."""

    model_config = ConfigDict(extra="ignore")

    symbol: str | None = Field(default=None, max_length=24)
    refresh: bool = False
    evidence: dict[str, Any] | None = None


def _verify(token: str | None):
    expected = os.getenv("PYTHON_SERVICE_TOKEN", "")
    if expected and not hmac.compare_digest(str(token or ""), expected):
        raise HTTPException(status_code=401, detail="Invalid internal service token")


def _apply_evidence(pack: dict, evidence: dict | None) -> None:
    """Merge MongoDB filing evidence into the market pack.

    Express normalizes filings into `shareholding` and `financial` blocks so the
    Python service stays stateless and never reads a second database.
    """
    if not evidence:
        return
    filings = evidence.get("filings") or []
    if not isinstance(filings, list) or not filings:
        return

    metadata = []
    for filing in filings:
        if not isinstance(filing, dict):
            continue
        metadata.append({
            "id": filing.get("id"),
            "symbol": filing.get("symbol") or pack.get("symbol"),
            "filing_type": filing.get("type"),
            "original_name": filing.get("original_name"),
            "sha256": filing.get("sha256"),
            "parser_version": filing.get("parser_version"),
            "uploaded_at": filing.get("created_at"),
            "period": filing.get("period"),
            "basis": filing.get("basis"),
        })
    pack["uploaded_filings"] = metadata

    shareholding_filings = [f for f in filings if f.get("type") == "shareholding" and f.get("shareholding")]
    if shareholding_filings:
        ordered = sorted(
            shareholding_filings,
            key=lambda f: (str(f.get("period") or ""), str(f.get("created_at") or "")),
        )
        latest = ordered[-1]
        data = latest.get("shareholding") or {}
        holders = pack.setdefault("shareholding", {})
        for key in (
            "promoters_pct", "dii_pct", "fii_pct", "mutual_funds_pct", "insurance_companies_pct",
            "foreign_institutions_including_fdi_pct", "foreign_direct_investment_pct",
            "fpi_category_i_pct", "fpi_category_ii_pct", "categories", "dii_components",
        ):
            if data.get(key) is not None:
                holders[key] = data.get(key)
        history = []
        for filing in ordered:
            item = filing.get("shareholding") or {}
            history.append({
                "period": filing.get("period") or filing.get("created_at"),
                "promoters_pct": item.get("promoters_pct"),
                "dii_pct": item.get("dii_pct"),
                "fii_pct": item.get("fii_pct"),
                "mutual_funds_pct": item.get("mutual_funds_pct"),
                "source_file": filing.get("original_name"),
                "filing_id": filing.get("id"),
            })
        holders["history"] = history[-12:]
        holders["source"] = "Uploaded NSE/BSE shareholding filing (MongoDB evidence)"
        holders["official_filing"] = {
            "period": latest.get("period"),
            "source_file": latest.get("original_name"),
            "sha256": latest.get("sha256"),
            "filing_id": latest.get("id"),
        }
        if len(history) >= 2:
            previous, current = history[-2], history[-1]
            holders["quarterly_change_pp"] = {
                key: (float(current[key]) - float(previous[key]))
                if current.get(key) is not None and previous.get(key) is not None else None
                for key in ("promoters_pct", "dii_pct", "fii_pct", "mutual_funds_pct")
            }
            holders["trend_periods"] = {"previous": previous.get("period"), "latest": current.get("period")}
        else:
            holders["quarterly_change_pp"] = {}
            holders["trend_periods"] = {}

    financial = [f for f in filings if f.get("type") == "financial-xbrl" and f.get("financial")]
    if financial:
        documents = []
        for filing in financial[:5]:
            document = dict(filing.get("financial") or {})
            document.update({
                "filing_id": filing.get("id"),
                "source_file": filing.get("original_name"),
                "source_hash_sha256": filing.get("sha256"),
                "basis": filing.get("basis"),
                "uploaded_at": filing.get("created_at"),
                "evidence_source": "User-uploaded official NSE/BSE XBRL filing",
            })
            documents.append(document)
        pack["official_financial_filings"] = documents
        pack.setdefault("data_quality", {})["financial_filing_evidence_count"] = len(documents)


@router.post("/{symbol}")
def complete_research(
    symbol: str,
    body: ResearchRequest | None = None,
    x_service_token: str | None = Header(default=None),
):
    _verify(x_service_token)
    ticker = symbol.strip().upper()
    if not ticker.replace(".", "").replace("-", "").isalnum():
        raise HTTPException(status_code=422, detail="Invalid stock symbol")
    try:
        from orchestrator import run_research

        result = run_research(ticker, evidence=(body.evidence if body else None), refresh=(body.refresh if body else False))
        return {"status": "completed", "research": result}
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        # Never leak provider credentials or full stack traces to API clients.
        raise HTTPException(status_code=502, detail=f"Research pipeline failed: {str(exc)[:240]}") from exc
