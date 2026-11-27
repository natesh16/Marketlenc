"""NSE/BSE XBRL instance ingestion with explicit context and provenance.

This parser intentionally does not pretend every issuer uses identical taxonomy tags.
It preserves unmapped facts and context dimensions so analysts can audit the source.
"""
from __future__ import annotations
import io, os, re, zipfile, hashlib
from datetime import date
from xml.etree import ElementTree as ET

MAX_XML_BYTES = 20 * 1024 * 1024
MAX_ZIP_MEMBERS = 40

# Local-name patterns across common Ind-AS / NSE taxonomy concepts.
CONCEPT_MAP = {
    "revenue_from_operations": [r"revenuefromoperations", r"revenuefromcontractswithcustomers", r"revenue$"],
    "other_income": [r"otherincome"],
    "total_income": [r"totalincome"],
    "cost_of_materials_consumed": [r"costofmaterialsconsumed"],
    "purchases_of_stock_in_trade": [r"purchasesofstockintrade"],
    "changes_in_inventories": [r"changesininventories"],
    "employee_benefit_expense": [r"employeebenefitexpense"],
    "finance_costs": [r"financecosts", r"interestexpense"],
    "depreciation_amortisation": [r"depreciationdepletionandamortisationexpense", r"depreciationandamortisationexpense"],
    "other_expenses": [r"otherexpenses"],
    "profit_before_tax": [r"profitlossbeforetax", r"profitbeforetax"],
    "tax_expense": [r"incometaxexpense", r"taxexpense"],
    "profit_after_tax": [r"profitloss$", r"profitaftertax", r"profitlossfortheperiod"],
    "basic_eps": [r"earningspersharebasic", r"basicearningspershare"],
    "diluted_eps": [r"earningspersharediluted", r"dilutedearningspershare"],
    "total_assets": [r"assets$"],
    "total_equity": [r"totalequity", r"equityattributabletoowners"],
    "equity_share_capital": [r"equitysharecapital"],
    "other_equity": [r"otherequity"],
    "non_current_borrowings": [r"noncurrentborrowings", r"longtermborrowings"],
    "current_borrowings": [r"currentborrowings", r"shorttermborrowings"],
    "trade_payables": [r"tradepayables"],
    "current_liabilities": [r"currentliabilities"],
    "cash_and_cash_equivalents": [r"cashandcashequivalents"],
    "operating_cash_flow": [r"cashflowsfromusedinoperatingactivities", r"netcashfromoperatingactivities"],
    "investing_cash_flow": [r"cashflowsfromusedininvestingactivities", r"netcashfrominvestingactivities"],
    "financing_cash_flow": [r"cashflowsfromusedinfinancingactivities", r"netcashfromfinancingactivities"],
    "dividend_per_share": [r"dividendpershare"],
}
COMPILED = [(key, [re.compile(p) for p in pats]) for key, pats in CONCEPT_MAP.items()]

def _local(tag):
    return tag.rsplit("}", 1)[-1].split(":")[-1]

def _safe_xml(data):
    if len(data) > MAX_XML_BYTES:
        raise ValueError("XBRL XML exceeds the 20 MB safety limit.")
    # Reject DTD/entity declarations to avoid XML entity expansion.
    head = data[:4096].lower()
    if b"<!doctype" in head or b"<!entity" in head:
        raise ValueError("DTD/entity declarations are not accepted.")
    return ET.fromstring(data)

def _xml_candidates(filename, payload):
    if filename.lower().endswith(".zip") or payload[:4] == b"PK\x03\x04":
        with zipfile.ZipFile(io.BytesIO(payload)) as zf:
            names = [n for n in zf.namelist() if n.lower().endswith((".xml", ".xbrl")) and not n.endswith("/")]
            if len(names) > MAX_ZIP_MEMBERS:
                raise ValueError("ZIP contains too many XML files.")
            # Prefer instance documents; taxonomy schema/linkbases are not instance files.
            preferred = [n for n in names if not any(x in n.lower() for x in ("_pre.xml", "_cal.xml", "_def.xml", "_lab.xml", ".xsd"))]
            chosen = preferred or names
            if not chosen:
                raise ValueError("No XBRL instance XML found inside ZIP.")
            total_uncompressed = 0
            for name in chosen:
                info = zf.getinfo(name)
                if info.file_size > MAX_XML_BYTES:
                    raise ValueError(f"{name}: uncompressed XML exceeds the 20 MB safety limit.")
                total_uncompressed += info.file_size
                if total_uncompressed > 30 * 1024 * 1024:
                    raise ValueError("ZIP expands beyond the 30 MB aggregate safety limit.")
                yield name, zf.read(name)
    else:
        yield filename, payload

def _period(context):
    instant = None; start = None; end = None; dimensions = []
    for child in context.iter():
        name = _local(child.tag).lower()
        if name == "instant": instant = (child.text or "").strip()
        elif name == "startdate": start = (child.text or "").strip()
        elif name == "enddate": end = (child.text or "").strip()
        elif name in ("explicitmember", "typedmember"):
            dimensions.append({"dimension": child.attrib.get("dimension"), "member": (child.text or "").strip()})
    return {"start": start, "end": end, "instant": instant, "dimensions": dimensions,
            "period_end": instant or end, "period_type": "instant" if instant else ("duration" if start and end else "unknown")}

def _metric(local_name):
    normalized = re.sub(r"[^a-z0-9]", "", local_name.lower())
    for key, patterns in COMPILED:
        if any(p.search(normalized) for p in patterns):
            return key
    return None

def parse_xbrl_file(filename, payload, symbol, basis="unspecified"):
    parsed_files = []
    for inner_name, xml_bytes in _xml_candidates(filename, payload):
        root = _safe_xml(xml_bytes)
        contexts = {}
        units = {}
        for node in root.iter():
            kind = _local(node.tag).lower()
            if kind == "context":
                contexts[node.attrib.get("id", "")] = _period(node)
            elif kind == "unit":
                units[node.attrib.get("id", "")] = "".join((x.text or "") for x in node.iter() if _local(x.tag).lower() in ("measure", "unit"))
        facts = []
        for node in root.iter():
            context_ref = node.attrib.get("contextRef")
            if not context_ref or context_ref not in contexts:
                continue
            value_text = (node.text or "").strip()
            if not value_text:
                continue
            try:
                value = float(value_text.replace(",", ""))
            except Exception:
                continue
            scale = node.attrib.get("scale")
            if scale:
                try: value *= 10 ** int(scale)
                except Exception: pass
            local = _local(node.tag)
            metric = _metric(local)
            facts.append({
                "concept": local, "metric": metric, "value": value,
                "unit": units.get(node.attrib.get("unitRef"), node.attrib.get("unitRef")),
                "context_id": context_ref, "context": contexts[context_ref],
                "decimals": node.attrib.get("decimals"), "precision": node.attrib.get("precision"),
            })
        if not facts:
            raise ValueError(f"{inner_name}: no numeric XBRL facts with valid contexts were found.")
        # Retain all facts, but build a convenient period/context index. Never merge different contexts.
        grouped = {}
        for fact in facts:
            c = fact["context"]
            key = (c.get("period_end"), c.get("period_type"), fact["context_id"])
            if key not in grouped:
                grouped[key] = {"period_end": key[0], "period_type": key[1], "context_id": key[2],
                                "period_start": c.get("start"), "dimensions": c.get("dimensions", []),
                                "metrics": {}, "unmapped_facts": []}
            target = grouped[key]
            if fact["metric"]:
                target["metrics"][fact["metric"]] = {"value": fact["value"], "unit": fact["unit"],
                    "concept": fact["concept"], "decimals": fact["decimals"]}
            else:
                target["unmapped_facts"].append({"concept": fact["concept"], "value": fact["value"], "unit": fact["unit"]})
        for row in grouped.values():
            m = row["metrics"]
            # Derived subtotals only where all required inputs exist; never substitute missing data.
            if "revenue_from_operations" in m and "other_income" in m:
                row["derived_total_income"] = m["revenue_from_operations"]["value"] + m["other_income"]["value"]
        raw_hash = hashlib.sha256(xml_bytes).hexdigest()
        parsed_files.append({
            "ticker": symbol.strip().upper(), "source_file": filename, "source_member": inner_name,
            "source_hash_sha256": raw_hash, "source_type": "XBRL instance",
            "exchange": "NSE/BSE user-supplied filing", "basis_requested": basis,
            "facts_count": len(facts), "mapped_facts_count": sum(1 for f in facts if f["metric"]),
            "unmapped_facts_count": sum(1 for f in facts if not f["metric"]),
            "periods": sorted(grouped.values(), key=lambda x: (x.get("period_end") or "", x.get("context_id") or "")),
            "parser_version": "12.0.1",
            "verification_note": "Preserved XBRL context/dimensions and source hash. Confirm taxonomy labels, unit scale, standalone/consolidated basis and filing revision against the exchange source."
        })
    return parsed_files
