"""Comprehensive NSE & BSE stock search directory with official NSE master + TradingView/Yahoo resolvers."""
from __future__ import annotations

import csv
import io
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import requests

# Broad built-in NSE/BSE universe + major indices so search works instantaneously even offline.
BUILTIN_STOCKS: list[dict[str, str]] = [
    # Major Indices
    {"symbol": "^NSEI", "name": "NIFTY 50 Index", "exchange": "NSE", "sector": "Index"},
    {"symbol": "^BSESN", "name": "BSE SENSEX Index", "exchange": "BSE", "sector": "Index"},
    {"symbol": "^NSEBANK", "name": "NIFTY BANK Index", "exchange": "NSE", "sector": "Index"},
    {"symbol": "^CNXIT", "name": "NIFTY IT Index", "exchange": "NSE", "sector": "Index"},
    {"symbol": "^INDIAVIX", "name": "India VIX Volatility Index", "exchange": "NSE", "sector": "Index"},
    # Nifty 50 & Nifty Next 50
    {"symbol": "RELIANCE", "name": "Reliance Industries Limited", "exchange": "NSE", "sector": "Energy & Telecom"},
    {"symbol": "TCS", "name": "Tata Consultancy Services Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "HDFCBANK", "name": "HDFC Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "BHARTIARTL", "name": "Bharti Airtel Limited", "exchange": "NSE", "sector": "Telecom"},
    {"symbol": "ICICIBANK", "name": "ICICI Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "INFY", "name": "Infosys Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "SBIN", "name": "State Bank of India", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "HINDUNILVR", "name": "Hindustan Unilever Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "ITC", "name": "ITC Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "LT", "name": "Larsen & Toubro Limited", "exchange": "NSE", "sector": "Infrastructure & Engineering"},
    {"symbol": "KOTAKBANK", "name": "Kotak Mahindra Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "AXISBANK", "name": "Axis Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "BAJFINANCE", "name": "Bajaj Finance Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "HCLTECH", "name": "HCL Technologies Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "MARUTI", "name": "Maruti Suzuki India Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "SUNPHARMA", "name": "Sun Pharmaceutical Industries Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "ASIANPAINT", "name": "Asian Paints Limited", "exchange": "NSE", "sector": "Materials"},
    {"symbol": "NTPC", "name": "NTPC Limited", "exchange": "NSE", "sector": "Utilities"},
    {"symbol": "ONGC", "name": "Oil and Natural Gas Corporation Limited", "exchange": "NSE", "sector": "Energy"},
    {"symbol": "TITAN", "name": "Titan Company Limited", "exchange": "NSE", "sector": "Consumer Discretionary"},
    {"symbol": "ULTRACEMCO", "name": "UltraTech Cement Limited", "exchange": "NSE", "sector": "Materials"},
    {"symbol": "WIPRO", "name": "Wipro Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "ADANIENT", "name": "Adani Enterprises Limited", "exchange": "NSE", "sector": "Conglomerate"},
    {"symbol": "ADANIPORTS", "name": "Adani Ports and Special Economic Zone Limited", "exchange": "NSE", "sector": "Infrastructure"},
    {"symbol": "POWERGRID", "name": "Power Grid Corporation of India Limited", "exchange": "NSE", "sector": "Utilities"},
    {"symbol": "M&M", "name": "Mahindra & Mahindra Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "TATAMOTORS", "name": "Tata Motors Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "TATASTEEL", "name": "Tata Steel Limited", "exchange": "NSE", "sector": "Metals & Mining"},
    {"symbol": "JSWSTEEL", "name": "JSW Steel Limited", "exchange": "NSE", "sector": "Metals & Mining"},
    {"symbol": "COALINDIA", "name": "Coal India Limited", "exchange": "NSE", "sector": "Metals & Mining"},
    {"symbol": "BAJAJFINSV", "name": "Bajaj Finserv Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "BAJAJ-AUTO", "name": "Bajaj Auto Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "NESTLEIND", "name": "Nestle India Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "TECHM", "name": "Tech Mahindra Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "GRASIM", "name": "Grasim Industries Limited", "exchange": "NSE", "sector": "Materials"},
    {"symbol": "HINDALCO", "name": "Hindalco Industries Limited", "exchange": "NSE", "sector": "Metals & Mining"},
    {"symbol": "INDUSINDBK", "name": "IndusInd Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "CIPLA", "name": "Cipla Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "DRREDDY", "name": "Dr. Reddy's Laboratories Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "APOLLOHOSP", "name": "Apollo Hospitals Enterprise Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "EICHERMOT", "name": "Eicher Motors Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "HEROMOTOCO", "name": "Hero MotoCorp Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "BRITANNIA", "name": "Britannia Industries Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "BPCL", "name": "Bharat Petroleum Corporation Limited", "exchange": "NSE", "sector": "Energy"},
    {"symbol": "IOC", "name": "Indian Oil Corporation Limited", "exchange": "NSE", "sector": "Energy"},
    {"symbol": "TATACONSUM", "name": "Tata Consumer Products Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "DIVISLAB", "name": "Divi's Laboratories Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "SHRIRAMFIN", "name": "Shriram Finance Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "TRENT", "name": "Trent Limited", "exchange": "NSE", "sector": "Retail"},
    {"symbol": "BEL", "name": "Bharat Electronics Limited", "exchange": "NSE", "sector": "Defence & Aerospace"},
    {"symbol": "HAL", "name": "Hindustan Aeronautics Limited", "exchange": "NSE", "sector": "Defence & Aerospace"},
    {"symbol": "DMART", "name": "Avenue Supermarts Limited", "exchange": "NSE", "sector": "Retail"},
    {"symbol": "SIEMENS", "name": "Siemens Limited", "exchange": "NSE", "sector": "Capital Goods"},
    {"symbol": "ABB", "name": "ABB India Limited", "exchange": "NSE", "sector": "Capital Goods"},
    {"symbol": "DLF", "name": "DLF Limited", "exchange": "NSE", "sector": "Real Estate"},
    {"symbol": "PIDILITIND", "name": "Pidilite Industries Limited", "exchange": "NSE", "sector": "Chemicals"},
    {"symbol": "GODREJCP", "name": "Godrej Consumer Products Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "DABUR", "name": "Dabur India Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "MARICO", "name": "Marico Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "COLPAL", "name": "Colgate-Palmolive (India) Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "HAVELLS", "name": "Havells India Limited", "exchange": "NSE", "sector": "Consumer Durables"},
    {"symbol": "ICICIGI", "name": "ICICI Lombard General Insurance Company Limited", "exchange": "NSE", "sector": "Insurance"},
    {"symbol": "ICICIPRULI", "name": "ICICI Prudential Life Insurance Company Limited", "exchange": "NSE", "sector": "Insurance"},
    {"symbol": "SBILIFE", "name": "SBI Life Insurance Company Limited", "exchange": "NSE", "sector": "Insurance"},
    {"symbol": "HDFCLIFE", "name": "HDFC Life Insurance Company Limited", "exchange": "NSE", "sector": "Insurance"},
    {"symbol": "LICI", "name": "Life Insurance Corporation of India", "exchange": "NSE", "sector": "Insurance"},
    {"symbol": "CHOLAFIN", "name": "Cholamandalam Investment and Finance Company Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "BANKBARODA", "name": "Bank of Baroda", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "PNB", "name": "Punjab National Bank", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "CANBK", "name": "Canara Bank", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "INDIGO", "name": "InterGlobe Aviation Limited (IndiGo)", "exchange": "NSE", "sector": "Aviation"},
    {"symbol": "GAIL", "name": "GAIL (India) Limited", "exchange": "NSE", "sector": "Energy"},
    {"symbol": "VEDL", "name": "Vedanta Limited", "exchange": "NSE", "sector": "Metals & Mining"},
    {"symbol": "AMBUJACEM", "name": "Ambuja Cements Limited", "exchange": "NSE", "sector": "Materials"},
    {"symbol": "SHREECEM", "name": "Shree Cement Limited", "exchange": "NSE", "sector": "Materials"},
    {"symbol": "TORNTPHARM", "name": "Torrent Pharmaceuticals Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "LUPIN", "name": "Lupin Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "ZYDUSLIFE", "name": "Zydus Lifesciences Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "BOSCHLTD", "name": "Bosch Limited", "exchange": "NSE", "sector": "Auto Ancillaries"},
    {"symbol": "MOTHERSON", "name": "Samvardhana Motherson International Limited", "exchange": "NSE", "sector": "Auto Ancillaries"},
    {"symbol": "TVSMOTOR", "name": "TVS Motor Company Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "TIINDIA", "name": "Tube Investments of India Limited", "exchange": "NSE", "sector": "Engineering"},
    {"symbol": "JINDALSTEL", "name": "Jindal Steel & Power Limited", "exchange": "NSE", "sector": "Metals & Mining"},
    {"symbol": "ADANIGREEN", "name": "Adani Green Energy Limited", "exchange": "NSE", "sector": "Renewables"},
    {"symbol": "ADANIPOWER", "name": "Adani Power Limited", "exchange": "NSE", "sector": "Utilities"},
    {"symbol": "ATGL", "name": "Adani Total Gas Limited", "exchange": "NSE", "sector": "Energy"},
    {"symbol": "TATAPOWER", "name": "Tata Power Company Limited", "exchange": "NSE", "sector": "Utilities"},
    {"symbol": "RECLTD", "name": "REC Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "PFC", "name": "Power Finance Corporation Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "IRCTC", "name": "Indian Railway Catering and Tourism Corporation Limited", "exchange": "NSE", "sector": "Travel & Railways"},
    {"symbol": "IRFC", "name": "Indian Railway Finance Corporation Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "RVNL", "name": "Rail Vikas Nigam Limited", "exchange": "NSE", "sector": "Infrastructure & Railways"},
    {"symbol": "MAZDOCK", "name": "Mazagon Dock Shipbuilders Limited", "exchange": "NSE", "sector": "Defence & Shipbuilding"},
    {"symbol": "COCHINSHIP", "name": "Cochin Shipyard Limited", "exchange": "NSE", "sector": "Defence & Shipbuilding"},
    {"symbol": "BDL", "name": "Bharat Dynamics Limited", "exchange": "NSE", "sector": "Defence & Aerospace"},
    {"symbol": "GRSE", "name": "Garden Reach Shipbuilders & Engineers Limited", "exchange": "NSE", "sector": "Defence & Shipbuilding"},
    {"symbol": "VBL", "name": "Varun Beverages Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "UNITDSPR", "name": "United Spirits Limited", "exchange": "NSE", "sector": "Consumer Staples"},
    {"symbol": "NAUKRI", "name": "Info Edge (India) Limited", "exchange": "NSE", "sector": "Consumer Tech"},
    {"symbol": "ZOMATO", "name": "Eternal Limited (Zomato)", "exchange": "NSE", "sector": "Consumer Tech"},
    {"symbol": "ETERNAL", "name": "Eternal Limited (Zomato)", "exchange": "NSE", "sector": "Consumer Tech"},
    {"symbol": "SWIGGY", "name": "Swiggy Limited", "exchange": "NSE", "sector": "Consumer Tech"},
    {"symbol": "JIOFIN", "name": "Jio Financial Services Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "LODHA", "name": "Macrotech Developers Limited (Lodha)", "exchange": "NSE", "sector": "Real Estate"},
    {"symbol": "CGPOWER", "name": "CG Power and Industrial Solutions Limited", "exchange": "NSE", "sector": "Capital Goods"},
    {"symbol": "POLYCAB", "name": "Polycab India Limited", "exchange": "NSE", "sector": "Capital Goods"},
    {"symbol": "LTIM", "name": "LTIMindtree Limited", "exchange": "NSE", "sector": "Information Technology"},
    # Popular Midcap / Smallcap / PSU / Exchanges / Fintech / New Listings
    {"symbol": "SUZLON", "name": "Suzlon Energy Limited", "exchange": "NSE", "sector": "Renewables"},
    {"symbol": "IREDA", "name": "Indian Renewable Energy Development Agency Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "HUDCO", "name": "Housing and Urban Development Corporation Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "NHPC", "name": "NHPC Limited", "exchange": "NSE", "sector": "Utilities"},
    {"symbol": "SJVN", "name": "SJVN Limited", "exchange": "NSE", "sector": "Utilities"},
    {"symbol": "BHEL", "name": "Bharat Heavy Electricals Limited", "exchange": "NSE", "sector": "Capital Goods"},
    {"symbol": "SAIL", "name": "Steel Authority of India Limited", "exchange": "NSE", "sector": "Metals & Mining"},
    {"symbol": "NBCC", "name": "NBCC (India) Limited", "exchange": "NSE", "sector": "Infrastructure"},
    {"symbol": "IOB", "name": "Indian Overseas Bank", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "YESBANK", "name": "Yes Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "IDFCFIRSTB", "name": "IDFC First Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "FEDERALBNK", "name": "The Federal Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "BANDHANBNK", "name": "Bandhan Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "AUBANK", "name": "AU Small Finance Bank Limited", "exchange": "NSE", "sector": "Banking & Finance"},
    {"symbol": "DIXON", "name": "Dixon Technologies (India) Limited", "exchange": "NSE", "sector": "Electronics Manufacturing"},
    {"symbol": "PERSISTENT", "name": "Persistent Systems Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "COFORGE", "name": "Coforge Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "KPITTECH", "name": "KPIT Technologies Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "TATAELXSI", "name": "Tata Elxsi Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "MPHASIS", "name": "Mphasis Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "LTTS", "name": "L&T Technology Services Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "OFSS", "name": "Oracle Financial Services Software Limited", "exchange": "NSE", "sector": "Information Technology"},
    {"symbol": "BSE", "name": "BSE Limited", "exchange": "NSE", "sector": "Capital Markets"},
    {"symbol": "MCX", "name": "Multi Commodity Exchange of India Limited", "exchange": "NSE", "sector": "Capital Markets"},
    {"symbol": "CDSL", "name": "Central Depository Services (India) Limited", "exchange": "NSE", "sector": "Capital Markets"},
    {"symbol": "ANGELONE", "name": "Angel One Limited", "exchange": "NSE", "sector": "Capital Markets"},
    {"symbol": "CAMS", "name": "Computer Age Management Services Limited", "exchange": "NSE", "sector": "Capital Markets"},
    {"symbol": "KFINTECH", "name": "KFin Technologies Limited", "exchange": "NSE", "sector": "Capital Markets"},
    {"symbol": "MOTILALOFS", "name": "Motilal Oswal Financial Services Limited", "exchange": "NSE", "sector": "Capital Markets"},
    {"symbol": "PAYTM", "name": "One 97 Communications Limited (Paytm)", "exchange": "NSE", "sector": "Fintech"},
    {"symbol": "POLICYBZR", "name": "PB Fintech Limited (Policybazaar)", "exchange": "NSE", "sector": "Fintech"},
    {"symbol": "NYKAA", "name": "FSN E-Commerce Ventures Limited (Nykaa)", "exchange": "NSE", "sector": "Consumer Tech"},
    {"symbol": "DELHIVERY", "name": "Delhivery Limited", "exchange": "NSE", "sector": "Logistics"},
    {"symbol": "OLAELEC", "name": "Ola Electric Mobility Limited", "exchange": "NSE", "sector": "Automobiles & EV"},
    {"symbol": "HYUNDAI", "name": "Hyundai Motor India Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "WAAREEENER", "name": "Waaree Energies Limited", "exchange": "NSE", "sector": "Renewables"},
    {"symbol": "PREMIERENE", "name": "Premier Energies Limited", "exchange": "NSE", "sector": "Renewables"},
    {"symbol": "NTPCGREEN", "name": "NTPC Green Energy Limited", "exchange": "NSE", "sector": "Renewables"},
    {"symbol": "BAJAJHFL", "name": "Bajaj Housing Finance Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "KALYANKJIL", "name": "Kalyan Jewellers India Limited", "exchange": "NSE", "sector": "Consumer Discretionary"},
    {"symbol": "VOLTAS", "name": "Voltas Limited", "exchange": "NSE", "sector": "Consumer Durables"},
    {"symbol": "BLUESTARCO", "name": "Blue Star Limited", "exchange": "NSE", "sector": "Consumer Durables"},
    {"symbol": "CUMMINSIND", "name": "Cummins India Limited", "exchange": "NSE", "sector": "Capital Goods"},
    {"symbol": "BHARATFORG", "name": "Bharat Forge Limited", "exchange": "NSE", "sector": "Auto Ancillaries"},
    {"symbol": "ASHOKLEY", "name": "Ashok Leyland Limited", "exchange": "NSE", "sector": "Automobiles"},
    {"symbol": "EXIDEIND", "name": "Exide Industries Limited", "exchange": "NSE", "sector": "Auto Ancillaries"},
    {"symbol": "MRF", "name": "MRF Limited", "exchange": "NSE", "sector": "Auto Ancillaries"},
    {"symbol": "APOLLOTYRE", "name": "Apollo Tyres Limited", "exchange": "NSE", "sector": "Auto Ancillaries"},
    {"symbol": "BALKRISIND", "name": "Balkrishna Industries Limited", "exchange": "NSE", "sector": "Auto Ancillaries"},
    {"symbol": "SRF", "name": "SRF Limited", "exchange": "NSE", "sector": "Chemicals"},
    {"symbol": "PIIND", "name": "PI Industries Limited", "exchange": "NSE", "sector": "Chemicals"},
    {"symbol": "DEEPAKNTR", "name": "Deepak Nitrite Limited", "exchange": "NSE", "sector": "Chemicals"},
    {"symbol": "TATACHEM", "name": "Tata Chemicals Limited", "exchange": "NSE", "sector": "Chemicals"},
    {"symbol": "UPL", "name": "UPL Limited", "exchange": "NSE", "sector": "Chemicals"},
    {"symbol": "GODREJPROP", "name": "Godrej Properties Limited", "exchange": "NSE", "sector": "Real Estate"},
    {"symbol": "OBEROIRLTY", "name": "Oberoi Realty Limited", "exchange": "NSE", "sector": "Real Estate"},
    {"symbol": "PRESTIGE", "name": "Prestige Estates Projects Limited", "exchange": "NSE", "sector": "Real Estate"},
    {"symbol": "PHOENIXLTD", "name": "The Phoenix Mills Limited", "exchange": "NSE", "sector": "Real Estate"},
    {"symbol": "MAXHEALTH", "name": "Max Healthcare Institute Limited", "exchange": "NSE", "sector": "Healthcare"},
    {"symbol": "FORTIS", "name": "Fortis Healthcare Limited", "exchange": "NSE", "sector": "Healthcare"},
    {"symbol": "LALPATHLAB", "name": "Dr. Lal PathLabs Limited", "exchange": "NSE", "sector": "Healthcare"},
    {"symbol": "AUROPHARMA", "name": "Aurobindo Pharma Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "BIOCON", "name": "Biocon Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "ALKEM", "name": "Alkem Laboratories Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "GLENMARK", "name": "Glenmark Pharmaceuticals Limited", "exchange": "NSE", "sector": "Healthcare & Pharma"},
    {"symbol": "MUTHOOTFIN", "name": "Muthoot Finance Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "MANAPPURAM", "name": "Manappuram Finance Limited", "exchange": "NSE", "sector": "Financial Services"},
    {"symbol": "CONCOR", "name": "Container Corporation of India Limited", "exchange": "NSE", "sector": "Logistics"},
    {"symbol": "INDHOTEL", "name": "The Indian Hotels Company Limited", "exchange": "NSE", "sector": "Hospitality"},
    {"symbol": "GMRAIRPORT", "name": "GMR Airports Limited", "exchange": "NSE", "sector": "Infrastructure"},
    {"symbol": "TATACOMM", "name": "Tata Communications Limited", "exchange": "NSE", "sector": "Telecom"},
]

_NSE_EQUITY_MASTER_URL = "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv"
_MASTER_TTL_SECONDS = 86_400
_MASTER_RETRY_BACKOFF_SECONDS = 300

_MASTER_LOCK = threading.Lock()
_MASTER_ROWS: list[dict[str, str]] = []
_MASTER_LOADED_AT = 0.0
_MASTER_LAST_ATTEMPT = 0.0

_SEARCH_CACHE: dict[str, tuple[float, list[dict[str, str]]]] = {}
_SEARCH_LOCK = threading.Lock()


def normalize_search_query(raw: str) -> tuple[str, str | None]:
    """Strip exchange prefixes/suffixes (NSE:, .NS, BSE:, .BO) while preserving preferred exchange."""
    text = (raw or "").strip()
    preferred_exchange: str | None = None
    upper = text.upper()
    if upper.startswith("NSE:"):
        preferred_exchange = "NSE"
        text = text[4:].strip()
    elif upper.startswith("BSE:") or upper.startswith("BOM:"):
        preferred_exchange = "BSE"
        text = text[4:].strip()
    upper = text.upper()
    if upper.endswith(".NS"):
        preferred_exchange = preferred_exchange or "NSE"
        text = text[:-3].strip()
    elif upper.endswith(".BO"):
        preferred_exchange = preferred_exchange or "BSE"
        text = text[:-3].strip()
    return text, preferred_exchange


def _fetch_nse_equity_master() -> list[dict[str, str]]:
    """Download official NSE EQUITY_L.csv covering ~2,100+ NSE-listed companies."""
    global _MASTER_ROWS, _MASTER_LOADED_AT, _MASTER_LAST_ATTEMPT
    now = time.time()
    with _MASTER_LOCK:
        if _MASTER_ROWS and (now - _MASTER_LOADED_AT) < _MASTER_TTL_SECONDS:
            return _MASTER_ROWS
        if (now - _MASTER_LAST_ATTEMPT) < _MASTER_RETRY_BACKOFF_SECONDS:
            return _MASTER_ROWS
        _MASTER_LAST_ATTEMPT = now

    rows: list[dict[str, str]] = []
    # 1. Try unified NSE library suite (nselib -> nsefin -> nsepython) first
    try:
        from providers.nse_suite import fetch_nse_equity_directory

        rows = fetch_nse_equity_directory()
    except Exception:
        rows = []

    # 2. Fallback to direct official NSE EQUITY_L.csv archive
    if not rows:
        try:
            resp = requests.get(
            _NSE_EQUITY_MASTER_URL,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
                "Accept": "text/csv,text/plain,*/*",
            },
            timeout=5.0,
        )
            if resp.ok and resp.text:
                reader = csv.DictReader(io.StringIO(resp.text))
                seen: set[str] = set()
                for r in reader:
                    sym = str(r.get("SYMBOL") or "").strip().upper()
                    name = str(r.get("NAME OF COMPANY") or "").strip()
                    series = str(r.get("SERIES") or "").strip().upper()
                    if not sym or not name or sym in seen:
                        continue
                    if series and series not in {"EQ", "BE", "BZ", "SM", "ST"}:
                        continue
                    seen.add(sym)
                    rows.append(
                        {
                            "symbol": sym,
                            "name": name,
                            "exchange": "NSE",
                            "sector": "NSE Equity" if series == "EQ" else f"NSE {series or 'Equity'}",
                        }
                    )
        except Exception:
            rows = []

    if rows:
        with _MASTER_LOCK:
            _MASTER_ROWS = rows
            _MASTER_LOADED_AT = time.time()
    return _MASTER_ROWS


def _combined_local_directory() -> list[dict[str, str]]:
    master = _fetch_nse_equity_master()
    seen: set[tuple[str, str]] = set()
    out: list[dict[str, str]] = []
    # Keep enriched built-in entries (which carry richer sector tags & indices) first, then add full NSE list.
    for item in BUILTIN_STOCKS:
        key = (item["symbol"].upper(), item.get("exchange", "NSE").upper())
        if key not in seen:
            seen.add(key)
            out.append(item)
    for item in master:
        key = (item["symbol"].upper(), item.get("exchange", "NSE").upper())
        if key not in seen:
            seen.add(key)
            out.append(item)
    return out


def _match_score(item: dict[str, str], clean_term: str, tokens: list[str], preferred_exch: str | None) -> int | None:
    sym = item["symbol"].upper()
    name_low = item["name"].lower()
    exch = (item.get("exchange") or "NSE").upper()
    sector_low = (item.get("sector") or "").lower()
    upper = clean_term.upper()
    lower = clean_term.lower()

    haystack = f"{sym.lower()} {name_low} {sector_low}"
    if tokens and not all(tok in haystack for tok in tokens):
        if lower not in haystack:
            return None

    score = 0
    if sym == upper:
        score = 1000
    elif sym.startswith(upper):
        score = 800 - min(len(sym), 30)
    elif name_low.startswith(lower):
        score = 650
    elif re.search(rf"\b{re.escape(lower)}", name_low):
        score = 520
    elif upper in sym:
        score = 450
    elif lower in name_low:
        score = 350
    elif tokens and all(tok in haystack for tok in tokens):
        score = 260
    else:
        return None

    if preferred_exch and exch == preferred_exch:
        score += 40
    elif exch == "NSE":
        score += 15
    return score


def _search_tradingview(term: str, exchange: str) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    try:
        resp = requests.get(
            "https://symbol-search.tradingview.com/symbol_search/v3/",
            params={
                "text": term,
                "hl": "0",
                "exchange": exchange,
                "lang": "en",
                "domain": "production",
            },
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
                "Origin": "https://www.tradingview.com",
                "Referer": "https://www.tradingview.com/",
            },
            timeout=3.5,
        )
        if not resp.ok:
            return out
        payload = resp.json()
        rows = payload.get("symbols") if isinstance(payload, dict) else []
        for row in rows or []:
            sym = str(row.get("symbol") or "").strip().upper()
            # Strip HTML highlight tags if any
            sym = re.sub(r"<[^>]+>", "", sym)
            desc = re.sub(r"<[^>]+>", "", str(row.get("description") or sym)).strip()
            ex = str(row.get("exchange") or exchange).strip().upper()
            if not sym or ex not in {"NSE", "BSE"}:
                continue
            sym_type = str(row.get("type") or "Equity").strip().title()
            out.append(
                {
                    "symbol": sym,
                    "name": desc or sym,
                    "exchange": ex,
                    "sector": sym_type,
                }
            )
    except Exception:
        pass
    return out


def _search_yahoo_india(term: str) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    try:
        resp = requests.get(
            "https://query2.finance.yahoo.com/v1/finance/search",
            params={
                "q": term,
                "quotesCount": 25,
                "newsCount": 0,
                "region": "IN",
                "lang": "en-IN",
            },
            headers={"User-Agent": "MarketLensResearch/14.0"},
            timeout=3.5,
        )
        if not resp.ok:
            return out
        for row in resp.json().get("quotes", []):
            raw_sym = str(row.get("symbol") or "").upper()
            if not raw_sym.endswith((".NS", ".BO")) and raw_sym not in {"^NSEI", "^BSESN", "^NSEBANK", "^CNXIT", "^INDIAVIX"}:
                continue
            base = raw_sym if raw_sym.startswith("^") else raw_sym.rsplit(".", 1)[0]
            if not base:
                continue
            out.append(
                {
                    "symbol": base,
                    "name": str(row.get("longname") or row.get("shortname") or base),
                    "exchange": "BSE" if raw_sym.endswith(".BO") or raw_sym == "^BSESN" else "NSE",
                    "sector": str(row.get("sectorDisp") or row.get("industryDisp") or row.get("quoteType") or "Equity"),
                }
            )
    except Exception:
        pass
    return out


def search_indian_stocks(q: str, limit: int = 20) -> list[dict[str, str]]:
    """Search NSE & BSE equities by ticker or company name across local master + live feeds."""
    clean_term, preferred_exch = normalize_search_query(q)
    directory = _combined_local_directory()
    if not clean_term:
        return BUILTIN_STOCKS[5:20][:limit]

    cache_key = f"{clean_term.lower()}|{preferred_exch or ''}|{limit}"
    now = time.time()
    with _SEARCH_LOCK:
        cached = _SEARCH_CACHE.get(cache_key)
        if cached:
            ttl = 600 if cached[1] else 15
            if now - cached[0] < ttl:
                return cached[1]

    tokens = [tok for tok in re.split(r"\s+", clean_term.lower()) if tok]
    scored: list[tuple[int, dict[str, str]]] = []
    for item in directory:
        s = _match_score(item, clean_term, tokens, preferred_exch)
        if s is not None:
            scored.append((s, item))
    scored.sort(key=lambda pair: (-pair[0], pair[1]["symbol"]))

    local_matches = [pair[1] for pair in scored]
    has_exact = any(item["symbol"].upper() == clean_term.upper() for item in local_matches)

    external_rows: list[dict[str, str]] = []
    # Query live NSE/BSE resolvers when query is >= 2 chars and either exact ticker wasn't local or few matches exist.
    if len(clean_term) >= 2 and (not has_exact or len(local_matches) < limit):
        with ThreadPoolExecutor(max_workers=3) as pool:
            f_yahoo = pool.submit(_search_yahoo_india, clean_term)
            f_tv_nse = pool.submit(_search_tradingview, clean_term, "NSE")
            f_tv_bse = pool.submit(_search_tradingview, clean_term, "BSE")
            external_rows.extend(f_yahoo.result())
            external_rows.extend(f_tv_nse.result())
            external_rows.extend(f_tv_bse.result())

    merged_candidates = local_matches + external_rows
    deduped: list[tuple[int, dict[str, str]]] = []
    seen_symbol: dict[str, dict[str, str]] = {}

    for item in merged_candidates:
        sym = item["symbol"].upper()
        exch = (item.get("exchange") or "NSE").upper()
        prev = seen_symbol.get(sym)
        if prev is not None:
            # Prefer NSE over BSE unless user explicitly asked for BSE
            if preferred_exch == "BSE" and exch == "BSE" and prev.get("exchange") != "BSE":
                seen_symbol[sym] = item
            elif preferred_exch != "BSE" and exch == "NSE" and prev.get("exchange") != "NSE":
                seen_symbol[sym] = item
            continue
        seen_symbol[sym] = item

    for item in seen_symbol.values():
        s = _match_score(item, clean_term, tokens, preferred_exch)
        # External API matches might match via exchange alias/company variant; keep them ranked sensibly.
        deduped.append((s if s is not None else 180, item))

    deduped.sort(key=lambda pair: (-pair[0], pair[1]["symbol"]))
    results = [pair[1] for pair in deduped[:limit]]

    with _SEARCH_LOCK:
        _SEARCH_CACHE[cache_key] = (now, results)
    return results
