"""Free/zero-cost Indian equity research source adapters.

Yahoo Finance and AMFI remain no-key fallbacks. Optional free-plan adapters:
- Fincrux Hobby: API key, published limit 5 requests/day.
- Stoxim Free: API key, published limit 500 requests/day.
Google News RSS requires no key. All third-party data is retained as attributed
raw evidence and is not silently blended into canonical financial statements.
"""
import os, time, threading, requests, xml.etree.ElementTree as ET
from urllib.parse import quote_plus
from datetime import datetime, timezone, timedelta

from providers.news_sentiment import analyze_headline_sentiment

_LOCK = threading.Lock()
_CACHE = {}
TTL = 6 * 60 * 60
UA = "MarketLensResearch/14.0 (personal research; contact: local deployment)"

def _cached(key, loader):
    now=time.time()
    with _LOCK:
        hit=_CACHE.get(key)
        if hit and now-hit[0] < TTL:
            return hit[1], "cached"
    try:
        value=loader()
        with _LOCK: _CACHE[key]=(now,value)
        return value, "success"
    except Exception as exc:
        return None, f"unavailable: {str(exc)[:220]}"

def _get_json(url, headers=None, params=None, timeout=18):
    r=requests.get(url,headers={"User-Agent":UA,"Accept":"application/json"} | (headers or {}),
                   params=params,timeout=timeout)
    r.raise_for_status()
    return r.json()

def _symbol(symbol):
    return symbol.upper().replace(".NS","").replace(".BO","").strip()

def fetch_fincrux(symbol):
    key=os.getenv("FINCRUX_API_KEY","").strip()
    if not key: return None, "not configured (optional free Hobby key)"
    sym=_symbol(symbol)
    cache_key="fincrux:"+sym
    return _cached(cache_key,lambda:_get_json(
        f"https://api.fincrux.org/api/financials/{quote_plus(sym)}",params={"api_key":key}))

def fetch_stoxim(symbol, company_name=None):
    key=os.getenv("STOXIM_API_KEY","").strip()
    if not key: return None, "not configured (optional free key)"
    sym=_symbol(symbol)
    def load():
        search=_get_json("https://api.stoxim.in/v1/companies",headers={"X-API-Key":key},
                         params={"q":company_name or sym})
        rows=search.get("data",search) if isinstance(search,dict) else search
        if isinstance(rows,dict): rows=rows.get("companies",rows.get("results",[]))
        if not isinstance(rows,list) or not rows:
            raise ValueError("Company/ISIN lookup returned no match")
        match=next((x for x in rows if str(x.get("symbol","")).upper()==sym),rows[0])
        isin=match.get("isin") or match.get("ISIN")
        if not isin: raise ValueError("Company search response did not contain an ISIN")
        modules={}
        for module in ("financials","ratios","shareholding","corporate-actions","announcements"):
            try:
                modules[module]=_get_json(f"https://api.stoxim.in/v1/{module}/{quote_plus(isin)}",
                                          headers={"X-API-Key":key})
            except Exception as exc:
                modules[module]={"source_status":"unavailable","error":str(exc)[:180]}
        return {"company_match":match,"isin":isin,"modules":modules}
    return _cached("stoxim:"+sym,load)

def _fetch_google_news_uncached(symbol, company_name=None):
    sym=_symbol(symbol)
    terms=list(dict.fromkeys([
        company_name or sym,
        sym+" NSE stock",
        sym+" company results OR earnings OR announcement",
        (company_name or sym)+" shares market India"
    ]))
    cutoff=datetime.now(timezone.utc)-timedelta(days=7)
    items=[]; seen=set(); statuses=[]
    for term in terms:
        url="https://news.google.com/rss/search?q="+quote_plus(term+" when:7d")+"&hl=en-IN&gl=IN&ceid=IN:en"
        try:
            r=requests.get(url,headers={"User-Agent":UA},timeout=15); r.raise_for_status()
            root=ET.fromstring(r.content)
            for node in root.findall(".//item"):
                title=node.findtext("title") or ""
                link=node.findtext("link") or ""
                pub=node.findtext("pubDate") or ""
                if not title or title in seen: continue
                try:
                    from email.utils import parsedate_to_datetime
                    dt=parsedate_to_datetime(pub)
                    if dt.tzinfo is None: dt=dt.replace(tzinfo=timezone.utc)
                    if dt < cutoff: continue
                except Exception: pass
                seen.add(title)
                source=node.find("source")
                publisher=source.text if source is not None and source.text else "Google News RSS"
                items.append({"title":title,"url":link,"published_at":pub,
                              "publisher":publisher,
                              "source":"Google News RSS",
                              "sentiment":analyze_headline_sentiment(title)})
            statuses.append("success")
        except Exception as exc: statuses.append("unavailable: "+str(exc)[:150])
    return items[:30], ("success" if items else "; ".join(statuses) or "no recent results")

def fetch_google_news(symbol, company_name=None):
    key="google-news:"+_symbol(symbol)
    return _cached(key,lambda:_fetch_google_news_uncached(symbol,company_name))

def fetch_free_research_sources(symbol, company_name=None):
    fincrux, fin_status=fetch_fincrux(symbol)
    stoxim, stox_status=fetch_stoxim(symbol,company_name)
    news_result, news_cache_status=fetch_google_news(symbol,company_name)
    news, news_status=news_result if news_result is not None else ([],news_cache_status)
    return {
      "provider_evidence": {
        "fincrux": {"status":fin_status,"data":fincrux},
        "stoxim": {"status":stox_status,"data":stoxim}
      },
      "additional_news": news,
      "source_registry": [
        {"name":"Yahoo Finance / yfinance","category":"prices, statements, holder endpoints",
         "cost":"free/no key","status":"primary existing provider; unofficial and subject to throttling",
         "url":"https://finance.yahoo.com/"},
        {"name":"AMFI","category":"official market-cap classification",
         "cost":"free/no key","status":"fetched when workbook is available",
         "url":"https://www.amfiindia.com/otherdata/categorisation-of-stocks"},
        {"name":"NSE India","category":"index valuation, filings, corporate announcements",
         "cost":"public pages; access/terms apply","status":"public endpoint availability varies",
         "url":"https://www.nseindia.com/"},
        {"name":"Google News RSS","category":"company news, past seven days",
         "cost":"free/no key","status":news_status,"url":"https://news.google.com/"},
        {"name":"Fincrux Hobby","category":"financial statements, quarterly shareholding, FII/DII and corporate actions",
         "cost":"free plan; API key; 5 requests/day","status":fin_status,"url":"https://fincrux.org/"},
        {"name":"Stoxim Free","category":"XBRL financials, ratios, shareholding, actions and announcements",
         "cost":"free plan; API key; 500 requests/day","status":stox_status,"url":"https://www.stoxim.com/"},
        {"name":"NSE/BSE uploaded XBRL/CSV","category":"company-filed primary evidence",
         "cost":"free public filings; manual download/upload in this release",
         "status":"available when user uploads a filing",
         "url":"https://www.nseindia.com/companies-listing/corporate-filings-shareholding-pattern"}
      ]
    }


def fetch_monitoring_news(symbol, company_name=None):
    """Fresh monitoring headlines, cached for 15 minutes per symbol."""
    key="monitor-news:"+_symbol(symbol)
    now=time.time()
    with _LOCK:
        hit=_CACHE.get(key)
        if hit and now-hit[0] < 900:
            return hit[1], "cached"
    try:
        result=_fetch_google_news_uncached(symbol,company_name)
        with _LOCK: _CACHE[key]=(now,result)
        return result
    except Exception as exc:
        return ([], "unavailable: "+str(exc)[:180])

def fetch_monitoring_snapshot(symbol):
    """Fetch recent price movement plus news for a single watchlist ticker."""
    import yfinance as yf
    import pandas as pd
    ticker=symbol.strip().upper()
    if not ticker.endswith((".NS",".BO")): ticker += ".NS"
    t=yf.Ticker(ticker)
    hist=t.history(period="3mo",interval="1d",auto_adjust=True)
    if hist is None or hist.empty or "Close" not in hist:
        raise ValueError("No recent price history returned for "+ticker)
    close=hist["Close"].dropna()
    if len(close)<2: raise ValueError("Insufficient price history for "+ticker)
    last=float(close.iloc[-1]); prev=float(close.iloc[-2])
    def pct(n):
        if len(close)>n and float(close.iloc[-n-1]) != 0:
            return round((last/float(close.iloc[-n-1])-1)*100,2)
        return None
    ma20=float(close.tail(20).mean()) if len(close)>=20 else None
    ma50=float(close.tail(50).mean()) if len(close)>=50 else None
    delta=close.diff()
    gain=delta.clip(lower=0).rolling(14).mean()
    loss=(-delta.clip(upper=0)).rolling(14).mean()
    rs=gain.iloc[-1]/loss.iloc[-1] if len(close)>=15 and loss.iloc[-1] not in (0,None) else None
    rsi=round(100-(100/(1+float(rs))),2) if rs is not None and pd.notna(rs) else None
    try:
        info=t.get_info() or {}
    except Exception: info={}
    company=info.get("longName") or info.get("shortName") or ticker
    news,status=fetch_monitoring_news(ticker,company)
    return {
      "symbol":ticker,"company_name":company,
      "price":{"last":round(last,2),"previous_close":round(prev,2),
               "daily_change_pct":round((last/prev-1)*100,2) if prev else None,
               "five_day_change_pct":pct(5),"twenty_day_change_pct":pct(20),
               "ma20":round(ma20,2) if ma20 is not None else None,
               "ma50":round(ma50,2) if ma50 is not None else None,"rsi14":rsi,
               "last_market_data_date":str(close.index[-1].date())},
      "news":news,"news_status":status,
      "price_source":"Yahoo Finance via yfinance (unofficial; may be delayed)",
      "news_source":"Google News RSS"
    }
