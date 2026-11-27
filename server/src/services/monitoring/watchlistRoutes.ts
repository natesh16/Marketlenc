import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../../middleware/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { Watchlist } from '../../models/Watchlist.js';
import { normalizeSymbol } from '../../utils/symbols.js';
import { getQuotes } from '../market/quoteService.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const items = await Watchlist.find().sort({ createdAt: 1 }).lean();
    res.json({ items });
  }),
);

router.get(
  '/quotes',
  asyncHandler(async (_req, res) => {
    const items = await Watchlist.find().sort({ createdAt: 1 }).lean();
    const symbols = (items as unknown as Array<{ symbol: string }>).map((item) => item.symbol);
    if (!symbols.length) return res.json({ items, quotes: [], marketState: 'CLOSED' });
    const payload = await getQuotes(symbols);
    res.json({ items, ...payload });
  }),
);

router.post(
  '/',
  validateBody(
    z.object({
      symbol: z.string().min(1),
      displayName: z.string().max(120).optional(),
      alertsEnabled: z.boolean().optional().default(true),
      newsAlertsEnabled: z.boolean().optional().default(true),
    }),
  ),
  asyncHandler(async (req, res) => {
    const symbol = normalizeSymbol(req.body.symbol);
    const item = await Watchlist.findOneAndUpdate(
      { symbol },
      {
        $set: {
          displayName: req.body.displayName ?? null,
          alertsEnabled: req.body.alertsEnabled,
          newsAlertsEnabled: req.body.newsAlertsEnabled,
        },
        $setOnInsert: { symbol },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean();
    res.status(201).json({ item });
  }),
);

router.patch(
  '/:symbol',
  validateBody(
    z.object({
      displayName: z.string().max(120).nullable().optional(),
      alertsEnabled: z.boolean().optional(),
      newsAlertsEnabled: z.boolean().optional(),
      notes: z.string().max(1000).nullable().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const symbol = normalizeSymbol(req.params.symbol);
    const updates: Record<string, unknown> = {};
    for (const key of ['displayName', 'alertsEnabled', 'newsAlertsEnabled', 'notes'] as const) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }
    const item = await Watchlist.findOneAndUpdate({ symbol }, { $set: updates }, { new: true }).lean();
    if (!item) throw new AppError(404, 'watchlist_not_found', `${symbol} is not on the watchlist`);
    res.json({ item });
  }),
);

router.delete(
  '/:symbol',
  asyncHandler(async (req, res) => {
    const symbol = normalizeSymbol(req.params.symbol);
    const result = await Watchlist.deleteOne({ symbol });
    if (!result.deletedCount) throw new AppError(404, 'watchlist_not_found', `${symbol} is not on the watchlist`);
    res.json({ deleted: true, symbol });
  }),
);

export default router;
