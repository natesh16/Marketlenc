"""India national, financial, and market news aggregator split by section.

Fetches direct, no-key Indian financial and national RSS feeds (The Economic Times,
Mint, Business Standard, The Hindu) with Google News RSS fallback, attribution,
deduplication, chronological sorting, and short-lived caching.
"""
from __future__ import annotations

import threading
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import quote_plus, urlparse

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from providers.news_sentiment import analyze_headline_sentiment, summarize_sentiments

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
INDIA_NEWS_TTL_SECONDS = 10 * 60
_LOCK = threading.Lock()
_SECTION_CACHE: dict[str, tuple[float, dict]] = {}

NEWS_SECTIONS: list[dict] = [
    {
        "id": "markets",
        "title": "Markets & Indices",
        "description": "Nifty 50, Sensex, NSE/BSE trading, FII/DII flows, and sector moves.",
        "feeds": [
            {"publisher": "The Economic Times", "url": "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms"},
            {"publisher": "Mint", "url": "https://www.livemint.com/rss/markets"},
            {"publisher": "Business Standard", "url": "https://www.business-standard.com/rss/markets-106.rss"},
        ],
        "fallback_query": "Nifty 50 OR Sensex OR NSE BSE stock market India",
    },
    {
        "id": "economy",
        "title": "Finance, RBI & Economy",
        "description": "RBI monetary policy, repo rate, banking, inflation, GDP, and fiscal updates.",
        "feeds": [
            {"publisher": "The Economic Times", "url": "https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms"},
            {"publisher": "Mint", "url": "https://www.livemint.com/rss/economy"},
            {"publisher": "Business Standard", "url": "https://www.business-standard.com/rss/finance-103.rss"},
            {"publisher": "The Hindu", "url": "https://www.thehindu.com/business/Economy/feeder/default.rss"},
        ],
        "fallback_query": "RBI monetary policy repo rate India inflation GDP economy",
    },
    {
        "id": "corporate",
        "title": "Corporate & Earnings",
        "description": "Quarterly results, IPOs, mergers, acquisitions, dividends, and India Inc.",
        "feeds": [
            {"publisher": "Mint", "url": "https://www.livemint.com/rss/companies"},
            {"publisher": "The Economic Times", "url": "https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms"},
        ],
        "fallback_query": "India corporate earnings quarterly results IPO NSE BSE",
    },
    {
        "id": "national",
        "title": "National & Policy",
        "description": "India national news, Union Budget, SEBI regulations, tax, and government policy.",
        "feeds": [
            {"publisher": "The Hindu", "url": "https://www.thehindu.com/news/national/feeder/default.rss"},
            {"publisher": "The Economic Times", "url": "https://economictimes.indiatimes.com/news/india/rssfeeds/81582957.cms"},
            {"publisher": "Mint", "url": "https://www.livemint.com/rss/news"},
            {"publisher": "Business Standard", "url": "https://www.business-standard.com/rss/economy-policy-102.rss"},
        ],
        "fallback_query": "India national news Union Budget SEBI GST government policy",
    },
    {
        "id": "commodities",
        "title": "Commodities & Global Cues",
        "description": "Gold, crude oil, USD/INR forex, and global market cues impacting India.",
        "feeds": [
            {"publisher": "The Economic Times", "url": "https://economictimes.indiatimes.com/markets/commodities/rssfeeds/1808152121.cms"},
            {"publisher": "Mint", "url": "https://www.livemint.com/rss/money"},
        ],
        "fallback_query": "gold price India crude oil USD INR forex global markets",
    },
]

_SECTION_IDS = {s["id"] for s in NEWS_SECTIONS}


def _http_session() -> requests.Session:
    session = requests.Session()
    retry = Retry(total=2, backoff_factor=0.35, status_forcelist=(429, 500, 502, 503, 504))
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session


def _safe_http_url(raw: str) -> str:
    try:
        parsed = urlparse(raw.strip())
        return raw.strip() if parsed.scheme in ("http", "https") and parsed.netloc else ""
    except Exception:
        return ""


def _clean_headline(title: str, publisher: str) -> str:
    cleaned = " ".join(title.split()).strip()
    pub = " ".join(publisher.split()).strip()
    if pub and cleaned.endswith(f" - {pub}"):
        cleaned = cleaned[: -(len(pub) + 3)].strip()
    return cleaned


def _parse_pub_date(raw: str) -> tuple[str, float]:
    if not raw:
        return "", 0.0
    try:
        dt = parsedate_to_datetime(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        dt_utc = dt.astimezone(timezone.utc)
        return dt_utc.isoformat(), dt_utc.timestamp()
    except Exception:
        return raw, 0.0


def _fetch_rss_feed(url: str, default_publisher: str, cutoff: datetime) -> list[dict]:
    with _http_session() as session:
        resp = session.get(
            url,
            headers={"User-Agent": UA, "Accept": "application/rss+xml, application/xml, text/xml, */*"},
            timeout=10,
        )
        resp.raise_for_status()
    root = ET.fromstring(resp.content)
    items: list[dict] = []
    for node in root.findall(".//item"):
        raw_title = node.findtext("title") or ""
        link = _safe_http_url(node.findtext("link") or "")
        pub_raw = (node.findtext("pubDate") or "").strip()
        source_el = node.find("source")
        publisher = (
            (source_el.text or "").strip()
            if source_el is not None and source_el.text
            else default_publisher
        )
        title = _clean_headline(raw_title, publisher)
        if not title or not link:
            continue
        published_iso, ts = _parse_pub_date(pub_raw)
        if ts and ts < cutoff.timestamp():
            continue
        items.append(
            {
                "title": title,
                "url": link,
                "publisher": publisher,
                "published_at": published_iso or pub_raw,
                "published_ts": ts,
                "source": default_publisher,
            }
        )
    return items


def _fetch_section_uncached(section_def: dict, limit: int = 12) -> dict:
    cutoff = datetime.now(timezone.utc) - timedelta(days=7)
    collected: list[dict] = []
    seen_titles: set[str] = set()
    errors: list[str] = []

    def add_rows(rows: list[dict]) -> None:
        for row in rows:
            norm_title = row["title"].lower()
            if norm_title in seen_titles:
                continue
            seen_titles.add(norm_title)
            collected.append(row)

    feeds = section_def.get("feeds", [])
    with ThreadPoolExecutor(max_workers=max(1, len(feeds))) as feed_pool:
        futures = [
            (feed["publisher"], feed_pool.submit(_fetch_rss_feed, feed["url"], feed["publisher"], cutoff))
            for feed in feeds
        ]
        for publisher, fut in futures:
            try:
                add_rows(fut.result())
            except Exception as exc:
                errors.append(f"{publisher}: {str(exc)[:100]}")

    if len(collected) < 3 and section_def.get("fallback_query"):
        google_url = (
            "https://news.google.com/rss/search?q="
            + quote_plus(f"{section_def['fallback_query']} when:7d")
            + "&hl=en-IN&gl=IN&ceid=IN:en"
        )
        try:
            add_rows(_fetch_rss_feed(google_url, "Google News RSS", cutoff))
        except Exception as exc:
            errors.append(f"Google News: {str(exc)[:100]}")

    collected.sort(key=lambda item: item.get("published_ts") or 0.0, reverse=True)
    trimmed = [
        {
            "title": item["title"],
            "url": item["url"],
            "publisher": item["publisher"],
            "published_at": item["published_at"],
            "source": item["source"],
            "section": section_def["id"],
            "sentiment": analyze_headline_sentiment(item["title"]),
        }
        for item in collected[: max(1, min(limit, 30))]
    ]
    return {
        "id": section_def["id"],
        "title": section_def["title"],
        "description": section_def["description"],
        "count": len(trimmed),
        "status": "success" if trimmed else ("; ".join(errors) or "no recent articles"),
        "sentiment_summary": summarize_sentiments(trimmed),
        "items": trimmed,
    }


def fetch_india_news_sections(
    section: str = "all",
    limit: int = 12,
    force_refresh: bool = False,
) -> dict:
    """Gather India national, financial, and market news grouped by section."""
    target = (section or "all").strip().lower()
    if target != "all" and target not in _SECTION_IDS:
        raise ValueError(f"Unknown news section '{section}'. Valid options: all, {', '.join(sorted(_SECTION_IDS))}")

    safe_limit = max(1, min(int(limit), 30))
    cache_key = f"{target}:{safe_limit}"
    now = time.time()

    if not force_refresh:
        with _LOCK:
            hit = _SECTION_CACHE.get(cache_key)
            if hit and now - hit[0] < INDIA_NEWS_TTL_SECONDS:
                return {**hit[1], "cache": "memory"}

    defs = NEWS_SECTIONS if target == "all" else [s for s in NEWS_SECTIONS if s["id"] == target]

    if len(defs) == 1:
        sections = [_fetch_section_uncached(defs[0], limit=safe_limit)]
    else:
        with ThreadPoolExecutor(max_workers=len(defs)) as pool:
            sections = list(pool.map(lambda s: _fetch_section_uncached(s, limit=safe_limit + 4), defs))

        # Deduplicate across sections so each section shows distinct stories.
        global_seen: set[str] = set()
        for sec in sections:
            unique_items = []
            for item in sec["items"]:
                norm = item["title"].lower()
                if norm in global_seen:
                    continue
                global_seen.add(norm)
                unique_items.append(item)
                if len(unique_items) >= safe_limit:
                    break
            sec["items"] = unique_items
            sec["count"] = len(unique_items)
            sec["sentiment_summary"] = summarize_sentiments(unique_items)

    all_items = [item for sec in sections for item in sec["items"]]
    payload = {
        "region": "India",
        "source": "The Economic Times, Mint, Business Standard & The Hindu (RSS)",
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "cache": "live",
        "market_sentiment": summarize_sentiments(all_items),
        "sections": sections,
    }

    with _LOCK:
        _SECTION_CACHE[cache_key] = (now, payload)

    return payload
