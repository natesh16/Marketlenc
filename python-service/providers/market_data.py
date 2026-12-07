import copy, os, math, re, threading, time
import requests
import yfinance as yf
import pandas as pd
from providers.india_official import get_amfi_classification, get_sector_index_pe, get_uploaded_shareholding
from providers.persistence import load_financial_filings
from providers.free_research_sources import fetch_free_research_sources
from providers.market_clock import market_state, now_utc

_PACK_LOCK = threading.Lock()
_PACK_CACHE = {}


def _pack_ttl_seconds():
    if market_state() == "OPEN":
        return max(30, int(os.getenv("PACK_TTL_OPEN_SECONDS", "120")))
    return max(60, int(os.getenv("PACK_TTL_CLOSED_SECONDS", "900")))

def num(v):
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except Exception:
        return None

def first_value(df, names, col=0):
    if df is None or df.empty:
        return None
    for name in names:
        if name in df.index:
            vals = df.loc[name].tolist()
            if len(vals) > col and num(vals[col]) is not None:
                return num(vals[col])
    return None

def row_series(df, names, periods=3):
    if df is None or df.empty:
        return []
    for name in names:
        if name in df.index:
            out = []
            for date, value in list(df.loc[name].items())[:periods]:
                out.append({"period": str(date.date()) if hasattr(date, "date") else str(date),
                            "value": num(value)})
            return out
    return []

def value_at(df, names, date):
    if df is None or df.empty:
        return None
    for name in names:
        if name in df.index:
            try:
                return num(df.loc[name, date])
            except Exception:
                pass
    return None

def _yahoo_pct(value):
    n = num(value)
    if n is None:
        return None
    if 0 <= n <= 1.0:
        return round(n * 100.0, 2)
    if 0 <= n <= 100.0:
        return round(n, 2)
    return None


def get_holders(t):
    result = {"promoters_pct": None, "insiders_pct": None, "institutions_pct": None,
              "mutual_funds_pct": None, "dii_pct": None, "fii_pct": None,
              "public_pct": None, "institutions_count": None,
              "major_holders": [], "institutional_holders": [], "mutual_fund_holders": [],
              "history": [], "source": "Yahoo Finance holder endpoints (availability varies)"}
    try:
        info = t.get_info() or {}
        result["promoters_pct"] = _yahoo_pct(info.get("heldPercentInsiders"))
        result["insiders_pct"] = result["promoters_pct"]
        result["institutions_pct"] = _yahoo_pct(info.get("heldPercentInstitutions"))
    except Exception:
        info = {}
    for key, attr in [("major_holders", "major_holders"), ("institutional_holders", "institutional_holders"),
                      ("mutual_fund_holders", "mutualfund_holders")]:
        try:
            df = getattr(t, attr)
            if df is not None and not df.empty:
                if key == "major_holders":
                    try:
                        val_col = df["Value"] if "Value" in df.columns else df.iloc[:, 0]
                        if result["promoters_pct"] is None and "insidersPercentHeld" in val_col.index:
                            result["promoters_pct"] = _yahoo_pct(val_col.loc["insidersPercentHeld"])
                            result["insiders_pct"] = result["promoters_pct"]
                        if result["institutions_pct"] is None and "institutionsPercentHeld" in val_col.index:
                            result["institutions_pct"] = _yahoo_pct(val_col.loc["institutionsPercentHeld"])
                        if "institutionsCount" in val_col.index:
                            cnt = num(val_col.loc["institutionsCount"])
                            if cnt is not None:
                                result["institutions_count"] = int(cnt)
                    except Exception:
                        pass
                    result[key] = df.reset_index().where(pd.notnull(df.reset_index()), None).to_dict(orient="records")
                else:
                    result[key] = df.head(15).where(pd.notnull(df), None).to_dict(orient="records")
        except Exception:
            pass
    if result["promoters_pct"] is not None and result["institutions_pct"] is not None:
        total = result["promoters_pct"] + result["institutions_pct"]
        if total <= 100.5:
            result["public_pct"] = round(max(0.0, 100.0 - total), 2)
    # Yahoo's public holder endpoint does not consistently expose Indian DII/FII or promoter splits.
    # Never derive DII/FII by subtracting unrelated holder categories.
    return result

def _fetch_market_pack_uncached(symbol):
    ticker = symbol.strip().upper()
    if not ticker.endswith((".NS", ".BO")):
        ticker += ".NS"
    t = yf.Ticker(ticker)
    hist = t.history(period="1y", auto_adjust=False)
    if hist is None or hist.empty:
        raise ValueError("No market data returned. Check the NSE/BSE ticker and data provider.")
    try:
        annual_price_history = t.history(period="5y", interval="1d", auto_adjust=False)
    except Exception:
        annual_price_history = None
    try: info = t.get_info() or {}
    except Exception: info = {}
    info_shares_outstanding = num(info.get("sharesOutstanding"))
    income = t.financials
    balance = t.balance_sheet
    cash = t.cashflow
    try: quarterly_income = t.quarterly_financials
    except Exception: quarterly_income = None
    try: quarterly_balance = t.quarterly_balance_sheet
    except Exception: quarterly_balance = None
    try: quarterly_cash = t.quarterly_cashflow
    except Exception: quarterly_cash = None
    dates = list(income.columns[:5]) if income is not None and not income.empty else []
    price = num(hist["Close"].dropna().iloc[-1])
    close = hist["Close"].dropna()
    prev = num(close.iloc[-2]) if len(close) > 1 else None
    market_cap = num(info.get("marketCap"))
    # AMFI large/mid/small-cap classification is rank-based (top 100, 101-250, 251+).
    # Market cap alone cannot reliably establish the official rank.
    company = {
        "name": info.get("longName") or info.get("shortName") or ticker,
        "sector": info.get("sector"), "industry": info.get("industry"),
        "market_cap": market_cap, "market_cap_currency": info.get("currency", "INR"),
        "stock_type": "Unverified — official AMFI rank data required",
        "stock_type_basis": "AMFI/SEBI classification is based on full-market-cap ranking, not a universal fixed rupee threshold."
    }
    amfi = get_amfi_classification(company["name"], ticker)
    company["stock_type"] = amfi.get("category") or "Not available from latest AMFI list"
    company["amfi_classification"] = amfi
    sector_benchmark = get_sector_index_pe(company.get("sector"), company.get("industry"))
    # Statements, oldest-to-newest in presentation while preserving provider's annual columns.
    pnl = []
    for dt in dates:
        revenue = value_at(income, ["Total Revenue", "Operating Revenue"], dt)
        cost_revenue = value_at(income, ["Cost Of Revenue"], dt)
        gross_profit = value_at(income, ["Gross Profit"], dt)
        operating_income = value_at(income, ["Operating Income", "EBIT"], dt)
        ebit = value_at(income, ["EBIT", "Operating Income"], dt)
        interest = value_at(income, ["Interest Expense", "Interest And Debt Expense"], dt)
        pretax = value_at(income, ["Pretax Income", "Income Before Tax"], dt)
        tax = value_at(income, ["Tax Provision"], dt)
        net_income = value_at(income, ["Net Income", "Net Income Common Stockholders"], dt)
        basic_eps = value_at(income, ["Basic EPS"], dt)
        diluted_eps = value_at(income, ["Diluted EPS"], dt)
        basic_shares = value_at(income, ["Basic Average Shares"], dt)
        diluted_shares = value_at(income, ["Diluted Average Shares"], dt)
        pnl.append({
            "period": str(dt.date()) if hasattr(dt, "date") else str(dt),
            "revenue": revenue, "cost_of_revenue": cost_revenue, "gross_profit": gross_profit,
            "operating_income_ebit": operating_income, "ebit": ebit,
            "interest_expense": interest, "profit_before_tax": pretax,
            "tax_expense": tax, "net_income": net_income,
            "basic_eps_reported": basic_eps, "diluted_eps_reported": diluted_eps,
            "weighted_avg_basic_shares": basic_shares, "weighted_avg_diluted_shares": diluted_shares
        })
    balance_dates = list(balance.columns[:5]) if balance is not None and not balance.empty else []
    annual_balance_sheet = []
    for dt in balance_dates:
        annual_balance_sheet.append({
            "period": str(dt.date()) if hasattr(dt, "date") else str(dt),
            "cash_and_equivalents": value_at(balance, ["Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"], dt),
            "current_assets": value_at(balance, ["Current Assets"], dt),
            "total_assets": value_at(balance, ["Total Assets"], dt),
            "current_liabilities": value_at(balance, ["Current Liabilities"], dt),
            "total_liabilities": value_at(balance, ["Total Liabilities Net Minority Interest", "Total Liabilities"], dt),
            "current_debt": value_at(balance, ["Current Debt", "Current Debt And Capital Lease Obligation"], dt),
            "long_term_debt": value_at(balance, ["Long Term Debt", "Long Term Debt And Capital Lease Obligation"], dt),
            "total_debt": value_at(balance, ["Total Debt", "Long Term Debt"], dt),
            "ordinary_shares_outstanding": value_at(balance, ["Ordinary Shares Number", "Share Issued", "Common Stock Shares Outstanding"], dt),
            "net_worth": value_at(balance, ["Stockholders Equity", "Total Equity Gross Minority Interest"], dt),
        })
        if annual_balance_sheet[-1]["net_worth"] is None:
            assets = annual_balance_sheet[-1]["total_assets"]
            liabilities = value_at(balance, ["Total Liabilities Net Minority Interest", "Total Liabilities"], dt)
            if assets is not None and liabilities is not None:
                annual_balance_sheet[-1]["net_worth"] = assets - liabilities
                annual_balance_sheet[-1]["net_worth_source"] = "Derived: total assets minus total liabilities"
    # Add period-specific derived ratios using the last available close on/before
    # each report date. The source may return fewer than five fiscal years.
    annual_balance_by_period = {row["period"]: row for row in annual_balance_sheet}
    for index, row in enumerate(pnl):
        bs = annual_balance_by_period.get(row["period"], {})
        net_worth = bs.get("net_worth")
        prior_bs = next((candidate for candidate in annual_balance_sheet if candidate.get("period", "") < row["period"]), None)
        prior_net_worth = prior_bs.get("net_worth") if prior_bs else None
        eps = row.get("basic_eps_reported")
        if eps is None and row.get("net_income") is not None and row.get("weighted_avg_basic_shares"):
            eps = row["net_income"] / row["weighted_avg_basic_shares"]
        period_price = None
        if annual_price_history is not None and not annual_price_history.empty:
            try:
                period_end = pd.Timestamp(row["period"])
                price_index = annual_price_history.index
                if getattr(price_index, "tz", None) is not None:
                    price_index = price_index.tz_localize(None)
                eligible = annual_price_history.loc[price_index <= period_end]
                if not eligible.empty:
                    period_price = num(eligible["Close"].iloc[-1])
            except Exception:
                pass
        shares_for_book = row.get("weighted_avg_basic_shares") or bs.get("ordinary_shares_outstanding") or info_shares_outstanding or (market_cap / price if market_cap and price else None)
        book_per_share = net_worth / shares_for_book if net_worth is not None and shares_for_book else None
        row.update({
            "net_worth": net_worth,
            "book_value_per_share": book_per_share,
            "period_end_price": period_price,
            "market_cap_period_end_derived": period_price * row["weighted_avg_basic_shares"] if period_price is not None and row.get("weighted_avg_basic_shares") else None,
            "pe_period_end_derived": period_price / eps if period_price is not None and eps is not None and eps > 0 else None,
            "pb_period_end_derived": period_price / book_per_share if period_price is not None and book_per_share is not None and book_per_share > 0 else None,
            "roe_pct": row["net_income"] / ((net_worth + prior_net_worth) / 2) * 100 if row.get("net_income") is not None and net_worth is not None and prior_net_worth is not None and net_worth + prior_net_worth != 0 else None,
            "debt_to_equity": bs.get("total_debt") / net_worth if bs.get("total_debt") is not None and net_worth else None,
        })
    # Quarterly statement history is separate from annual statements; provider coverage varies by issuer.
    quarterly_results = []
    qdates = list(quarterly_income.columns[:12]) if quarterly_income is not None and not quarterly_income.empty else []
    for qdt in qdates:
        quarterly_results.append({
            "period": str(qdt.date()) if hasattr(qdt, "date") else str(qdt),
            "revenue": value_at(quarterly_income, ["Total Revenue", "Operating Revenue"], qdt),
            "cost_of_revenue": value_at(quarterly_income, ["Cost Of Revenue"], qdt),
            "gross_profit": value_at(quarterly_income, ["Gross Profit"], qdt),
            "operating_income_ebit": value_at(quarterly_income, ["Operating Income", "EBIT"], qdt),
            "interest_expense": value_at(quarterly_income, ["Interest Expense", "Interest And Debt Expense"], qdt),
            "profit_before_tax": value_at(quarterly_income, ["Pretax Income", "Income Before Tax"], qdt),
            "tax_expense": value_at(quarterly_income, ["Tax Provision"], qdt),
            "net_income": value_at(quarterly_income, ["Net Income", "Net Income Common Stockholders"], qdt),
            "basic_eps": value_at(quarterly_income, ["Basic EPS"], qdt),
            "diluted_eps": value_at(quarterly_income, ["Diluted EPS"], qdt),
            "total_assets": value_at(quarterly_balance, ["Total Assets"], qdt),
            "total_debt": value_at(quarterly_balance, ["Total Debt", "Long Term Debt"], qdt),
            "shareholders_equity": value_at(quarterly_balance, ["Stockholders Equity", "Total Equity Gross Minority Interest"], qdt),
            "operating_cash_flow": value_at(quarterly_cash, ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"], qdt)
        })

    # Dividend history: preserve actual provider events and expose annual calendar totals.
    dividend_events, annual_dividends = [], []
    trailing_dividend, dividend_yield = None, None
    try:
        divs = t.dividends
        if divs is not None and not divs.empty:
            divs = divs.dropna().sort_index()
            dividend_events = [{"date": str(d.date()) if hasattr(d, "date") else str(d), "amount_per_share": num(v)}
                               for d, v in divs.tail(40).items()]
            by_year = divs.groupby(divs.index.year).sum()
            annual_dividends = [{"year": int(y), "amount_per_share": num(v)} for y, v in by_year.items()]
            now = pd.Timestamp.now(tz=divs.index.tz) if getattr(divs.index, "tz", None) is not None else pd.Timestamp.now()
            cutoff = now - pd.Timedelta(days=365)
            trailing_dividend = num(divs[divs.index >= cutoff].sum())
            dividend_yield = (trailing_dividend / price * 100) if trailing_dividend is not None and price else None
    except Exception:
        pass

    latest_date = dates[0] if dates else None
    net_income = value_at(income, ["Net Income", "Net Income Common Stockholders"], latest_date) if latest_date is not None else None
    basic_shares = value_at(income, ["Basic Average Shares"], latest_date) if latest_date is not None else None
    statement_shares = first_value(balance, ["Ordinary Shares Number", "Share Issued", "Common Stock Shares Outstanding"])
    shares_outstanding = info_shares_outstanding or statement_shares or (market_cap / price if market_cap and price else None)
    shares_source = "Provider shares outstanding" if info_shares_outstanding is not None else "Balance sheet shares outstanding" if statement_shares is not None else "Derived: market capitalization / latest price" if shares_outstanding is not None else None
    if basic_shares is None:
        basic_shares = shares_outstanding
    diluted_shares = value_at(income, ["Diluted Average Shares"], latest_date) if latest_date is not None else None
    pref_dividends = value_at(income, ["Preferred Stock Dividends", "Preferred Dividends"], latest_date) if latest_date is not None else 0
    pref_dividends = pref_dividends or 0
    basic_eps_calc = (net_income - pref_dividends) / basic_shares if net_income is not None and basic_shares else None
    diluted_eps_calc = (net_income - pref_dividends) / diluted_shares if net_income is not None and diluted_shares else None
    reported_basic = value_at(income, ["Basic EPS"], latest_date) if latest_date is not None else None
    reported_diluted = value_at(income, ["Diluted EPS"], latest_date) if latest_date is not None else None
    basic_eps = reported_basic if reported_basic is not None else basic_eps_calc
    diluted_eps = reported_diluted if reported_diluted is not None else diluted_eps_calc

    total_debt = first_value(balance, ["Total Debt", "Long Term Debt And Capital Lease Obligation", "Long Term Debt"])
    short_debt = first_value(balance, ["Current Debt", "Current Debt And Capital Lease Obligation"])
    long_debt = first_value(balance, ["Long Term Debt", "Long Term Debt And Capital Lease Obligation"])
    cash_eq = first_value(balance, ["Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"])
    total_assets = first_value(balance, ["Total Assets"])
    current_liabilities = first_value(balance, ["Current Liabilities"])
    equity_latest = first_value(balance, ["Stockholders Equity", "Total Equity Gross Minority Interest"])
    equity_source = "Reported shareholders' equity"
    if equity_latest is None and total_assets is not None:
        total_liabilities = first_value(balance, ["Total Liabilities Net Minority Interest", "Total Liabilities"])
        if total_liabilities is not None:
            equity_latest = total_assets - total_liabilities
            equity_source = "Derived: total assets minus total liabilities"
    equity_dates = list(balance.columns[:2]) if balance is not None and not balance.empty else []
    equity_values = [value_at(balance, ["Stockholders Equity", "Total Equity Gross Minority Interest"], d) for d in equity_dates]
    avg_equity = sum(equity_values)/len(equity_values) if len(equity_values) == 2 and all(x is not None for x in equity_values) else equity_latest
    roe = (net_income / avg_equity * 100) if net_income is not None and avg_equity else None
    ebit_latest = value_at(income, ["EBIT", "Operating Income"], latest_date) if latest_date is not None else None
    capital_employed = (total_assets - current_liabilities) if total_assets is not None and current_liabilities is not None else None
    roce = (ebit_latest / capital_employed * 100) if ebit_latest is not None and capital_employed else None
    debt_to_equity = total_debt / equity_latest if total_debt is not None and equity_latest else None
    net_debt = total_debt - cash_eq if total_debt is not None and cash_eq is not None else None
    pe = num(info.get("trailingPE"))
    if pe is None and price and basic_eps and basic_eps > 0:
        pe = price / basic_eps

    # Sector/industry valuation benchmark is not supplied consistently by Yahoo Finance.
    industry_pe = num(info.get("industryPE") or info.get("sectorPE"))
    holders = get_holders(t)
    official_holders = get_uploaded_shareholding(ticker)
    if official_holders:
        holders.update({"promoters_pct": official_holders.get("promoters_pct"),
                        "dii_pct": official_holders.get("dii_pct"),
                        "fii_pct": official_holders.get("fii_pct"),
                        "mutual_funds_pct": official_holders.get("mutual_funds_pct"),
                        "insurance_companies_pct": official_holders.get("insurance_companies_pct"),
                        "foreign_institutions_including_fdi_pct": official_holders.get("foreign_institutions_including_fdi_pct"),
                        "foreign_direct_investment_pct": official_holders.get("foreign_direct_investment_pct"),
                        "fpi_category_i_pct": official_holders.get("fpi_category_i_pct"),
                        "fpi_category_ii_pct": official_holders.get("fpi_category_ii_pct"),
                        "categories": official_holders.get("categories", {}),
                        "official_filing": official_holders,
                        "history": official_holders.get("history", []),
                        "source": official_holders.get("source")})
    # Quarter-on-quarter movement is calculated only between comparable imported filing periods.
    holder_history = holders.get("history", []) or []
    if len(holder_history) >= 2:
        ordered = sorted(holder_history, key=lambda x: str(x.get("period", "")))
        previous, latest = ordered[-2], ordered[-1]
        holders["quarterly_change_pp"] = {k: (num(latest.get(k)) - num(previous.get(k)))
            if num(latest.get(k)) is not None and num(previous.get(k)) is not None else None
            for k in ["promoters_pct", "dii_pct", "fii_pct", "mutual_funds_pct"]}
        holders["trend_periods"] = {"previous": previous.get("period"), "latest": latest.get("period")}
    else:
        holders["quarterly_change_pp"] = {}
        holders["trend_periods"] = {}

    delta = close.diff()
    gains = delta.clip(lower=0).rolling(14).mean()
    losses = -delta.clip(upper=0).rolling(14).mean()
    rs = gains / losses.replace(0, pd.NA)
    rsi = num(100 - (100 / (1 + rs)).iloc[-1]) if len(close) >= 15 else None
    news = []
    try:
        for item in (t.news or [])[:15]:
            content = item.get("content", item)
            title = content.get("title") or item.get("title")
            canonical = content.get("canonicalUrl") or {}
            link = canonical.get("url", "") if isinstance(canonical, dict) else item.get("link", "")
            if title: news.append({"title": title, "url": link})
    except Exception: pass

    free_sources = fetch_free_research_sources(ticker, company.get("name"))
    # Keep provider news attributed and deduplicate by title.
    news_seen = {str(x.get("title","")).strip().lower() for x in news}
    for item in free_sources.get("additional_news", []):
        title = str(item.get("title","")).strip()
        if title and title.lower() not in news_seen:
            news.append(item); news_seen.add(title.lower())
    news = news[:40]

    book_value_per_share = equity_latest / shares_outstanding if equity_latest is not None and shares_outstanding else None
    fundamentals = {
        "annual_pnl": pnl,
        "three_year_pnl": pnl,
        "annual_balance_sheet": annual_balance_sheet,
        "net_worth": equity_latest,
        "net_worth_source": equity_source if equity_latest is not None else None,
        "book_value_per_share": book_value_per_share,
        "shares_outstanding": shares_outstanding,
        "shares_outstanding_source": shares_source,
        "book_value_source": f"Net worth / shares outstanding ({shares_source})" if book_value_per_share is not None else None,
        "eps_source": "Reported basic EPS" if reported_basic is not None else f"Derived from net income / available share count ({shares_source})" if basic_eps is not None else None,
        "quarterly_results": quarterly_results,
        "quarterly_statement_periods": [x["period"] for x in quarterly_results],
        "dividends": {"events": dividend_events, "annual_calendar_totals": annual_dividends,
                      "trailing_12m_per_share": trailing_dividend, "trailing_12m_yield_pct": dividend_yield,
                      "source": "Yahoo Finance via yfinance; event history availability varies"},
        "revenue": pnl[0]["revenue"] if pnl else None,
        "net_income": net_income,
        "basic_eps": basic_eps, "basic_eps_reported": reported_basic, "basic_eps_calculated": basic_eps_calc,
        "diluted_eps": diluted_eps, "diluted_eps_reported": reported_diluted, "diluted_eps_calculated": diluted_eps_calc,
        "eps_inputs": {"net_income": net_income, "preferred_dividends": pref_dividends,
                       "weighted_average_basic_shares": basic_shares,
                       "weighted_average_diluted_shares": diluted_shares},
        "pe": pe, "industry_pe": industry_pe,
        "sector_index_pe": sector_benchmark.get("pe"),
        "sector_index_name": sector_benchmark.get("index_name"),
        "sector_pe_source_status": sector_benchmark.get("status"),
        "roe_pct": roe, "roce_pct": roce,
        "debt": total_debt, "short_term_debt": short_debt, "long_term_debt": long_debt,
        "cash_and_equivalents": cash_eq, "net_debt": net_debt, "debt_to_equity": debt_to_equity,
        "total_assets": total_assets, "current_liabilities": current_liabilities,
        "equity": equity_latest,
        "interest_expense": pnl[0]["interest_expense"] if pnl else None,
        "operating_cash_flow": first_value(cash, ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"]),
        "free_cash_flow": None
    }
    op_cash = fundamentals["operating_cash_flow"]
    capex = first_value(cash, ["Capital Expenditure", "Capital Expenditures"])
    fundamentals["free_cash_flow"] = op_cash - abs(capex) if op_cash is not None and capex is not None else None
    official_financial_filings = load_financial_filings(ticker)
    return {
      "symbol": ticker, "company": company,
      "fetched_at_utc": now_utc().isoformat(), "market_state": market_state(),
      "official_financial_filings": official_financial_filings,
      "provider_evidence": free_sources.get("provider_evidence", {}),
      "source_registry": free_sources.get("source_registry", []),
      "market": {"price": price, "previous_close": prev,
        "change_pct": ((price/prev)-1)*100 if price and prev else None,
        "52w_high": num(hist["High"].max()), "52w_low": num(hist["Low"].min()),
        "currency": info.get("currency", "INR")},
      "fundamentals": fundamentals, "shareholding": holders,
      "technicals": {"ma50": num(close.tail(50).mean()) if len(close)>=20 else None,
        "ma200": num(close.tail(200).mean()) if len(close)>=100 else None, "rsi14": rsi,
        "history_points": int(len(close))},
      "news": news,
      "official_sources": {
        "amfi_classification": company.get("amfi_classification"),
        "sector_pe_benchmark": sector_benchmark,
        "nse_shareholding_reference": "https://www.nseindia.com/companies-listing/corporate-filings-shareholding-pattern",
        "nse_financial_results_reference": "https://www.nseindia.com/companies-listing/corporate-filings-financial-results",
        "nse_corporate_actions_reference": "https://www.nseindia.com/companies-listing/corporate-filings-actions",
        "bse_shareholding_reference": "https://www.bseindia.com/corporates/Sharehold_Searchnew.aspx"
      },
      "data_quality": {
        "primary_market_source": "Yahoo Finance via yfinance (unofficial; may be delayed/incomplete)",
        "financial_statement_source": "Yahoo Finance fallback plus separately uploaded official NSE/BSE XBRL facts; uploaded filing contexts are preserved and are not silently blended into Yahoo Finance series.",
        "statement_periods": [x["period"] for x in pnl],
        "known_gaps": [
          "Promoter/DII/FII quarterly data is sourced from uploaded exchange filings or optional configured free-plan providers; source coverage and refresh dates must be checked.",
          "AMFI stock classification is retrieved from the latest AMFI workbook when available; otherwise it is shown as unavailable.",
          "Sector P/E is an NSE sector-index P/E proxy, not an exact industry peer-group P/E.",
          "Exact industry peer-group P/E may be unavailable; an NSE sector-index P/E proxy is shown separately when available.",
          "ROE/ROCE depend on provider statement line items; formula inputs and period are shown where available.",
          "Annual and quarterly statements are provider-supplied and may be incomplete; verify against audited/limited-review NSE/BSE filings.",
          "Dividend history is sourced from Yahoo Finance and may omit, adjust, or misdate corporate actions; verify ex-date and amount against exchange filings.",
          "Official XBRL filings are uploaded by the user. The parser preserves contexts and unmapped concepts; not every taxonomy concept is mapped to a normalized financial metric.",
          "Optional Fincrux and Stoxim provider data is retained as separate source evidence and is not automatically merged into Yahoo Finance financial statement rows.",
          "Google News RSS supplements Yahoo Finance headlines; RSS search results are headlines/snippets, not verified article-body analysis.",
          "Institutional holding trend changes are percentage-point differences between the two latest uploaded filing periods only; no trend is inferred when filings are missing."
        ]
      }
    }


def fetch_market_pack(symbol, refresh=False):
    """Return a cached market pack.

    Cache lifetime follows the market session: short while trading, longer after
    close. The returned value is a deep copy so evidence merging cannot corrupt
    the cache for other requests.
    """
    ticker = symbol.strip().upper()
    if not ticker.endswith((".NS", ".BO")):
        ticker += ".NS"
    now = time.time()
    if not refresh:
        with _PACK_LOCK:
            hit = _PACK_CACHE.get(ticker)
        if hit and now - hit[0] < _pack_ttl_seconds():
            return {**copy.deepcopy(hit[1]), "cache_status": "hit"}
    started = now
    pack = _fetch_market_pack_uncached(symbol)
    with _PACK_LOCK:
        _PACK_CACHE[ticker] = (started, copy.deepcopy(pack))
    return {**pack, "cache_status": "miss"}
