import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { asyncHandler } from '../../middleware/errors.js';
import { validateQuery } from '../../middleware/validate.js';
import { tryNormalizeSymbol, normalizeSymbol } from '../../utils/symbols.js';
import { getCandles, getMarketStatus, getQuote, getQuotes } from '../market/quoteService.js';
import { istNow, quoteTtlMs } from '../market/marketClock.js';
import { searchStocks } from '../pythonClient.js';
import { openSse } from '../sse.js';

const router = Router();
const searchCache = new Map<string, { at: number; data: unknown }>();
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;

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
    res.json(await getCandles(req.params.symbol, interval, range));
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

    const sse = openSse(req, res);
    let inFlight = false;
    const tick = async () => {
      if (inFlight || sse.closed) return;
      inFlight = true;
      try {
        const payload = await getQuotes(symbols);
        sse.send('quotes', { ...payload, fetchedAt: new Date().toISOString() });
      } catch (error) {
        sse.send('error', { message: error instanceof Error ? error.message : 'Quote stream failed' });
      } finally {
        inFlight = false;
      }
    };

    await tick();
    const interval = setInterval(() => void tick(), Math.max(3000, env.QUOTE_POLL_INTERVAL_MS));
    interval.unref?.();
    req.on('close', () => clearInterval(interval));
    res.on('close', () => clearInterval(interval));
    sse.send('meta', { symbols, pollIntervalMs: Math.max(3000, env.QUOTE_POLL_INTERVAL_MS), quoteTtlMs: quoteTtlMs() });
  }),
);

export default router;
