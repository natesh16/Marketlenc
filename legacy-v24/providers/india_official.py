"""Official Indian-market reference data adapters.

AMFI: latest published market-cap ranking workbook (rank based classification).
NSE: public index performance API for index P/E benchmark; shareholding is ingested
from the user's downloaded NSE/BSE CSV/XLSX filing to avoid depending on undocumented
or access-controlled exchange endpoints.
"""
import io, re, time, threading, zipfile
from xml.etree import ElementTree as ET
from collections import defaultdict
from providers.persistence import enabled as persistence_enabled, save_filing, load_filings
import requests
import pandas as pd

AMFI_PAGE = "https://www.amfiindia.com/otherdata/categorisation-of-stocks"
AMFI_FALLBACK = "https://portal.amfiindia.com/spages/AverageMarketCapitalization30Jun2026.xlsx"
NSE_HOME = "https://www.nseindia.com/"
NSE_INDICES_API = "https://www.nseindia.com/api/allIndices"
NSE_SHAREHOLDING_URL = "https://www.nseindia.com/companies-listing/corporate-filings-shareholding-pattern"
AMFI_SOURCE = AMFI_PAGE
NSE_INDEX_SOURCE = "https://www.nseindia.com/market-data/index-performances"

_lock = threading.Lock()
_cache = {}
_uploaded_shareholding = defaultdict(list)

SECTOR_INDEX_MAP = [
    ("financial", "NIFTY FINANCIAL SERVICES"), ("bank", "NIFTY BANK"),
    ("information technology", "NIFTY IT"), ("software", "NIFTY IT"),
    ("it services", "NIFTY IT"), ("pharma", "NIFTY PHARMA"),
    ("pharmaceutical", "NIFTY PHARMA"), ("healthcare", "NIFTY HEALTHCARE INDEX"),
    ("auto", "NIFTY AUTO"), ("automobile", "NIFTY AUTO"),
    ("fmcg", "NIFTY FMCG"), ("consumer staples", "NIFTY FMCG"),
    ("metal", "NIFTY METAL"), ("steel", "NIFTY METAL"),
    ("oil", "NIFTY OIL & GAS"), ("gas", "NIFTY OIL & GAS"),
    ("realty", "NIFTY REALTY"), ("real estate", "NIFTY REALTY"),
    ("cement", "NIFTY CEMENT"), ("chemical", "NIFTY CHEMICALS"),
    ("media", "NIFTY MEDIA"), ("consumer durable", "NIFTY CONSUMER DURABLES"),
]


def _get(url, timeout=20, headers=None):
    s = requests.Session()
    base_headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36",
                    "Accept": "application/json,text/html,*/*", "Accept-Language": "en-US,en;q=0.9"}
    s.headers.update(base_headers)
    if headers: s.headers.update(headers)
    # NSE often expects a homepage session cookie before its public JSON route.
    if "nseindia.com" in url:
        try: s.get(NSE_HOME, timeout=timeout)
        except requests.RequestException: pass
    r = s.get(url, timeout=timeout)
    r.raise_for_status()
    return r


def _norm(s):
    return re.sub(r"[^a-z0-9]+", " ", str(s).lower()).strip()


def _company_key(s):
    value = _norm(s)
    value = re.sub(r"\b(private limited|public limited|limited|ltd|private|pvt|company|co)\b", " ", value)
    return re.sub(r"\s+", " ", value).strip()


def _ticker_key(symbol):
    value = str(symbol or "").strip().upper()
    return value if value.endswith((".NS", ".BO")) else value + ".NS"


def _find_amfi_excel_url():
    try:
        html = _get(AMFI_PAGE).text
        links = re.findall(r'https?://portal\.amfiindia\.com/[^\"\']+\.xlsx', html, re.I)
        if links: return links[0].replace("&amp;", "&")
        rel = re.findall(r'href=[\"\']([^\"\']+\.xlsx)[\"\']', html, re.I)
        if rel:
            from urllib.parse import urljoin
            return urljoin(AMFI_PAGE, rel[0])
    except Exception:
        pass
    return AMFI_FALLBACK


def _parse_amfi_workbook(content):
    book = pd.ExcelFile(io.BytesIO(content))
    chosen = None
    for sheet in book.sheet_names:
        frame = pd.read_excel(book, sheet_name=sheet, header=None)
        text = " ".join(str(x).lower() for x in frame.head(12).fillna("").values.flatten())
        if "company" in text and ("rank" in text or "market capitalization" in text or "market cap" in text):
            chosen = frame; break
    if chosen is None:
        chosen = pd.read_excel(book, sheet_name=book.sheet_names[0], header=None)
    header_row = None
    for i in range(min(20, len(chosen))):
        row = [_norm(x) for x in chosen.iloc[i].tolist()]
        if any("company" in x or "name of company" in x for x in row) and any("rank" in x for x in row):
            header_row = i; break
    if header_row is None:
        raise ValueError("AMFI workbook format changed; company/rank columns were not found")
    headers = [_norm(x) for x in chosen.iloc[header_row].tolist()]
    data = chosen.iloc[header_row+1:].copy(); data.columns = headers
    name_col = next((c for c in headers if "company" in c or c == "name"), None)
    rank_col = next((c for c in headers if "rank" in c), None)
    if not name_col or not rank_col: raise ValueError("AMFI company/rank columns missing")
    out = {}
    for _, row in data.iterrows():
        name = str(row.get(name_col, "")).strip()
        try: rank = int(float(row.get(rank_col)))
        except Exception: continue
        if not name or name.lower() == "nan": continue
        category = "Large Cap" if rank <= 100 else "Mid Cap" if rank <= 250 else "Small Cap"
        out[_norm(name)] = {"company_name": name, "rank": rank, "category": category}
    if not out: raise ValueError("No company records parsed from AMFI workbook")
    return out


def get_amfi_classification(company_name, ticker=None):
    now = time.time()
    with _lock:
        cached = _cache.get("amfi")
    if not cached or now - cached[0] > 86400:
        try:
            url = _find_amfi_excel_url()
            response = _get(url, timeout=30)
            records = _parse_amfi_workbook(response.content)
            with _lock: _cache["amfi"] = (now, records, url)
            cached = _cache["amfi"]
        except Exception as exc:
            if cached:
                records = cached[1]; source = cached[2]
            else:
                return {"category": None, "rank": None, "period": "Not available", "source": AMFI_SOURCE,
                        "status": f"AMFI list could not be retrieved: {exc}"}
        else:
            records, source = cached[1], cached[2]
    else:
        records, source = cached[1], cached[2]
    key = _company_key(company_name)
    normalized_records = {_company_key(k): v for k, v in records.items()}
    found = normalized_records.get(key)
    if not found:
        # Exact normalized suffix matching only; no fuzzy/AI classification.
        matches = [v for k, v in normalized_records.items() if key and (k in key or key in k)]
        found = matches[0] if len(matches) == 1 else None
    period_match = re.search(r"(\d{2})([A-Za-z]{3})(\d{4})", source)
    period = f"Jan-Jun {period_match.group(3)}" if period_match else "Latest AMFI workbook published on AMFI page"
    return {"category": found["category"] if found else None,
            "rank": found["rank"] if found else None,
            "company_name": found["company_name"] if found else company_name,
            "period": period,
            "source": source,
            "status": "Matched official AMFI rank" if found else "Company not matched in latest AMFI workbook"}


def get_sector_index_pe(sector, industry=None):
    target_text = f"{industry or ''} {sector or ''}".lower()
    index_name = next((idx for key, idx in SECTOR_INDEX_MAP if key in target_text), None)
    if not index_name:
        return {"index_name": None, "pe": None, "source": NSE_INDEX_SOURCE,
                "status": "No mapped NSE sector index; exact industry P/E unavailable"}
    now = time.time()
    with _lock: cached = _cache.get("nse_indices")
    try:
        if not cached or now - cached[0] > 21600:
            payload = _get(NSE_INDICES_API, timeout=20, headers={"Referer": NSE_HOME, "Accept": "application/json"}).json()
            rows = payload.get("data", []) if isinstance(payload, dict) else []
            parsed = {}
            for row in rows:
                name = str(row.get("index") or row.get("indexName") or "").strip().upper()
                pe = row.get("pe") or row.get("P/E") or row.get("peRatio")
                try: pe = float(str(pe).replace(",", ""))
                except Exception: pe = None
                if name: parsed[name] = pe
            with _lock: _cache["nse_indices"] = (now, parsed)
            cached = _cache["nse_indices"]
        pe = cached[1].get(index_name)
        return {"index_name": index_name, "pe": pe, "source": NSE_INDEX_SOURCE,
                "status": "NSE sector-index P/E proxy" if pe is not None else "NSE index P/E not returned"}
    except Exception as exc:
        return {"index_name": index_name, "pe": None, "source": NSE_INDEX_SOURCE,
                "status": f"NSE index data unavailable: {exc}"}


def _numeric_percent(row):
    vals = []
    for value in row:
        try:
            x = float(str(value).replace(",", "").replace("%", "").strip())
            if 0 <= x <= 100: vals.append(x)
        except Exception: pass
    return vals[-1] if vals else None


def _xml_local(tag):
    return str(tag).rsplit("}", 1)[-1].split(":")[-1]


def _safe_shareholding_xml(data):
    if len(data) > 20 * 1024 * 1024:
        raise ValueError("Shareholding XML exceeds the 20 MB safety limit.")
    head = data[:4096].lower()
    if b"<!doctype" in head or b"<!entity" in head:
        raise ValueError("DTD/entity declarations are not accepted.")
    try:
        return ET.fromstring(data)
    except ET.ParseError as exc:
        raise ValueError(f"Invalid XML: {exc}") from exc


def _xml_shareholding_documents(filename, content):
    if filename.lower().endswith(".zip") or content[:4] == b"PK\x03\x04":
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                names = [n for n in archive.namelist()
                         if n.lower().endswith((".xml", ".xbrl")) and not n.endswith("/")]
                if not names:
                    raise ValueError("ZIP does not contain an XML/XBRL file.")
                if len(names) > 40:
                    raise ValueError("ZIP contains too many XML files.")
                total = 0
                for name in names:
                    info = archive.getinfo(name)
                    total += info.file_size
                    if info.file_size > 20 * 1024 * 1024 or total > 30 * 1024 * 1024:
                        raise ValueError("ZIP expands beyond the allowed XML size limit.")
                preferred = [n for n in names if not any(x in n.lower() for x in
                             ("_pre.xml", "_cal.xml", "_def.xml", "_lab.xml", ".xsd"))]
                for name in (preferred or names):
                    yield name, archive.read(name)
        except zipfile.BadZipFile as exc:
            raise ValueError("Invalid ZIP archive.") from exc
    else:
        yield filename, content



def _extract_bse_shp_xbrl(filename, xml_bytes):
    """Parse BSE shareholding-pattern taxonomy facts without mixing nested totals."""
    root = _safe_shareholding_xml(xml_bytes)
    contexts = {}
    values = {}
    shareholder_names = {}
    for node in root.iter():
        if _xml_local(node.tag).lower() == "context":
            cid = node.attrib.get("id", "")
            instant = start = end = None
            for child in node.iter():
                kind = _xml_local(child.tag).lower()
                if kind == "instant" and child.text: instant = child.text.strip()
                elif kind == "startdate" and child.text: start = child.text.strip()
                elif kind == "enddate" and child.text: end = child.text.strip()
            contexts[cid] = {"instant": instant, "start": start, "end": end}
    for node in root.iter():
        cref = node.attrib.get("contextRef")
        if not cref:
            continue
        name = _xml_local(node.tag)
        value = (node.text or "").strip()
        if not value:
            continue
        if name == "NameOfTheCompany":
            values["company_name"] = value
        elif name == "Symbol":
            values["symbol"] = value.upper()
        elif name == "ScripCode":
            values["bse_scrip_code"] = value
        elif name == "ISIN":
            values["isin"] = value
        elif name == "DateOfReport":
            values["report_date"] = value
        elif name == "NameOfTheShareholder":
            shareholder_names[cref] = value
        else:
            values.setdefault(cref, {})[name] = value

    def context_pct(context_id):
        raw = values.get(context_id, {}).get("ShareholdingAsAPercentageOfTotalNumberOfShares")
        if raw is None:
            return None
        try:
            number = float(raw.replace(",", "").replace("%", ""))
        except (ValueError, AttributeError):
            return None
        # BSE SHP XBRL expresses the ratio as a fraction (e.g. 0.1702 = 17.02%).
        return round(number * 100 if 0 <= number <= 1 else number, 6)

    def context_shares(context_id):
        raw = values.get(context_id, {}).get("NumberOfShares")
        if raw is None:
            raw = values.get(context_id, {}).get("NumberOfFullyPaidUpEquityShares")
        try:
            return int(float(raw.replace(",", ""))) if raw is not None else None
        except (ValueError, AttributeError):
            return None

    category_specs = {
        "domestic_institutions": ("InstitutionsDomestic_ContextI", "Domestic institutions"),
        "foreign_institutions_including_fdi": ("InstitutionsForeign_ContextI", "Foreign institutions including FDI"),
        "fpi_category_i": ("InstitutionsForeignPortfolioInvestorCategoryOne_ContextI", "FPI Category I"),
        "fpi_category_ii": ("InstitutionsForeignPortfolioInvestorCategoryTwo_ContextI", "FPI Category II"),
        "foreign_direct_investment": ("ForeignDirectInvestment_ContextI", "Foreign direct investment"),
        "mutual_funds": ("MutualFundsOrUTI_ContextI", "Mutual funds / UTI"),
        "insurance_companies": ("InsuranceCompanies_ContextI", "Insurance companies"),
        "banks": ("Banks_ContextI", "Banks"),
        "provident_pension_funds": ("ProvidentFundsOrPensionFunds_ContextI", "Provident / pension funds"),
        "alternative_investment_funds": ("AlternativeInvestmentFunds_ContextI", "Alternative investment funds"),
        "other_domestic_institutions": ("OtherInstitutionsDomestic_ContextI", "Other domestic institutions"),
        "other_foreign_institutions": ("OtherInstitutionsForeign_ContextI", "Other foreign institutions"),
        "non_institutions": ("NonInstitutions_ContextI", "Non-institutions"),
        "public_shareholding": ("PublicShareholding_ContextI", "Public shareholding"),
        "non_promoter_non_public": ("SharesHeldByNonPromoterNonPublicShareholders_ContextI", "Non-promoter, non-public"),
    }
    categories = {}
    for key, (cid, label) in category_specs.items():
        pct = context_pct(cid)
        if pct is not None:
            categories[key] = {"label": label, "percentage": pct, "shares": context_shares(cid), "context_id": cid}

    # Do not infer DII from a sum of overlapping child/parent categories.
    dii = categories.get("domestic_institutions", {}).get("percentage")
    fpi_i = categories.get("fpi_category_i", {}).get("percentage")
    fpi_ii = categories.get("fpi_category_ii", {}).get("percentage")
    fpi = round((fpi_i or 0) + (fpi_ii or 0), 6) if fpi_i is not None or fpi_ii is not None else None
    foreign_total = categories.get("foreign_institutions_including_fdi", {}).get("percentage")
    fdi = categories.get("foreign_direct_investment", {}).get("percentage")

    detail_rows = []
    for cref, vals in values.items():
        name = shareholder_names.get("D_" + cref) or shareholder_names.get(cref)
        if not name:
            continue
        pct_raw = vals.get("ShareholdingAsAPercentageOfTotalNumberOfShares")
        try:
            pct = float(pct_raw) * 100 if pct_raw is not None and 0 <= float(pct_raw) <= 1 else float(pct_raw)
        except (ValueError, TypeError):
            pct = None
        detail_rows.append({"category": name, "percentage": round(pct, 6) if pct is not None else None,
                            "shares": context_shares(cref), "context": cref})

    report_date = values.get("report_date")
    if not report_date:
        report_date = contexts.get("MainI", {}).get("instant")
    if not report_date:
        raise ValueError("BSE XBRL shareholding report date was not found.")
    symbol = values.get("symbol")
    if not symbol:
        raise ValueError("BSE XBRL company symbol was not found.")

    mf = categories.get("mutual_funds", {}).get("percentage")
    insurance = categories.get("insurance_companies", {}).get("percentage")
    return {
        "period": report_date, "report_date": report_date,
        "period_start": contexts.get("MainD", {}).get("start"),
        "period_end": report_date,
        "symbol": symbol, "company_name": values.get("company_name"),
        "bse_scrip_code": values.get("bse_scrip_code"), "isin": values.get("isin"),
        "promoters_pct": None, "dii_pct": dii, "fii_pct": fpi,
        "mutual_funds_pct": mf, "insurance_companies_pct": insurance,
        "foreign_institutions_including_fdi_pct": foreign_total,
        "foreign_direct_investment_pct": fdi,
        "fpi_category_i_pct": fpi_i, "fpi_category_ii_pct": fpi_ii,
        "categories": categories,
        "dii_components": {
            "mutual_funds": mf,
            "banks": categories.get("banks", {}).get("percentage"),
            "insurance": insurance,
            "provident_pension_funds": categories.get("provident_pension_funds", {}).get("percentage"),
            "alternative_investment_funds": categories.get("alternative_investment_funds", {}).get("percentage"),
        },
        "rows": detail_rows[:500], "source_file": filename,
        "source": "User-uploaded BSE XBRL shareholding pattern",
        "note": ("BSE taxonomy percentage facts are fractions converted to percentages. "
                 "Parent totals and their nested categories are kept separate; FDI is not FPI. "
                 "Promoter holding is shown only if an explicit promoter category is present.")
    }

def _xml_extract_shareholding(filename, content):
    """Extract explicitly labelled percentage facts from NSE/BSE XML/XBRL.

    This is intentionally conservative: share counts are never mistaken for
    percentages. If a filing has only share counts, raw facts are retained and
    the user is told that percentage facts were not identified.
    """
    extracted = []
    source_contexts = []
    for inner_name, xml_bytes in _xml_shareholding_documents(filename, content):
        # BSE SHP taxonomy has well-known ContextI summary contexts and ratio percentages.
        probe = _safe_shareholding_xml(xml_bytes)
        local_names = {_xml_local(node.tag) for node in probe.iter()}
        if {"ShareholdingAsAPercentageOfTotalNumberOfShares", "DateOfReport", "Symbol"}.issubset(local_names):
            return _extract_bse_shp_xbrl(inner_name, xml_bytes)
        root = probe
        contexts = {}
        for node in root.iter():
            if _xml_local(node.tag).lower() == "context":
                ctx_id = node.attrib.get("id", "")
                period = None
                for child in node.iter():
                    if _xml_local(child.tag).lower() in ("instant", "enddate") and child.text:
                        period = child.text.strip()
                contexts[ctx_id] = period
        for node in root.iter():
            if list(node):
                continue
            raw = (node.text or "").strip()
            if not raw:
                continue
            local = _xml_local(node.tag)
            norm = _norm(re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", local))
            # Accept percentage-named facts only; avoid interpreting share counts as percentages.
            is_percent = any(token in norm for token in (
                "percentage", "percent", "shareholding", "shareheld", "holdingpercentage"
            ))
            if not is_percent:
                continue
            try:
                value = float(raw.replace(",", "").replace("%", ""))
            except Exception:
                continue
            if not 0 <= value <= 100:
                continue
            context_ref = node.attrib.get("contextRef", "")
            extracted.append({
                "category": local[:240],
                "percentage": value,
                "context": context_ref,
                "period_end": contexts.get(context_ref),
                "source_file": inner_name,
                "unit": node.attrib.get("unitRef")
            })
        source_contexts.extend([x for x in contexts.values() if x])
    if not extracted:
        raise ValueError(
            "XML was read, but no explicitly labelled percentage facts were found. "
            "This filing may report share counts in dimensional XBRL tables. "
            "Upload the original XML sample so its taxonomy/table structure can be mapped safely; "
            "the importer will not guess percentages from share counts."
        )
    # Deduplicate repeated taxonomy facts by concept, period and context.
    unique = {}
    for fact in extracted:
        key = (fact["category"], fact["percentage"], fact["context"], fact["period_end"])
        unique[key] = fact
    rows = list(unique.values())
    normalized = [(_norm(re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", r["category"])), r["percentage"]) for r in rows]

    def sum_match(patterns):
        found = [v for label, v in normalized if any(re.search(p, label) for p in patterns)]
        return round(sum(found), 4) if found else None

    promoter = sum_match([r"promoter.*promoter group", r"promoter group", r"promoter"])
    fpi = sum_match([r"foreign portfolio investors?", r"foreign institutional investors?",
                     r"foreign investors?"])
    mf = sum_match([r"mutual funds?"])
    banks = sum_match([r"banks?", r"financial institutions?"])
    insurance = sum_match([r"insurance companies?"])
    aif = sum_match([r"alternative investment funds?", r"\baif\b"])
    provident = sum_match([r"provident funds?", r"pension funds?"])
    dii_parts = [x for x in [mf, banks, insurance, aif, provident] if x is not None]
    dii = round(sum(dii_parts), 4) if dii_parts else None
    latest_period = max(source_contexts) if source_contexts else None
    return {
        "period": latest_period or filename,
        "promoters_pct": promoter, "dii_pct": dii, "fii_pct": fpi,
        "mutual_funds_pct": mf,
        "dii_components": {"mutual_funds": mf, "banks_financial_institutions": banks,
                           "insurance": insurance, "AIF": aif, "provident_pension": provident},
        "rows": rows[:500], "source_file": filename,
        "source": "User-uploaded NSE/BSE XML/XBRL shareholding filing",
        "note": "Only explicitly labelled percentage facts were aggregated. Verify taxonomy mapping and period/context; share-count facts were not converted."
    }


def parse_shareholding_file(filename, content):
    name = filename.lower()
    if name.endswith((".xml", ".xbrl", ".zip")) or content[:4] == b"PK\x03\x04":
        return _xml_extract_shareholding(filename, content)
    if name.endswith((".xlsx", ".xls")):
        frame = pd.read_excel(io.BytesIO(content), header=None)
    elif name.endswith(".csv"):
        frame = pd.read_csv(io.BytesIO(content), header=None, encoding_errors="replace")
    else:
        raise ValueError("Upload an NSE/BSE CSV, Excel, XML/XBRL or ZIP shareholding filing")
    records = []
    for _, row in frame.iterrows():
        cells = [str(x).strip() for x in row.tolist() if str(x).strip() and str(x).lower() != "nan"]
        if not cells: continue
        label_parts = []
        for cell in cells:
            try:
                float(str(cell).replace(",", "").replace("%", "").strip())
            except Exception:
                label_parts.append(cell)
        label = " ".join(label_parts) or cells[0]
        pct = _numeric_percent(cells)
        if pct is not None:
            records.append({"category": label[:240], "percentage": pct})
    if not records: raise ValueError("No percentage rows detected. Export the detailed shareholding table as CSV/XLSX from NSE/BSE.")
    normalized = [(_norm(r["category"]), r["percentage"]) for r in records]
    def sum_match(patterns):
        found = [v for label, v in normalized if any(re.search(p, label) for p in patterns)]
        return round(sum(found), 4) if found else None
    promoter = sum_match([r"promoter.*promoter group", r"promoter group"])
    fpi = sum_match([r"^foreign portfolio investors? category i$", r"^foreign portfolio investors? category ii$", r"^foreign institutional investors?$", r"^foreign venture capital investors?$"])
    mf = sum_match([r"^mutual funds?$"])
    banks = sum_match([r"^banks?$", r"^financial institutions?$"])
    insurance = sum_match([r"^insurance companies?$"])
    aif = sum_match([r"^alternative investment funds?$", r"^aifs?$"])
    provident = sum_match([r"^provident funds?$", r"^pension funds?$"])
    dii_parts = [x for x in [mf, banks, insurance, aif, provident] if x is not None]
    dii = round(sum(dii_parts), 4) if dii_parts else None
    quarter_match = re.search(r"(\d{4})[-_ ]?(Q[1-4]|[1-4]Q)", filename.upper())
    period = quarter_match.group(0) if quarter_match else filename
    return {"period": period, "promoters_pct": promoter, "dii_pct": dii, "fii_pct": fpi,
            "mutual_funds_pct": mf,
            "dii_components": {"mutual_funds": mf, "banks_financial_institutions": banks,
                               "insurance": insurance, "AIF": aif, "provident_pension": provident},
            "rows": records[:200], "source_file": filename,
            "source": "User-uploaded NSE/BSE shareholding filing export",
            "note": "DII/FII aggregation uses only explicitly matched category rows. Review source rows and category mapping before relying on totals."}


def add_shareholding_upload(symbol, filename, content):
    parsed = parse_shareholding_file(filename, content)
    key = _ticker_key(symbol)
    if persistence_enabled():
        save_filing(key, parsed)
    with _lock:
        existing = _uploaded_shareholding[key]
        existing = [x for x in existing if x.get("source_file") != filename]
        existing.append(parsed)
        _uploaded_shareholding[key] = existing[-12:]
    return parsed


def get_uploaded_shareholding(symbol):
    rows = None
    if persistence_enabled():
        try: rows = load_filings(_ticker_key(symbol))
        except Exception: rows = None
    if not rows:
        with _lock: rows = list(_uploaded_shareholding.get(_ticker_key(symbol), []))
    if not rows: return None
    latest = rows[-1]
    history = [{"period": x["period"], "promoters_pct": x["promoters_pct"],
                "dii_pct": x["dii_pct"], "fii_pct": x["fii_pct"],
                "mutual_funds_pct": x["mutual_funds_pct"]} for x in rows]
    return {**latest, "history": history}
