import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { asyncHandler, AppError } from '../../middleware/errors.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { logger } from '../../utils/logger.js';
import { tryNormalizeSymbol, normalizeSymbol } from '../../utils/symbols.js';
import { getCandles, getMarketStatus, getQuote, getQuotes } from '../market/quoteService.js';
import { istNow, quoteTtlMs } from '../market/marketClock.js';
import { fetchIndiaNewsFallback } from './indiaNewsFallback.js';
import { searchStocksFallback } from './marketSearchFallback.js';
import { fetchIndiaNewsSections, fetchIndiaOverview, fetchNseIntelligence, fetchNseStockAnalytics, searchStocks, translateNewsTexts, type IndiaOverviewPayload, type StockSearchResult } from '../pythonClient.js';
import { openSse } from '../sse.js';

const router = Router();
const searchCache = new Map<string, { at: number; data: { results: StockSearchResult[] } }>();
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const EMPTY_SEARCH_CACHE_TTL_MS = 15 * 1000;
const indiaNewsCache = new Map<string, { at: number; data: unknown }>();
const INDIA_NEWS_CACHE_TTL_MS = 5 * 60 * 1000;
const nseStockCache = new Map<string, { at: number; data: unknown }>();
let nseIntelCache: { at: number; data: Record<string, unknown> } | null = null;
const NSE_CACHE_TTL_MS = 3 * 60 * 1000;
const translateCache = new Map<string, { at: number; text: string }>();
const TRANSLATE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let indiaOverviewCache: { at: number; data: IndiaOverviewPayload } | null = null;
let inFlightIndiaOverview: Promise<IndiaOverviewPayload> | null = null;

async function getIndiaOverviewCached(refresh = false): Promise<IndiaOverviewPayload> {
  const ttl = quoteTtlMs();
  const now = Date.now();
  if (!refresh && indiaOverviewCache && now - indiaOverviewCache.at < ttl) {
    return { ...indiaOverviewCache.data, cache: 'server-memory' };
  }
  if (!refresh && inFlightIndiaOverview) {
    return inFlightIndiaOverview;
  }
  let task: Promise<IndiaOverviewPayload> | null = null;
  task = (async () => {
    try {
      const fresh = await fetchIndiaOverview(refresh);
      indiaOverviewCache = { at: Date.now(), data: fresh };
      return fresh;
    } catch (error) {
      if (indiaOverviewCache) {
        logger.warn('india_overview_stale_fallback', { error: error instanceof Error ? error.message : String(error) });
        return {
          ...indiaOverviewCache.data,
          cache: 'stale-memory',
          indices: indiaOverviewCache.data.indices.map((item) => ({ ...item, is_stale: true })),
          stocks: indiaOverviewCache.data.stocks.map((item) => ({ ...item, is_stale: true })),
        };
      }
      throw error;
    } finally {
      if (inFlightIndiaOverview === task) inFlightIndiaOverview = null;
    }
  })();
  if (!refresh) inFlightIndiaOverview = task;
  return task;
}

router.get(
  '/news/india',
  validateQuery(
    z.object({
      section: z.enum(['all', 'markets', 'economy', 'corporate', 'national', 'commodities']).optional().default('all'),
      limit: z.coerce.number().int().min(1).max(30).optional().default(12),
      refresh: z.enum(['true', 'false']).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const section = String(req.query.section ?? 'all');
    const limit = Number(req.query.limit ?? 12);
    const refresh = req.query.refresh === 'true';
    const key = `${section}:${limit}`;
    const now = Date.now();
    const hit = indiaNewsCache.get(key);
    if (!refresh && hit && now - hit.at < INDIA_NEWS_CACHE_TTL_MS) {
      return res.json({ ...(hit.data as Record<string, unknown>), cache: 'server-memory' });
    }
    let data: unknown;
    try {
      data = await fetchIndiaNewsSections({ section, limit, refresh });
    } catch (error) {
      if (error instanceof AppError && (error.code === 'python_unavailable' || error.code === 'python_timeout')) {
        logger.warn('india_news_python_fallback', { reason: error.code });
        data = await fetchIndiaNewsFallback({ section, limit });
      } else {
        throw error;
      }
    }
    indiaNewsCache.set(key, { at: now, data });
    res.json(data);
  }),
);

async function translateViaGtxFallback(texts: string[], source: string, target: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all(
    texts.map(async (text) => {
      try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(source)}&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
        const resp = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(6000) });
        if (!resp.ok) return;
        const json = (await resp.json()) as unknown;
        if (Array.isArray(json) && Array.isArray(json[0])) {
          const joined = (json[0] as unknown[])
            .map((part) => (Array.isArray(part) && typeof part[0] === 'string' ? part[0] : ''))
            .join('')
            .trim();
          if (joined) out[text] = joined;
        }
      } catch {
        // Ignore per-item fallback errors.
      }
    }),
  );
  return out;
}

router.post(
  '/news/translate',
  validateBody(
    z.object({
      texts: z.array(z.string().min(1).max(600)).min(1).max(80),
      source: z.enum(['en', 'ta']).optional().default('en'),
      target: z.enum(['ta', 'en']).optional().default('ta'),
    }),
  ),
  asyncHandler(async (req, res) => {
    const body = req.body as { texts: string[]; source: 'en' | 'ta'; target: 'ta' | 'en' };
    const unique = [...new Set(body.texts.map((t) => t.trim()).filter(Boolean))];
    if (body.source === body.target) {
      return res.json({
        source: body.source,
        target: body.target,
        translations: Object.fromEntries(unique.map((t) => [t, t])),
        provider: 'identity',
      });
    }

    const now = Date.now();
    const translations: Record<string, string> = {};
    const missing: string[] = [];
    for (const item of unique) {
      const key = `${body.source}:${body.target}:${item}`;
      const hit = translateCache.get(key);
      if (hit && now - hit.at < TRANSLATE_CACHE_TTL_MS) {
        translations[item] = hit.text;
      } else {
        missing.push(item);
      }
    }

    let provider = 'server-cache';
    if (missing.length > 0) {
      let fresh: Record<string, string> = {};
      try {
        const result = await translateNewsTexts({ texts: missing, source: body.source, target: body.target });
        fresh = result.translations ?? {};
        provider = result.provider ?? 'python-service';
      } catch (error) {
        if (error instanceof AppError && (error.code === 'python_unavailable' || error.code === 'python_timeout')) {
          logger.warn('news_translate_fallback', { reason: error.code });
          fresh = await translateViaGtxFallback(missing, body.source, body.target);
          provider = 'node-gtx-fallback';
        } else {
          throw error;
        }
      }
      for (const [orig, translated] of Object.entries(fresh)) {
        if (!translated) continue;
        translations[orig] = translated;
        if (translateCache.size >= 2500) {
          const oldest = translateCache.keys().next().value;
          if (oldest !== undefined) translateCache.delete(oldest);
        }
        translateCache.set(`${body.source}:${body.target}:${orig}`, { at: Date.now(), text: translated });
      }
    }

    res.json({
      source: body.source,
      target: body.target,
      translations,
      provider,
    });
  }),
);

router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const key = q.toUpperCase();
    const now = Date.now();
    const hit = searchCache.get(key);
    if (hit) {
      const ttl = hit.data.results.length > 0 ? SEARCH_CACHE_TTL_MS : EMPTY_SEARCH_CACHE_TTL_MS;
      if (now - hit.at < ttl) {
        return res.json(hit.data);
      }
    }

    let data: { results: StockSearchResult[] };
    try {
      data = await searchStocks(q);
      if (!data.results || (q.length >= 2 && data.results.length === 0)) {
        const fb = await searchStocksFallback(q);
        if (fb.results.length > 0) data = fb;
      }
    } catch (error) {
      logger.warn('market_search_python_fallback', {
        query: q,
        error: error instanceof Error ? error.message : String(error),
      });
      data = await searchStocksFallback(q);
    }

    if (searchCache.size >= 200) {
      const oldestKey = searchCache.keys().next().value;
      if (oldestKey !== undefined) searchCache.delete(oldestKey);
    }
    searchCache.set(key, { at: now, data });
    res.json(data);
  }),
);

router.get(
  '/status',
  asyncHandler(async (_req, res) => {
    res.json(await getMarketStatus());
  }),
);

router.get(
  '/india-overview',
  asyncHandler(async (req, res) => {
    const refresh = req.query.refresh === 'true';
    res.json(await getIndiaOverviewCached(refresh));
  }),
);

router.get(
  '/nse-intelligence',
  asyncHandler(async (req, res) => {
    const refresh = req.query.refresh === 'true';
    const now = Date.now();
    if (!refresh && nseIntelCache && now - nseIntelCache.at < NSE_CACHE_TTL_MS) {
      return res.json({ ...nseIntelCache.data, cache: 'server-memory' });
    }
    try {
      const payload = await fetchNseIntelligence(refresh);
      nseIntelCache = { at: Date.now(), data: payload };
      return res.json(payload);
    } catch (error) {
      logger.warn('nse_intelligence_unavailable', { error: error instanceof Error ? error.message : String(error) });
      if (nseIntelCache) {
        return res.json({ ...nseIntelCache.data, cache: 'stale-memory' });
      }
      return res.json({
        fii_dii: [],
        gainers: [],
        losers: [],
        most_active: [],
        sector_indices: [],
        breadth: {},
        sources: [],
        fetched_at: new Date().toISOString(),
        unavailable: true,
      });
    }
  }),
);

router.get(
  '/nse-stock/:symbol',
  asyncHandler(async (req, res) => {
    const clean = req.params.symbol.trim().toUpperCase();
    const now = Date.now();
    const hit = nseStockCache.get(clean);
    if (hit && now - hit.at < 5 * 60 * 1000) {
      return res.json(hit.data);
    }
    try {
      const payload = await fetchNseStockAnalytics(clean);
      if (nseStockCache.size >= 150) {
        const oldest = nseStockCache.keys().next().value;
        if (oldest !== undefined) nseStockCache.delete(oldest);
      }
      nseStockCache.set(clean, { at: now, data: payload });
      return res.json(payload);
    } catch (error) {
      logger.warn('nse_stock_analytics_unavailable', { symbol: clean, error: error instanceof Error ? error.message : String(error) });
      return res.json({ symbol: clean, available: false, delivery_history: [], sources: [] });
    }
  }),
);

router.get(
  '/stream/india-overview',
  asyncHandler(async (req, res) => {
    const sse = openSse(req, res);
    let inFlight = false;
    const tick = async () => {
      if (inFlight || sse.closed) return;
      inFlight = true;
      try {
        const payload = await getIndiaOverviewCached(false);
        sse.send('overview', payload);
      } catch (error) {
        sse.send('error', { message: error instanceof Error ? error.message : 'India overview stream failed' });
      } finally {
        inFlight = false;
      }
    };
    await tick();
    const pollMs = Math.max(15_000, env.QUOTE_POLL_INTERVAL_MS);
    const interval = setInterval(() => void tick(), pollMs);
    interval.unref?.();
    req.on('close', () => clearInterval(interval));
    res.on('close', () => clearInterval(interval));
  }),
);

router.get(
  '/quotes',
  validateQuery(
    z.object({
      symbols: z.string().min(1, 'symbols is required'),
      force: z.enum(['true', 'false']).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const symbols = String(req.query.symbols)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    const invalid = symbols.filter((symbol) => !tryNormalizeSymbol(symbol));
    if (invalid.length) {
      return res.status(422).json({
        error: { code: 'invalid_symbol', message: `Invalid symbol(s): ${invalid.join(', ')}` },
      });
    }
    const payload = await getQuotes(symbols, { force: req.query.force === 'true' });
    res.json({ ...payload, fetchedAt: new Date().toISOString() });
  }),
);

router.get(
  '/quotes/:symbol',
  asyncHandler(async (req, res) => {
    const quote = await getQuote(normalizeSymbol(req.params.symbol));
    res.json({ quote, marketState: istNow().state });
  }),
);

router.get(
  '/quotes/:symbol/candles',
  asyncHandler(async (req, res) => {
    const interval = typeof req.query.interval === 'string' ? req.query.interval : '5m';
    const range = typeof req.query.range === 'string' ? req.query.range : '1d';
    const force = req.query.force === 'true' || req.query.refresh === 'true';
    res.json(await getCandles(req.params.symbol, interval, range, { force }));
  }),
);

router.get(
  '/stream/quotes',
  asyncHandler(async (req, res) => {
    const raw = String(req.query.symbols ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    const symbols = [...new Set(raw.map((item) => tryNormalizeSymbol(item)).filter(Boolean))] as string[];
    if (!symbols.length) {
      return res.status(422).json({ error: { code: 'invalid_symbol', message: 'Provide at least one symbol' } });
    }

    const requestedInterval = Number(req.query.intervalMs);
    const pollIntervalMs = Number.isFinite(requestedInterval)
      ? Math.max(1000, Math.min(60_000, Math.floor(requestedInterval)))
      : istNow().isOpen
        ? 2000
        : Math.max(3000, env.QUOTE_POLL_INTERVAL_MS);
    const fastMode = pollIntervalMs <= 2000;

    const sse = openSse(req, res);
    let inFlight = false;
    const tick = async () => {
      if (inFlight || sse.closed) return;
      inFlight = true;
      try {
        const payload = await getQuotes(symbols, {
          maxAgeMs: pollIntervalMs,
          includeTechnicals: !fastMode,
        });
        sse.send('quotes', { ...payload, fetchedAt: new Date().toISOString() });
      } catch (error) {
        sse.send('error', { message: error instanceof Error ? error.message : 'Quote stream failed' });
      } finally {
        inFlight = false;
      }
    };

    await tick();
    const interval = setInterval(() => void tick(), pollIntervalMs);
    interval.unref?.();
    req.on('close', () => clearInterval(interval));
    res.on('close', () => clearInterval(interval));
    sse.send('meta', { symbols, pollIntervalMs, quoteTtlMs: fastMode ? pollIntervalMs : quoteTtlMs() });
  }),
);

export default router;
