import { logger } from '../../utils/logger.js';
import { analyzeHeadlineSentiment, summarizeSentiments } from './newsSentiment.js';
import type { IndiaNewsPayload, IndiaNewsSection, PythonNewsItem } from '../pythonClient.js';

interface FeedDef {
  publisher: string;
  url: string;
}

interface SectionDef {
  id: string;
  title: string;
  description: string;
  feeds: FeedDef[];
  fallbackQuery: string;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const NEWS_SECTIONS: SectionDef[] = [
  {
    id: 'markets',
    title: 'Markets & Indices',
    description: 'Nifty 50, Sensex, NSE/BSE trading, FII/DII flows, and sector moves.',
    feeds: [
      { publisher: 'The Economic Times', url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms' },
      { publisher: 'Mint', url: 'https://www.livemint.com/rss/markets' },
      { publisher: 'Business Standard', url: 'https://www.business-standard.com/rss/markets-106.rss' },
    ],
    fallbackQuery: 'Nifty 50 OR Sensex OR NSE BSE stock market India',
  },
  {
    id: 'economy',
    title: 'Finance, RBI & Economy',
    description: 'RBI monetary policy, repo rate, banking, inflation, GDP, and fiscal updates.',
    feeds: [
      { publisher: 'The Economic Times', url: 'https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms' },
      { publisher: 'Mint', url: 'https://www.livemint.com/rss/economy' },
      { publisher: 'Business Standard', url: 'https://www.business-standard.com/rss/finance-103.rss' },
      { publisher: 'The Hindu', url: 'https://www.thehindu.com/business/Economy/feeder/default.rss' },
    ],
    fallbackQuery: 'RBI monetary policy repo rate India inflation GDP economy',
  },
  {
    id: 'corporate',
    title: 'Corporate & Earnings',
    description: 'Quarterly results, IPOs, mergers, acquisitions, dividends, and India Inc.',
    feeds: [
      { publisher: 'Mint', url: 'https://www.livemint.com/rss/companies' },
      { publisher: 'The Economic Times', url: 'https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms' },
    ],
    fallbackQuery: 'India corporate earnings quarterly results IPO NSE BSE',
  },
  {
    id: 'national',
    title: 'National & Policy',
    description: 'India national news, Union Budget, SEBI regulations, tax, and government policy.',
    feeds: [
      { publisher: 'The Hindu', url: 'https://www.thehindu.com/news/national/feeder/default.rss' },
      { publisher: 'The Economic Times', url: 'https://economictimes.indiatimes.com/news/india/rssfeeds/81582957.cms' },
      { publisher: 'Mint', url: 'https://www.livemint.com/rss/news' },
      { publisher: 'Business Standard', url: 'https://www.business-standard.com/rss/economy-policy-102.rss' },
    ],
    fallbackQuery: 'India national news Union Budget SEBI GST government policy',
  },
  {
    id: 'commodities',
    title: 'Commodities & Global Cues',
    description: 'Gold, crude oil, USD/INR forex, and global market cues impacting India.',
    feeds: [
      { publisher: 'The Economic Times', url: 'https://economictimes.indiatimes.com/markets/commodities/rssfeeds/1808152121.cms' },
      { publisher: 'Mint', url: 'https://www.livemint.com/rss/money' },
    ],
    fallbackQuery: 'gold price India crude oil USD INR forex global markets',
  },
];

function decodeXml(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function readTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? decodeXml(match[1]) : '';
}

function safeHttpUrl(raw: string): string {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function cleanHeadline(title: string, publisher: string): string {
  const normalized = title.replace(/\s+/g, ' ').trim();
  const pub = publisher.replace(/\s+/g, ' ').trim();
  if (pub && normalized.endsWith(` - ${pub}`)) {
    return normalized.slice(0, -(pub.length + 3)).trim();
  }
  return normalized;
}

async function fetchRssFeed(url: string, defaultPublisher: string, cutoffMs: number): Promise<Array<PythonNewsItem & { ts: number }>> {
  const response = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'application/rss+xml, application/xml, text/xml, */*',
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const xml = await response.text();
  const items: Array<PythonNewsItem & { ts: number }> = [];
  const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  for (const block of itemMatches) {
    const rawTitle = readTag(block, 'title');
    const link = safeHttpUrl(readTag(block, 'link'));
    const pubRaw = readTag(block, 'pubDate');
    const publisher = readTag(block, 'source') || defaultPublisher;
    const title = cleanHeadline(rawTitle, publisher);
    if (!title || !link) continue;
    const parsedTs = pubRaw ? Date.parse(pubRaw) : NaN;
    const ts = Number.isFinite(parsedTs) ? parsedTs : 0;
    if (ts && ts < cutoffMs) continue;
    items.push({
      title,
      url: link,
      publisher,
      published_at: ts ? new Date(ts).toISOString() : pubRaw,
      source: defaultPublisher,
      ts,
    });
  }
  return items;
}

async function fetchSection(def: SectionDef, limit: number): Promise<IndiaNewsSection> {
  const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const collected: Array<PythonNewsItem & { ts: number }> = [];
  const seen = new Set<string>();
  const errors: string[] = [];

  const addRows = (rows: Array<PythonNewsItem & { ts: number }>) => {
    for (const row of rows) {
      const key = row.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(row);
    }
  };

  const results = await Promise.allSettled(def.feeds.map((feed) => fetchRssFeed(feed.url, feed.publisher, cutoffMs)));
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      addRows(res.value);
    } else {
      errors.push(`${def.feeds[idx].publisher}: ${res.reason instanceof Error ? res.reason.message : String(res.reason)}`);
    }
  });

  if (collected.length < 3 && def.fallbackQuery) {
    const googleUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(`${def.fallbackQuery} when:7d`)}&hl=en-IN&gl=IN&ceid=IN:en`;
    try {
      addRows(await fetchRssFeed(googleUrl, 'Google News RSS', cutoffMs));
    } catch (error) {
      errors.push(`Google News: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  collected.sort((a, b) => b.ts - a.ts);
  const items: PythonNewsItem[] = collected.slice(0, limit).map(({ ts: _ts, ...item }) => ({
    ...item,
    section: def.id,
    sentiment: analyzeHeadlineSentiment(item.title),
  }));

  return {
    id: def.id,
    title: def.title,
    description: def.description,
    count: items.length,
    status: items.length > 0 ? 'success' : errors[0] || 'no recent articles',
    sentiment_summary: summarizeSentiments(items),
    items,
  };
}

export async function fetchIndiaNewsFallback(options: {
  section?: string;
  limit?: number;
} = {}): Promise<IndiaNewsPayload> {
  const target = (options.section || 'all').trim().toLowerCase();
  const limit = Math.max(1, Math.min(options.limit ?? 12, 30));
  const defs = target === 'all' ? NEWS_SECTIONS : NEWS_SECTIONS.filter((s) => s.id === target);
  const sections = await Promise.all(defs.map((def) => fetchSection(def, target === 'all' ? limit + 4 : limit)));

  if (target === 'all') {
    const globalSeen = new Set<string>();
    for (const sec of sections) {
      const unique: PythonNewsItem[] = [];
      for (const item of sec.items) {
        const key = item.title.toLowerCase();
        if (globalSeen.has(key)) continue;
        globalSeen.add(key);
        unique.push(item);
        if (unique.length >= limit) break;
      }
      sec.items = unique;
      sec.count = unique.length;
      sec.sentiment_summary = summarizeSentiments(unique);
    }
  }

  const allItems = sections.flatMap((sec) => sec.items);
  logger.info('india_news_fallback_served', { section: target, count: allItems.length });

  return {
    region: 'India',
    source: 'The Economic Times, Mint, Business Standard & The Hindu (RSS)',
    fetched_at: new Date().toISOString(),
    cache: 'node-fallback',
    market_sentiment: summarizeSentiments(allItems),
    sections,
  };
}
