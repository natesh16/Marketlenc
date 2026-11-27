def run(pack, ask):
    # Keep the AI evidence bounded. The complete parsed filing remains available
    # to the dashboard/API; the agent receives mapped facts plus provenance only.
    ai_filings = []
    for filing in (pack.get("official_financial_filings") or [])[-6:]:
        ai_filings.append({
            "source_file": filing.get("source_file"),
            "source_hash_sha256": filing.get("source_hash_sha256"),
            "basis_requested": filing.get("basis_requested"),
            "facts_count": filing.get("facts_count"),
            "periods": [{
                "period_end": period.get("period_end"),
                "period_type": period.get("period_type"),
                "context_id": period.get("context_id"),
                "dimensions": period.get("dimensions", []),
                "metrics": period.get("metrics", {})
            } for period in (filing.get("periods") or [])[-12:]]
        })
    return ask(
      "Fundamental & Shareholding Research Agent",
      """Analyze sector and industry positioning; company size and AMFI classification status; promoter, DII, FII and mutual-fund shareholding and quarter-on-quarter percentage-point changes; annual and quarterly P&L trends; revenue, net-profit and EPS momentum; dividend history, trailing yield and payout context; basic and diluted EPS; stock P/E versus industry P/E; ROE, ROCE; debt, cash, interest expense and leverage.
      Use only supplied evidence. Treat additional_provider_evidence from optional free data providers as corroborating raw evidence; cite provider name and its reported update timestamp if present. Do not merge provider figures into canonical tables unless units, periods and accounting basis clearly match. Treat official_financial_filings as source evidence, not as a fully reconciled financial statement. Do not combine facts across contexts, dimensions, standalone/consolidated bases or different period types. Identify concept names and period-end dates when citing imported XBRL evidence. Explain missing fields as unavailable, never estimate or hallucinate them. Distinguish reported EPS from calculated EPS. Mention that formula calculations use net income less preferred dividends divided by respective weighted-average shares. Compare stock P/E and industry P/E only when both are available and on compatible dates. Distinguish calendar-year dividend totals from financial-year results. Treat trailing dividend yield as provider-derived and verify corporate actions against NSE/BSE. Interpret shareholder changes as percentage-point changes, not percentage growth. For uploaded BSE shareholding-pattern XBRL, use the normalized shareholding fields as percentages (the parser converts taxonomy ratios such as 0.1702 into 17.02%). Use DII from the explicit InstitutionsDomestic total and FII/FPI from Category I plus Category II only. Keep FDI separate from FPI and do not add nested child categories to parent totals. If promoters_pct is null, state that promoter holding was not identified in this filing rather than deriving it. Assess debt maturity, interest burden and cash position only from supplied fields.""",
      {"company": pack["company"], "fundamentals": pack["fundamentals"],
       "official_financial_filings": ai_filings,
       "additional_provider_evidence": pack.get("provider_evidence", {}),
       "shareholding": pack["shareholding"], "quarterly_results": pack["fundamentals"].get("quarterly_results", []),
       "dividends": pack["fundamentals"].get("dividends", {}), "official_sources": pack.get("official_sources", {}), "data_quality": pack["data_quality"]})
