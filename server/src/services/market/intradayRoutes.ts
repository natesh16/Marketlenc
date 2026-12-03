import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { Watchlist } from '../../models/Watchlist.js';
import { normalizeSymbol, tryNormalizeSymbol } from '../../utils/symbols.js';
import { fetchStockInPlay, scanWatchlistInPlay } from '../pythonClient.js';

const router = Router();

const cache = new Map<string, { at: number; data: Record<string, unknown> }>();
const CACHE_TTL_MS = 2 * 60 * 1000;

const stockInPlaySchema = z
  .object({
    sector: z.string().max(120).optional(),
    news_feed: z.string().max(8000).optional(),
    market_data: z.string().max(4000).optional(),
    macro_context: z.string().max(4000).optional(),
    refresh: z.boolean().optional().default(false),
  })
  .default({ refresh: false });

const watchlistScanSchema = z
  .object({
    symbols: z.array(z.string().min(1)).max(20).optional(),
    refresh: z.boolean().optional().default(false),
  })
  .default({ refresh: false });

router.post(
  '/stock-in-play/:symbol',
  validateBody(stockInPlaySchema),
  asyncHandler(async (req, res) => {
    const symbol = normalizeSymbol(req.params.symbol);
    const body = req.body as z.infer<typeof stockInPlaySchema>;
    const hasCustomContext = Boolean(
      body.sector?.trim() || body.news_feed?.trim() || body.market_data?.trim() || body.macro_context?.trim(),
    );
    const now = Date.now();
    if (!body.refresh && !hasCustomContext) {
      const hit = cache.get(symbol);
      if (hit && now - hit.at < CACHE_TTL_MS) {
        return res.json({ ...hit.data, api_cache: 'hit' });
      }
    }

    const result = await fetchStockInPlay(symbol, body);
    if (!hasCustomContext) {
      if (cache.size >= 100) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(symbol, { at: Date.now(), data: result });
    }
    res.json({ ...result, api_cache: 'miss' });
  }),
);

router.post(
  '/watchlist-scan',
  validateBody(watchlistScanSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof watchlistScanSchema>;
    let symbols = (body.symbols ?? [])
      .map((item) => tryNormalizeSymbol(item))
      .filter((item): item is string => Boolean(item));

    if (symbols.length === 0) {
      const items = await Watchlist.find().sort({ createdAt: 1 }).lean();
      symbols = items.map((item) => item.symbol);
    }

    const result = await scanWatchlistInPlay(symbols, body.refresh);
    res.json(result);
  }),
);

export default router;
