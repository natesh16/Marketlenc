import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { asyncHandler, AppError } from '../../middleware/errors.js';
import { validateQuery } from '../../middleware/validate.js';
import { logger } from '../../utils/logger.js';
import { tryNormalizeSymbol, normalizeSymbol } from '../../utils/symbols.js';
import { getCandles, getMarketStatus, getQuote, getQuotes } from '../market/quoteService.js';
import { istNow, quoteTtlMs } from '../market/marketClock.js';
import { fetchIndiaNewsFallback } from './indiaNewsFallback.js';
import { fetchIndiaNewsSections, fetchIndiaOverview, searchStocks, type IndiaOverviewPayload } from '../pythonClient.js';
import { openSse } from '../sse.js';

const router = Router();
const searchCache = new Map<string, { at: number; data: unknown }>();
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const indiaNewsCache = new Map<string, { at: number; data: unknown }>();
const INDIA_NEWS_CACHE_TTL_MS = 5 * 60 * 1000;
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

router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const key = q.toUpperCase();
    const now = Date.now();
    const hit = searchCache.get(key);
    if (hit && now - hit.at < SEARCH_CACHE_TTL_MS) {
      return res.json(hit.data);
    }
    const data = await searchStocks(q);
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
