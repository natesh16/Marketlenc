"""PDF export for completed MarketLens research reports."""
from io import BytesIO
from datetime import datetime, timezone
from xml.sax.saxutils import escape
import os
import re
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import reportlab
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether

# Register an embedded TrueType font so the PDF does not depend on the
# limited built-in Helvetica glyph set. DejaVu is preferred when available;
# ReportLab's bundled Vera is a portable fallback. Unsupported punctuation
# is normalized below, so missing-glyph squares are avoided on every host.
def _register_pdf_fonts():
    font_dir = os.path.join(os.path.dirname(reportlab.__file__), "fonts")
    candidates = [
        ("DejaVuSans", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
         "DejaVuSans-Bold", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        ("Vera", os.path.join(font_dir, "Vera.ttf"),
         "Vera-Bold", os.path.join(font_dir, "VeraBd.ttf")),
    ]
    for regular_name, regular_path, bold_name, bold_path in candidates:
        if os.path.isfile(regular_path) and os.path.isfile(bold_path):
            if regular_name not in pdfmetrics.getRegisteredFontNames():
                pdfmetrics.registerFont(TTFont(regular_name, regular_path))
            if bold_name not in pdfmetrics.getRegisteredFontNames():
                pdfmetrics.registerFont(TTFont(bold_name, bold_path))
            pdfmetrics.registerFontFamily(regular_name, normal=regular_name,
                                         bold=bold_name, italic=regular_name,
                                         boldItalic=bold_name)
            return regular_name, bold_name
    raise RuntimeError("No supported TrueType font found for PDF export.")


def _normalize_pdf_text(value):
    """Normalize punctuation/currency that commonly renders as black squares."""
    text = _display(value)
    replacements = {
        "\u2010": "-", "\u2011": "-", "\u2012": "-",
        "\u2013": "-", "\u2014": "-", "\u2212": "-",
        "\u00a0": " ", "\u202f": " ", "\u2007": " ",
        "\u2022": "-", "\u25cf": "-", "\u00b7": "-", "\u20b9": "INR ",
        "\u20a8": "INR ", "\u2026": "...", "\u00d7": "x",
        "\u2264": "<=", "\u2265": ">=", "\u2248": "~",
    }
    for old, new in replacements.items():
        text = text.replace(old, new)
    # Remove remaining control/format characters, but preserve line breaks.
    text = "".join(ch if ch in "\n\t" or ord(ch) >= 32 else " " for ch in text)
    return text


def _display(value):
    if value is None: return "Not available"
    if isinstance(value, (dict, list)): return str(value)
    return str(value)


def _para(value, style):
    return Paragraph(escape(_normalize_pdf_text(value)).replace("\n", "<br/>"), style)

def _table(rows, styles, widths=None):
    cooked = [[_para(c, styles["SmallCell"]) for c in row] for row in rows]
    if widths is None and rows and rows[0]:
        widths = [180*mm/len(rows[0])] * len(rows[0])
    t = Table(cooked, colWidths=widths, repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND",(0,0),(-1,0),colors.HexColor("#eaf0f8")),
        ("TEXTCOLOR",(0,0),(-1,0),colors.HexColor("#14243a")),
        ("FONTNAME",(0,0),(-1,0),_PDF_BOLD_FONT),
        ("FONTNAME",(0,1),(-1,-1),_PDF_FONT),
        ("GRID",(0,0),(-1,-1),0.35,colors.HexColor("#d5dce5")),
        ("VALIGN",(0,0),(-1,-1),"TOP"),
        ("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#f8fafc")]),
        ("LEFTPADDING",(0,0),(-1,-1),5),("RIGHTPADDING",(0,0),(-1,-1),5),
        ("TOPPADDING",(0,0),(-1,-1),5),("BOTTOMPADDING",(0,0),(-1,-1),5),
    ]))
    return t

def build_research_pdf(data):
    if not isinstance(data, dict) or not data.get("symbol"):
        raise ValueError("A completed MarketLens research result is required.")
    output = BytesIO()
    doc = SimpleDocTemplate(output, pagesize=A4, rightMargin=15*mm, leftMargin=15*mm,
        topMargin=16*mm, bottomMargin=16*mm, title=f"MarketLens Research - {data.get('symbol')}",
        author="MarketLens")
    global _PDF_FONT, _PDF_BOLD_FONT
    _PDF_FONT, _PDF_BOLD_FONT = _register_pdf_fonts()
    styles = getSampleStyleSheet()
    styles["Normal"].fontName = _PDF_FONT
    styles["BodyText"].fontName = _PDF_FONT
    styles["Title"].fontName = _PDF_BOLD_FONT
    styles["Heading1"].fontName = _PDF_BOLD_FONT
    styles["Heading2"].fontName = _PDF_BOLD_FONT
    styles["Heading3"].fontName = _PDF_BOLD_FONT
    styles["Heading4"].fontName = _PDF_BOLD_FONT
    styles["Italic"].fontName = _PDF_FONT
    styles.add(ParagraphStyle(name="SmallCell", parent=styles["BodyText"], fontName=_PDF_FONT,
        fontSize=7.2, leading=9, wordWrap="CJK"))
    styles.add(ParagraphStyle(name="Section", parent=styles["Heading2"], fontName=_PDF_BOLD_FONT, textColor=colors.HexColor("#17365d"),
        spaceBefore=12, spaceAfter=6))
    styles.add(ParagraphStyle(name="Sub", parent=styles["Heading3"], fontName=_PDF_BOLD_FONT, spaceBefore=8, spaceAfter=4))
    story=[]
    company=data.get("company") or {}; market=data.get("market") or {}; f=data.get("fundamentals") or {}
    agents=data.get("agents") or {}; share=data.get("shareholding") or {}; tech=data.get("technicals") or {}
    story += [Paragraph("MARKETLENS", styles["Title"]),
        Paragraph("Indian Equity Research Report", styles["Heading2"]),
        Paragraph(escape(_normalize_pdf_text(f"{data.get('symbol')} - {company.get('name') or 'Company name unavailable'}")), styles["Heading1"]),
        Paragraph(f"Generated: {datetime.now(timezone.utc).strftime('%d %b %Y %H:%M UTC')}", styles["Normal"]),
        Spacer(1,8)]
    story.append(Paragraph("Company & market snapshot",styles["Section"]))
    story.append(_table([["Metric","Value"],["Sector",company.get("sector")],["Industry",company.get("industry")],
        ["Stock category",company.get("stock_type")],["Market cap",company.get("market_cap")],
        ["Last price",market.get("price")],["Day change %",market.get("change_pct")],
        ["Stock P/E",f.get("pe")],["Industry P/E",f.get("industry_pe")],["NSE sector-index P/E",f.get("sector_index_pe")]],styles,[55*mm,125*mm]))
    story.append(Paragraph("Fundamental metrics",styles["Section"]))
    metrics=[["Metric","Value"]]
    for key in ["roe_pct","roce_pct","debt_to_equity","debt","net_debt","short_term_debt","long_term_debt",
                "interest_expense","basic_eps","diluted_eps","total_assets","current_liabilities","equity",
                "operating_cash_flow","free_cash_flow"]:
        metrics.append([key.replace("_"," ").title(),f.get(key)])
    div=f.get("dividends") or {}
    metrics += [["Dividend yield TTM %",div.get("trailing_12m_yield_pct")],["Dividend/share TTM",div.get("trailing_12m_per_share")]]
    story.append(_table(metrics,styles,[90*mm,90*mm]))
    for title,key,headers in [
        ("Three-year profit & loss","three_year_pnl",["Period","Revenue","Cost of revenue","Gross profit","EBIT","Interest","PBT","Tax","Net income","Basic EPS","Diluted EPS"]),
        ("Quarterly financial results","quarterly_results",["Period","Revenue","Gross profit","EBIT","Interest","PBT","Tax","Net income","Basic EPS","Diluted EPS","Operating cash flow"])]:
        rows=[headers]
        for x in f.get(key,[]) or []:
            if key=="three_year_pnl":
                rows.append([x.get(k) for k in ["period","revenue","cost_of_revenue","gross_profit","operating_income_ebit","interest_expense","profit_before_tax","tax_expense","net_income","basic_eps_reported","diluted_eps_reported"]])
            else:
                rows.append([x.get(k) for k in ["period","revenue","gross_profit","operating_income_ebit","interest_expense","profit_before_tax","tax_expense","net_income","basic_eps","diluted_eps","operating_cash_flow"]])
        story.append(Paragraph(title,styles["Section"]))
        story.append(_table(rows,styles))
    story.append(Paragraph("Shareholding pattern & quarterly history",styles["Section"]))
    rows=[["Category","Holding %"],["Promoter (explicitly reported)",share.get("promoters_pct")],
          ["DII — domestic institutions",share.get("dii_pct")],
          ["FPI Category I",share.get("fpi_category_i_pct")],
          ["FPI Category II",share.get("fpi_category_ii_pct")],
          ["FII / FPI (Category I + II)",share.get("fii_pct")],
          ["Foreign institutions including FDI",share.get("foreign_institutions_including_fdi_pct")],
          ["FDI (separate from FPI)",share.get("foreign_direct_investment_pct")],
          ["Mutual funds / UTI",share.get("mutual_funds_pct")],
          ["Insurance companies",share.get("insurance_companies_pct")],
          ["Total institutional",share.get("institutions_pct")]]
    story.append(_table(rows,styles,[90*mm,90*mm]))
    official=share.get("official_filing") or {}
    if official:
        story.append(Paragraph("Uploaded exchange filing evidence",styles["Sub"]))
        story.append(_table([["Field","Value"],["Company",official.get("company_name")],
            ["BSE symbol",official.get("symbol")],["BSE scrip code",official.get("bse_scrip_code")],
            ["ISIN",official.get("isin")],["Reporting date",official.get("report_date")],
            ["Source file",official.get("source_file")],["Interpretation note",official.get("note")]],styles,[55*mm,125*mm]))
        cat_rows=[["Detailed category","Holding %","Shares"]]
        for item in (official.get("categories") or {}).values():
            cat_rows.append([item.get("label"),item.get("percentage"),item.get("shares")])
        if len(cat_rows)>1:
            story.append(_table(cat_rows,styles,[80*mm,45*mm,55*mm]))
    history=[["Period","Promoter %","DII %","FII %","Mutual funds %"]]
    for x in share.get("history",[]) or []:
        history.append([x.get(k) for k in ["period","promoters_pct","dii_pct","fii_pct","mutual_funds_pct"]])
    story.append(_table(history,styles))
    story.append(Paragraph("Technical indicators",styles["Section"]))
    story.append(_table([["Indicator","Value"],["RSI 14",tech.get("rsi14")],
        ["MACD",tech.get("macd")],["Moving averages",tech.get("moving_averages")]],styles,[55*mm,125*mm]))
    for title,key in [("Chief research summary","synthesis"),("Fundamental analysis","fundamental"),
                      ("Technical analysis","technical"),("News & sentiment","news"),("Risk analysis","risk")]:
        obj=agents.get(key) or {}
        story.append(Paragraph(title,styles["Section"]))
        story.append(_para(obj.get("summary","Analysis unavailable"),styles["BodyText"]))
        for label in ["positives","concerns"]:
            vals=obj.get(label) or []
            if vals:
                story.append(Paragraph(label.title(),styles["Heading4"]))
                for item in vals[:12]: story.append(Paragraph("- "+escape(_normalize_pdf_text(item)),styles["BodyText"]))
    story.append(Paragraph("News headlines",styles["Section"]))
    for item in (data.get("news") or [])[:20]:
        story.append(Paragraph("- "+escape(_normalize_pdf_text(item.get("title") if isinstance(item,dict) else item)),styles["BodyText"]))
    filings=data.get("official_financial_filings") or []
    story.append(Paragraph("Official XBRL filing evidence",styles["Section"]))
    if not filings: story.append(Paragraph("No official XBRL filings uploaded for this symbol.",styles["BodyText"]))
    else:
        rows=[["Source file","Period end","Context","Metric","Value","Unit","Original concept"]]
        for filing in filings:
            for period in filing.get("periods",[]):
                for metric,item in (period.get("metrics") or {}).items():
                    rows.append([filing.get("source_file"),period.get("period_end"),period.get("context_id"),
                        metric,item.get("value"),item.get("unit"),item.get("concept")])
                    if len(rows)>=301: break
                if len(rows)>=301: break
            if len(rows)>=301: break
        story.append(_table(rows,styles))
        for filing in filings:
            story.append(Paragraph(f"SHA-256: {escape(str(filing.get('source_hash_sha256','')))}",styles["SmallCell"]))
    story.append(Paragraph("Free data-source coverage",styles["Section"]))
    source_rows=[["Source","Coverage","Cost","Status"]]
    for source in data.get("source_registry",[]) or []:
        source_rows.append([source.get("name"),source.get("category"),source.get("cost"),source.get("status")])
    if len(source_rows)>1: story.append(_table(source_rows,styles))
    provider_evidence=data.get("provider_evidence") or {}
    if provider_evidence:
        story.append(Paragraph("Optional provider status",styles["Sub"]))
        story.append(_table([["Provider","Status"],
            ["Fincrux",(provider_evidence.get("fincrux") or {}).get("status")],
            ["Stoxim",(provider_evidence.get("stoxim") or {}).get("status")]],styles,[55*mm,125*mm]))
    story.append(Paragraph("Data quality & source notes",styles["Section"]))
    quality=data.get("data_quality") or {}
    for gap in quality.get("known_gaps",[]) or []:
        story.append(Paragraph("- "+escape(_normalize_pdf_text(gap)),styles["BodyText"]))
    story.append(Spacer(1,8))
    story.append(Paragraph(escape(_normalize_pdf_text(data.get("disclaimer") or "AI-generated research support, not investment advice.")),styles["Italic"]))
    def footer(canvas, document):
        canvas.saveState()
        canvas.setFont(_PDF_FONT,7)
        canvas.setFillColor(colors.grey)
        canvas.drawString(15*mm,8*mm,"MarketLens · Verify figures against original exchange filings")
        canvas.drawRightString(A4[0]-15*mm,8*mm,f"Page {document.page}")
        canvas.restoreState()
    doc.build(story,onFirstPage=footer,onLaterPages=footer)
    output.seek(0)
    return output
