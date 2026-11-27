"""Optional Supabase PostgREST persistence for uploaded official filings."""
import os
import requests


def enabled():
    return bool(os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_SERVICE_ROLE_KEY"))


def _base():
    return os.getenv("SUPABASE_URL", "").rstrip("/") + "/rest/v1/marketlens_shareholding_filings"


def _headers(prefer=None):
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    h = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    if prefer: h["Prefer"] = prefer
    return h


def save_filing(symbol, parsed):
    if not enabled(): return False
    payload = {"ticker": symbol.strip().upper(), "period": parsed.get("period"),
               "source_file": parsed.get("source_file"), "filing_data": parsed}
    response = requests.post(_base(), params={"on_conflict": "ticker,source_file"},
                             headers=_headers("resolution=merge-duplicates,return=minimal"),
                             json=payload, timeout=20)
    response.raise_for_status()
    return True


def load_filings(symbol):
    if not enabled(): return None
    response = requests.get(_base(), params={"select": "filing_data,imported_at",
                            "ticker": f"eq.{symbol.strip().upper()}",
                            "order": "imported_at.asc"}, headers=_headers(), timeout=20)
    response.raise_for_status()
    rows = response.json()
    return [r.get("filing_data", {}) for r in rows if r.get("filing_data")]


# Official financial filing storage. Create the companion table from README's V12 SQL.
_memory_financial_filings = {}

def save_financial_filing(symbol, parsed):
    key = (symbol.strip().upper(), parsed.get("source_hash_sha256"))
    _memory_financial_filings[key] = parsed
    if not enabled():
        return False
    base = os.getenv("SUPABASE_URL", "").rstrip("/") + "/rest/v1/marketlens_financial_filings"
    payload = {"ticker": symbol.strip().upper(), "source_hash": parsed.get("source_hash_sha256"),
               "source_file": parsed.get("source_file"), "filing_data": parsed}
    response = requests.post(base, params={"on_conflict": "ticker,source_hash"},
                             headers=_headers("resolution=merge-duplicates,return=minimal"),
                             json=payload, timeout=25)
    response.raise_for_status()
    return True

def load_financial_filings(symbol):
    symbol = symbol.strip().upper()
    if enabled():
        base = os.getenv("SUPABASE_URL", "").rstrip("/") + "/rest/v1/marketlens_financial_filings"
        response = requests.get(base, params={"select": "filing_data,created_at",
                                "ticker": f"eq.{symbol}", "order": "created_at.asc"},
                                headers=_headers(), timeout=25)
        response.raise_for_status()
        return [r.get("filing_data", {}) for r in response.json() if r.get("filing_data")]
    return [v for (ticker, _), v in _memory_financial_filings.items() if ticker == symbol]
