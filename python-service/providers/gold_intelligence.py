"""Gold market data and sourced news aggregation. Missing provider data stays missing."""
from __future__ import annotations

import os
import re
import html
from html.parser import HTMLParser
import threading
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import quote_plus, urlparse
from zoneinfo import ZoneInfo

import pandas as pd
import requests

from providers.tradingview_feed import fetch_tv_candles

_LOCK = threading.Lock()
_CACHE: dict[str, tuple[float, dict]] = {}
_INSTRUMENTS = {
    "XAUUSD": {"label": "Spot Gold · XAU/USD", "tv": "OANDA:XAUUSD", "yahoo": "XAUUSD=X", "type": "spot", "currency": "USD/oz"},
    "MCX_GOLD": {"label": "MCX Gold Futures", "tv": "MCX:GOLD1!", "type": "futures", "currency": "INR/10g"},
    "MCX_GOLD_MINI": {"label": "MCX Gold Mini Futures", "tv": "MCX:GOLDM1!", "type": "futures", "currency": "INR/10g"},
    "USDINR": {"label": "USD/INR", "tv": "FX_IDC:USDINR", "yahoo": "INR=X", "type": "fx", "currency": "INR"},
    "XAGUSD": {"label": "Spot Silver · XAG/USD", "tv": "OANDA:XAGUSD", "yahoo": "XAGUSD=X", "type": "spot", "currency": "USD/oz"},
}
_INTERVALS = {"1m", "5m", "15m", "30m", "1h", "4h", "1d"}
_TV_INTERVAL = {"1m":"1", "5m":"5", "15m":"15", "30m":"30", "1h":"60", "4h":"240", "1d":"1D"}
_EVENT_CACHE: tuple[float, dict] | None = None


def _technical(candles: list[dict]) -> dict:
    if len(candles) < 3:
        return {"status": "insufficient_data"}
    df = pd.DataFrame({k: [float(b[k]) for b in candles] for k in ("o", "h", "l", "c")})
    close = df.c
    ema = {p: close.ewm(span=p, min_periods=p, adjust=False).mean() for p in (20, 50, 200)}
    delta = close.diff()
    gain, loss = delta.clip(lower=0).ewm(alpha=1/14, min_periods=14, adjust=False).mean(), (-delta.clip(upper=0)).ewm(alpha=1/14, min_periods=14, adjust=False).mean()
    rsi = 100 - 100 / (1 + gain / loss.replace(0, float("nan")))
    macd = close.ewm(span=12, adjust=False).mean() - close.ewm(span=26, adjust=False).mean()
    signal = macd.ewm(span=9, adjust=False).mean()
    basis = close.rolling(20, min_periods=20).mean()
    dev = close.rolling(20, min_periods=20).std()
    true_range=pd.concat([df.h-df.l,(df.h-close.shift()).abs(),(df.l-close.shift()).abs()],axis=1).max(axis=1)
    atr14=true_range.rolling(14,min_periods=1).mean().iloc[-1]
    last = float(close.iloc[-1])
    levels = _pivot_levels(candles)
    volumes=[float(x.get("v") or 0) for x in candles]
    volume_sma=sum(volumes[-20:])/len(volumes[-20:]) if volumes[-20:] else 0
    return {
        "status": "available", "rsi14": _safe(rsi.iloc[-1]), "macd": _safe(macd.iloc[-1]), "macdSignal": _safe(signal.iloc[-1]),
        "ema20": _safe(ema[20].iloc[-1]), "ema50": _safe(ema[50].iloc[-1]), "ema200": _safe(ema[200].iloc[-1]),
        "bollingerUpper": _safe((basis + 2 * dev).iloc[-1]), "bollingerMiddle": _safe(basis.iloc[-1]), "bollingerLower": _safe((basis - 2 * dev).iloc[-1]),
        "support": levels["support"], "resistance": levels["resistance"], "levels": levels,
        "volume": volumes[-1] if volumes[-1]>0 else None,"volumeSma20":round(volume_sma,2) if volume_sma>0 else None,
        "volumeRatio":round(volumes[-1]/volume_sma,2) if volumes[-1]>0 and volume_sma>0 else None,
        "atr14":_safe(atr14),
        "trend": "Bullish" if _safe(ema[20].iloc[-1]) and _safe(ema[50].iloc[-1]) and last > ema[20].iloc[-1] > ema[50].iloc[-1] else "Bearish" if _safe(ema[20].iloc[-1]) and _safe(ema[50].iloc[-1]) and last < ema[20].iloc[-1] < ema[50].iloc[-1] else "Neutral",
    }


def _pivot_levels(candles: list[dict]) -> dict:
    highs=[float(x["h"]) for x in candles]; lows=[float(x["l"]) for x in candles]; closes=[float(x["c"]) for x in candles]
    pivots_high=[]; pivots_low=[]
    for i in range(3,len(candles)-3):
        if all(highs[i]>highs[j] for j in range(i-3,i)) and all(highs[i]>=highs[j] for j in range(i+1,i+4)): pivots_high.append((highs[i],i))
        if all(lows[i]<lows[j] for j in range(i-3,i)) and all(lows[i]<=lows[j] for j in range(i+1,i+4)): pivots_low.append((lows[i],i))
    tr=[]
    for i in range(1,len(candles)):
        tr.append(max(highs[i]-lows[i],abs(highs[i]-closes[i-1]),abs(lows[i]-closes[i-1])))
    atr=sum(tr[-14:])/max(1,len(tr[-14:])) if tr else 0
    tolerance=max(atr*.25,1e-8); last=closes[-1]
    def cluster(points,above):
        groups=[]
        for price,index in sorted(points):
            if groups and abs(price-sum(p for p,_ in groups[-1])/len(groups[-1]))<=tolerance: groups[-1].append((price,index))
            else: groups.append([(price,index)])
        found=[]
        for group in groups:
            level=sum(p for p,_ in group)/len(group)
            if (level>last if above else level<last):
                found.append({"price":round(level,4),"touches":len(group),"confirmed":True})
        found.sort(key=lambda item:item["price"],reverse=not above)
        return found[:3]
    resistances=cluster(pivots_high,True); supports=cluster(pivots_low,False)
    return {"resistances":resistances,"supports":supports,"resistance":resistances[0]["price"] if resistances else None,"support":supports[0]["price"] if supports else None,"pivotBarsLeft":3,"pivotBarsRight":3,"atrClusterTolerance":round(tolerance,4)}


def _safe(value):
    try:
        value = float(value)
        return round(value, 4) if pd.notna(value) else None
    except (TypeError, ValueError):
        return None


def _yahoo_candles(ticker: str, interval: str, period: str) -> dict:
    import yfinance as yf
    hist = yf.Ticker(ticker).history(period=period, interval=interval, auto_adjust=False, prepost=False)
    if hist is None or hist.empty:
        raise ValueError("Provider returned no candles")
    rows=[]
    for stamp, row in hist.iterrows():
        if pd.isna(row.get("Close")):
            continue
        ts = stamp.to_pydatetime()
        if ts.tzinfo is None: ts = ts.replace(tzinfo=timezone.utc)
        rows.append({"t":ts.isoformat(),"o":round(float(row["Open"]),4),"h":round(float(row["High"]),4),"l":round(float(row["Low"]),4),"c":round(float(row["Close"]),4),"v":int(row["Volume"]) if pd.notna(row.get("Volume")) else None})
    if not rows: raise ValueError("Provider returned no valid candles")
    return {"candles":rows,"provider":"Yahoo Finance via yfinance (unofficial; delayed; provider coverage varies)","delay_seconds":900,"as_of":datetime.now(timezone.utc).isoformat(),"is_stale":False}


def _resample_4h(candles: list[dict]) -> list[dict]:
    if not candles: return candles
    df = pd.DataFrame(candles); df["time"] = pd.to_datetime(df.t, utc=True); df = df.set_index("time")
    out = df.resample("4h").agg({"o":"first","h":"max","l":"min","c":"last","v":"sum"}).dropna(subset=["c"])
    return [{"t":idx.isoformat(),"o":float(row.o),"h":float(row.h),"l":float(row.l),"c":float(row.c),"v":int(row.v) if pd.notna(row.v) else None} for idx,row in out.iterrows()]


def fetch_instrument(instrument: str, timeframe: str = "5m", refresh: bool = False) -> dict:
    key = instrument.upper(); interval = timeframe.lower()
    if key not in _INSTRUMENTS: raise ValueError("Unsupported gold market instrument")
    if interval not in _INTERVALS: raise ValueError("Unsupported timeframe")
    cache_key=f"{key}:{interval}"; now=time.time()
    with _LOCK:
        hit=_CACHE.get(cache_key)
    if not refresh and hit and now-hit[0] < 25:
        return {**hit[1],"cache":"hit"}
    spec=_INSTRUMENTS[key]; result={"instrument":key,"label":spec["label"],"marketType":spec["type"],"currency":spec["currency"],"timeframe":interval,"quote":None,"candles":[],"technical":None,"provider":None,"delaySeconds":None,"asOf":None,"stale":True,"marketStatus":"Unavailable","error":None}
    try:
        payload=fetch_tv_candles(spec["tv"],interval=_TV_INTERVAL[interval],range_="5d" if interval!="1d" else "1y",timeout=7.0)
        candles=payload.get("candles") or []
        provider=payload.get("provider"); delay=payload.get("delay_seconds"); as_of=payload.get("as_of")
        if not candles: raise ValueError("TradingView returned no candles")
    except Exception as tv_error:
        if not spec.get("yahoo"):
            result["error"]=f"{spec['tv']} unavailable: {str(tv_error)[:140]}"
            return result
        try:
            yf_interval="1h" if interval=="4h" else interval
            period="5d" if yf_interval in ("1m","5m","15m","30m","1h") else "1y"
            fallback=_yahoo_candles(spec["yahoo"],yf_interval,period)
            candles=fallback["candles"]
            if interval=="4h": candles=_resample_4h(candles)
            provider=fallback["provider"]; delay=fallback["delay_seconds"]; as_of=fallback["as_of"]
        except Exception as yf_error:
            result["error"]=f"TradingView and Yahoo data unavailable: {str(yf_error)[:150]}"
            return result
    if not candles:
        result["error"]="The selected provider has no candles for this instrument/timeframe"
        return result
    last=candles[-1]; prev=candles[-2] if len(candles)>1 else None
    daily=[b for b in candles if str(b.get("t",""))[:10]==str(last.get("t",""))[:10]]
    previous_day=[b for b in candles if str(b.get("t",""))[:10] < str(last.get("t",""))[:10]]
    prev_close=float(previous_day[-1]["c"]) if previous_day else (float(prev["c"]) if prev else None)
    price=float(last["c"]); opening=float(daily[0]["o"]) if daily else float(last["o"])
    day_high=max(float(b["h"]) for b in daily) if daily else float(last["h"]); day_low=min(float(b["l"]) for b in daily) if daily else float(last["l"])
    change=price-prev_close if prev_close else None
    last_at=datetime.fromisoformat(str(last["t"]).replace("Z","+00:00"))
    if last_at.tzinfo is None: last_at=last_at.replace(tzinfo=timezone.utc)
    freshness={"1m":300,"5m":900,"15m":1800,"30m":3600,"1h":7200,"4h":21600,"1d":345600}[interval]
    stale=(datetime.now(timezone.utc)-last_at.astimezone(timezone.utc)).total_seconds()>freshness
    result.update({"quote":{"price":price,"change":change,"changePct":round(change/prev_close*100,4) if change is not None and prev_close else None,"open":opening,"previousClose":prev_close,"high":day_high,"low":day_low},"candles":candles,"technical":_technical(candles),"provider":provider,"delaySeconds":delay,"asOf":last_at.isoformat(),"stale":stale,"marketStatus":"Last bar is stale" if stale else (f"Provider-reported delayed · {delay}s" if delay else "Provider-reported streaming"),"error":None})
    with _LOCK: _CACHE[cache_key]=(now,result)
    return result


def _news_uncached(limit: int = 20) -> list[dict]:
    queries=["gold price XAU USD Federal Reserve inflation", "MCX gold India RBI import duty gold demand", "central bank gold purchases geopolitical gold", "US dollar DXY USD INR gold"]
    cutoff=time.time()-7*86400; seen=set(); items=[]
    for query in queries:
        url="https://news.google.com/rss/search?q="+quote_plus(query+" when:7d")+"&hl=en-IN&gl=IN&ceid=IN:en"
        try:
            response=requests.get(url,headers={"User-Agent":"MarketLens/1.0 (financial news attribution)"},timeout=8); response.raise_for_status()
            root=ET.fromstring(response.content)
            for node in root.findall(".//item"):
                title=" ".join((node.findtext("title") or "").split()); link=(node.findtext("link") or "").strip(); raw_date=(node.findtext("pubDate") or "").strip()
                if not title or not link or link in seen: continue
                try:
                    stamp=parsedate_to_datetime(raw_date)
                    if stamp.tzinfo is None: stamp=stamp.replace(tzinfo=timezone.utc)
                    if stamp.timestamp()<cutoff: continue
                    published=stamp.astimezone(timezone.utc).isoformat()
                except Exception: published=raw_date
                seen.add(link); source_node=node.find("source"); publisher=(source_node.text or "").strip() if source_node is not None else urlparse(link).netloc
                items.append({"headline":title,"publisher":publisher or urlparse(link).netloc,"publishedAt":published,"url":link,"source":"Google News RSS"})
        except Exception:
            continue
    items.sort(key=lambda x:x["publishedAt"],reverse=True)
    return items[:max(1,min(limit,40))]


def fetch_news(limit: int = 20, refresh: bool = False) -> dict:
    now=time.time()
    with _LOCK: hit=_CACHE.get("news")
    if not refresh and hit and now-hit[0]<600: return {**hit[1],"cache":"hit"}
    articles=_news_uncached(limit)
    analyses={}; meta={"provider":"none","confidence":"low","error":"AI news interpretation unavailable"}
    if articles:
        try:
            from providers.ai_provider import ask_json
            payload,meta=ask_json("Analyze the supplied financial news headlines for gold only. Ground every claim in the supplied headline. Separate confirmed headline facts from interpretation and expectations. Return JSON {articles:[{index,category,instruments,sentiment,impact_horizon,expected_volatility,summary,why_it_matters,impact,confidence,evidence,interpretation}],overall_sentiment}. sentiment must be strongly_bullish,bullish,neutral,bearish,strongly_bearish. confidence is low,medium,high and is NOT a success probability. Do not invent article-body facts. Headlines: "+str([{ "index":i,"headline":a["headline"],"publisher":a["publisher"],"publishedAt":a["publishedAt"],"url":a["url"]} for i,a in enumerate(articles[:20])]))
            if payload:
                analyses={int(row["index"]):row for row in payload.get("articles",[]) if isinstance(row,dict) and str(row.get("index","")).isdigit()}
        except Exception as exc: meta={"provider":"none","error":str(exc)[:160],"confidence":"low"}
    for i,article in enumerate(articles):
        article["analysis"]=analyses.get(i)
    result={"articles":articles,"provider":"Google News RSS","asOf":datetime.now(timezone.utc).isoformat(),"ai":meta,"status":"available" if articles else "unavailable"}
    with _LOCK:_CACHE["news"]=(now,result)
    return result


class _TextOnly(HTMLParser):
    def __init__(self): super().__init__(); self.parts=[]
    def handle_data(self,data):
        text=" ".join(data.split())
        if text:self.parts.append(text)


def fetch_economic_events(refresh: bool=False, days: int=45) -> dict:
    global _EVENT_CACHE
    now=time.time()
    with _LOCK: hit=_EVENT_CACHE
    if not refresh and hit and now-hit[0]<3600: return hit[1]
    events=[]; errors=[]
    try:
        response=requests.get("https://www.bls.gov/schedule/news_release/bls.ics",headers={"User-Agent":"MarketLens/1.0 economic calendar"},timeout=10);response.raise_for_status()
        text=response.content.decode("utf-8-sig",errors="replace").replace("\r\n ","").replace("\n ","")
        current=None
        for line in text.splitlines():
            if line=="BEGIN:VEVENT": current={}
            elif line=="END:VEVENT" and current:
                title=current.get("SUMMARY",""); folded=title.casefold()
                if any(term in folded for term in ("consumer price index","employment situation","producer price index","job openings","personal income","gross domestic product","employment cost index","import and export price")):
                    dt=current.get("DTSTART",""); match=re.search(r"(?:TZID=([^:;]+):)?(\d{8})(?:T(\d{6}))?",dt)
                    if match:
                        zone=ZoneInfo(match.group(1) or "America/New_York")
                        stamp=datetime.strptime(match.group(2)+(match.group(3) or "000000"),"%Y%m%d%H%M%S").replace(tzinfo=zone).astimezone(timezone.utc)
                        if now-3600<=stamp.timestamp()<=now+days*86400:
                            events.append({"providerEventId":"bls:"+current.get("UID",title+stamp.isoformat()),"title":title,"country":"US","importance":"high" if any(w in folded for w in ("consumer price","employment situation","producer price","gross domestic")) else "medium","scheduledAt":stamp.isoformat(),"source":"U.S. Bureau of Labor Statistics","sourceUrl":"https://www.bls.gov/schedule/news_release/bls.ics","actual":None,"forecast":None,"previous":None})
                current=None
            elif current is not None and ":" in line:
                key,value=line.split(":",1);current[key.split(";")[0]]=value
    except Exception as exc: errors.append("BLS calendar: "+str(exc)[:120])
    try:
        url="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"
        response=requests.get(url,headers={"User-Agent":"MarketLens/1.0 economic calendar"},timeout=10);response.raise_for_status()
        parser=_TextOnly();parser.feed(response.text); lines=parser.parts
        year=datetime.now(timezone.utc).year; month_names={"January":1,"February":2,"March":3,"April":4,"May":5,"June":6,"July":7,"August":8,"September":9,"October":10,"November":11,"December":12}
        active_year=None; active_month=None
        for idx,line in enumerate(lines):
            ymatch=re.search(r"(20\d{2}) FOMC Meetings",line)
            if ymatch: active_year=int(ymatch.group(1));active_month=None;continue
            if active_year not in (year,year+1):continue
            if line in month_names:active_month=month_names[line];continue
            dmatch=re.fullmatch(r"(\d{1,2})(?:\s*-\s*(\d{1,2}))?\*?",line)
            if not dmatch or not active_month:continue
            meeting_date=datetime(active_year,active_month,int(dmatch.group(1)),14,0,tzinfo=ZoneInfo("America/New_York")).astimezone(timezone.utc)
            if now-86400<=meeting_date.timestamp()<=now+days*86400:
                events.append({"providerEventId":f"fed:fomc:{active_year}-{active_month:02d}-{int(dmatch.group(1)):02d}","title":"Federal Open Market Committee meeting"+(f" · {dmatch.group(1)}–{dmatch.group(2)}" if dmatch.group(2) else ""),"country":"US","importance":"high","scheduledAt":meeting_date.isoformat(),"source":"Federal Reserve Board","sourceUrl":url,"actual":None,"forecast":None,"previous":None,"timeNote":"Meeting date sourced; meeting-day decision time not specified on calendar."})
    except Exception as exc: errors.append("Federal Reserve calendar: "+str(exc)[:120])
    events.sort(key=lambda item:item["scheduledAt"])
    result={"status":"available" if events else "unavailable","events":events,"provider":"U.S. BLS official iCalendar and Federal Reserve FOMC calendar" if events else None,"asOf":datetime.now(timezone.utc).isoformat(),"errors":errors}
    with _LOCK:_EVENT_CACHE=(now,result)
    return result


def overview(timeframe: str="5m", refresh: bool=False) -> dict:
    instruments={key:fetch_instrument(key,timeframe,refresh) for key in _INSTRUMENTS}
    retail={k:{"instrument":k,"label":label,"quote":None,"provider":None,"asOf":None,"stale":True,"status":"Unavailable: no configured, verified retail gold rate provider"} for k,label in (("GOLD_24K_INR","India retail gold 24K"),("GOLD_22K_INR","India retail gold 22K"))}
    fx=instruments["USDINR"]["quote"]; spot=instruments["XAUUSD"]["quote"]
    spot_stale=bool(instruments["XAUUSD"].get("stale")); fx_stale=bool(instruments["USDINR"].get("stale"))
    implied_inr_per_10g=round(float(spot["price"])*float(fx["price"])*10/31.1034768,2) if spot and fx else None
    india_market={
        "impliedSpotEquivalentInrPer10g":implied_inr_per_10g,
        "stale":spot_stale or fx_stale,
        "asOf":min([instruments[key].get("asOf") for key in ("XAUUSD","USDINR") if instruments[key].get("asOf")],default=None),
        "basis":"XAU/USD × USD/INR converted from one troy ounce to 10 grams",
        "disclaimer":"Calculated international spot equivalent only. Excludes import duty, GST, local premium and making charges; it is not an MCX or retail quote.",
    }
    news=fetch_news(20,refresh)
    events=fetch_economic_events(refresh)
    coverage_missing=[]
    for key,value in instruments.items():
        if value["quote"] is None: coverage_missing.append(f"{key} price data")
    coverage_missing.extend(["India 24K retail rate provider not configured","India 22K retail rate provider not configured"])
    signal=[]
    for key in ("XAUUSD","MCX_GOLD","MCX_GOLD_MINI"):
        data=instruments[key]; tech=data.get("technical") or {}; quote=data.get("quote") or {}
        if quote and tech.get("status")=="available":
            direction="bullish" if tech.get("trend")=="Bullish" else "bearish" if tech.get("trend")=="Bearish" else "neutral"
            signal.append({"instrument":key,"direction":direction,"setup":"Trend and momentum context","status":"Research context only; no order instruction","evidence":[f"Trend: {tech.get('trend')}",f"RSI-14: {tech.get('rsi14')}",f"MACD: {tech.get('macd')}"]})
    score=None; score_label="Unavailable"; components={"technical":None,"news":None,"usdInrDollar":None,"economicEvents":None,"volatilityMomentum":None}
    score_missing=[]
    gold=instruments["XAUUSD"]; tech=gold.get("technical") or {}; change=(gold.get("quote") or {}).get("changePct")
    valid_news=[a.get("analysis") for a in news["articles"] if a.get("analysis") and a["analysis"].get("sentiment")]
    if tech.get("status")=="available":
        components["technical"]=75 if tech.get("trend")=="Bullish" else 25 if tech.get("trend")=="Bearish" else 50
        components["volatilityMomentum"]=70 if (tech.get("rsi14") or 50)>55 else 30 if (tech.get("rsi14") or 50)<45 else 50
    if valid_news:
        sentiment_values={"strongly_bullish":100,"bullish":75,"neutral":50,"bearish":25,"strongly_bearish":0}
        components["news"]=round(sum(sentiment_values.get(a["sentiment"],50) for a in valid_news)/len(valid_news),1)
    if fx and spot:
        fx_change=instruments["USDINR"]["quote"].get("changePct")
        components["usdInrDollar"]=70 if fx_change is not None and fx_change>0 else 30 if fx_change is not None and fx_change<0 else 50
    if events["status"]=="available":
        future=[e for e in events["events"] if datetime.fromisoformat(e["scheduledAt"].replace("Z","+00:00")).timestamp()>time.time()]
        components["economicEvents"]=50
        if any(e["importance"]=="high" and (datetime.fromisoformat(e["scheduledAt"].replace("Z","+00:00")).timestamp()-time.time())<86400 for e in future): components["economicEvents"]=45
    critical_stale=any(instruments[k].get("quote") is None or instruments[k].get("stale") for k in ("XAUUSD","USDINR"))
    if not news["articles"] or news["ai"].get("provider")=="none": score_missing.append("AI news analysis")
    if events["status"]!="available": score_missing.append("official economic calendar data")
    if tech.get("status")!="available" or tech.get("rsi14") is None: score_missing.append("XAU/USD trend and momentum indicators")
    if not fx or not spot: score_missing.append("XAU/USD and USD/INR prices")
    if critical_stale: score_missing.append("fresh XAU/USD and USD/INR prices")
    if not score_missing and all(v is not None for v in components.values()):
        score=round(sum(components[k]*w for k,w in (("technical",.35),("news",.30),("usdInrDollar",.15),("economicEvents",.10),("volatilityMomentum",.10))))
        score_label="Strong Bullish" if score>=80 else "Bullish" if score>=60 else "Neutral" if score>=41 else "Bearish" if score>=21 else "Strong Bearish"
    return {"instruments":instruments,"indiaMarket":india_market,"dataCoverageIssues":sorted(set(coverage_missing)),"retailGold":retail,"news":news,"economicEvents":events,"signals":signal,"intelligenceScore":{"score":score,"label":score_label,"components":components,"weights":{"technical":35,"news":30,"usdInrDollar":15,"economicEvents":10,"volatilityMomentum":10},"missingData":sorted(set(score_missing)),"asOf":datetime.now(timezone.utc).isoformat(),"explanation":"India-focused context score combining global spot gold, USD/INR, sourced news and official events. It is not an MCX quote or a probability of trading success." if score is not None else "Score withheld because required sourced inputs are unavailable or stale."},"asOf":datetime.now(timezone.utc).isoformat()}
