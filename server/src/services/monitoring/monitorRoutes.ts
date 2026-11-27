import { Router } from 'express';
import { env } from '../../config/env.js';
import { asyncHandler, AppError } from '../../middleware/errors.js';
import { ResearchRun } from '../../models/ResearchRun.js';
import { istNow } from '../market/marketClock.js';
import { getQuote } from '../market/quoteService.js';

const router = Router();

/** Deterministic monitoring check: a single quote plus the latest research summary. */
router.post(
  '/check',
  asyncHandler(async (req, res) => {
    const symbol = String(req.body?.symbol ?? '').trim();
    if (!symbol) throw new AppError(422, 'symbol_required', 'Provide a stock symbol to monitor');
    const quote = await getQuote(symbol);
    const latest = await ResearchRun.findOne({ symbol: quote.symbol, status: 'completed' })
      .sort({ createdAt: -1 })
      .select('createdAt result.agents.synthesis.summary result.data_quality result.market_clock')
      .lean();

    const signals: string[] = [];
    const price = Number(quote.price);
    if (Number.isFinite(price) && Number.isFinite(Number(quote.ma50))) {
      signals.push(price >= Number(quote.ma50) ? 'price_above_ma50' : 'price_below_ma50');
    }
    if (Number.isFinite(price) && Number.isFinite(Number(quote.ma200))) {
      signals.push(price >= Number(quote.ma200) ? 'price_above_ma200' : 'price_below_ma200');
    }
    if (Number.isFinite(Number(quote.rsi14))) {
      const rsi = Number(quote.rsi14);
      signals.push(rsi >= 70 ? 'rsi_overbought_zone' : rsi <= 30 ? 'rsi_oversold_zone' : 'rsi_neutral_zone');
    }

    res.json({
      symbol: quote.symbol,
      checkedAt: new Date().toISOString(),
      market: istNow(),
      quote,
      signals,
      latestResearch: latest
        ? {
            createdAt: (latest as any).createdAt,
            synthesisSummary: (latest as any).result?.agents?.synthesis?.summary ?? null,
          }
        : null,
      sources: {
        price: quote.provider ?? 'Yahoo Finance via yfinance (unofficial, delayed)',
        delaySeconds: quote.delay_seconds ?? null,
      },
    });
  }),
);

export default router;
