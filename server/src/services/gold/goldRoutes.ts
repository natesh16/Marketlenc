import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../../middleware/errors.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { GOLD_INSTRUMENTS, GoldAlertEvent, GoldAlertRule, GoldEconomicEvent, GoldNews, GoldPriceHistory, GoldSignal } from '../../models/GoldIntelligence.js';
import { fetchPythonGoldNews, fetchPythonGoldOverview, fetchPythonGoldSummary } from '../pythonClient.js';

const router = Router();
const timeframes = ['1m','5m','15m','30m','1h','4h','1d'] as const;
const instrumentEnum = z.enum(GOLD_INSTRUMENTS);
const createAlertSchema = z.object({
  instrument: instrumentEnum,
  type: z.enum(['price_above','price_below','change_pct_above','change_pct_below','technical_breakout','news_sentiment','high_volatility','sentiment_disagreement']),
  threshold: z.number().positive().optional(),
  direction: z.enum(['bullish','bearish','any']).optional().default('any'),
  cooldownMinutes: z.number().int().min(1).max(1440).optional().default(60),
}).superRefine((data, ctx) => {
  if (['price_above','price_below','change_pct_above','change_pct_below','high_volatility'].includes(data.type) && data.threshold == null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['threshold'], message: 'Threshold is required for this alert type' });
  }
});

export async function persistOverview(payload: Record<string, any>) {
  const observedAt = new Date(payload.asOf ?? Date.now());
  const bucketAt = new Date(Math.floor(observedAt.getTime() / 60_000) * 60_000);
  const writes: Promise<unknown>[] = [];
  for (const [key, item] of Object.entries(payload.instruments ?? {}) as Array<[string, Record<string, any>]>) {
    if (!item.quote || !item.provider) continue;
    writes.push(GoldPriceHistory.updateOne(
      { instrument: key, timeframe: item.timeframe, bucketAt },
      { $setOnInsert: { instrument: key, timeframe: item.timeframe, bucketAt, quote: item.quote, technical: item.technical, provider: item.provider, delaySeconds: item.delaySeconds, stale: Boolean(item.stale), observedAt } },
      { upsert: true },
    ));
  }
  for (const signal of (payload.signals ?? []) as Array<Record<string, any>>) {
    const signalAt = new Date(Math.floor(observedAt.getTime() / 60_000) * 60_000);
    writes.push(GoldSignal.updateOne(
      { instrument: signal.instrument, observedAt: signalAt, setup: signal.setup },
      { $setOnInsert: { ...signal, observedAt: signalAt } }, { upsert: true },
    ));
  }
  for (const event of (payload.economicEvents?.events ?? []) as Array<Record<string, any>>) {
    writes.push(GoldEconomicEvent.updateOne({ providerEventId: event.providerEventId }, { $set: { ...event, scheduledAt: new Date(event.scheduledAt) } }, { upsert: true }));
  }
  for (const article of (payload.news?.articles ?? []) as Array<Record<string, any>>) {
    if (!article.url) continue;
    writes.push(GoldNews.updateOne(
      { url: article.url },
      { $set: { headline: article.headline, publisher: article.publisher ?? 'Unknown source', publishedAt: article.publishedAt ?? null, source: article.source ?? 'Google News RSS', analysis: article.analysis ?? null, analyzedAt: article.analysis ? observedAt : null } },
      { upsert: true },
    ));
  }
  await Promise.all(writes);
}

export async function evaluateRules(userId: string, payload: Record<string, any>) {
  const rules = await GoldAlertRule.find({ userId, enabled: true }).lean();
  const news = payload.news?.articles ?? [];
  for (const rule of rules) {
    const item = payload.instruments?.[rule.instrument];
    const quote = item?.quote;
    const price = Number(quote?.price);
    const changePct = Number(quote?.changePct);
    let hit = false; let value: unknown = quote ?? null; let detail = '';
    if (rule.type === 'price_above' && Number.isFinite(price) && price >= Number(rule.threshold)) { hit = true; detail = `Price crossed above ${rule.threshold}.`; }
    if (rule.type === 'price_below' && Number.isFinite(price) && price <= Number(rule.threshold)) { hit = true; detail = `Price crossed below ${rule.threshold}.`; }
    if (rule.type === 'change_pct_above' && Number.isFinite(changePct) && changePct >= Number(rule.threshold)) { hit = true; detail = `Change reached +${changePct.toFixed(2)}%.`; }
    if (rule.type === 'change_pct_below' && Number.isFinite(changePct) && changePct <= -Number(rule.threshold)) { hit = true; detail = `Change reached ${changePct.toFixed(2)}%.`; }
    if (rule.type === 'technical_breakout' && item?.technical) {
      const bars = item.candles ?? []; const last = Number(bars.at(-1)?.c); const prior = Number(bars.at(-2)?.c);
      const priorBars=bars.slice(-61,-1); const priorResistance=priorBars.length?Math.max(...priorBars.map((bar:Record<string,any>)=>Number(bar.h))):NaN; const priorSupport=priorBars.length?Math.min(...priorBars.map((bar:Record<string,any>)=>Number(bar.l))):NaN;
      const level = rule.direction === 'bearish' ? priorSupport : priorResistance;
      hit = bars.length > 1 && Number.isFinite(last) && Number.isFinite(prior) && Number.isFinite(level) && (rule.direction === 'bearish' ? prior >= level && last < level : prior <= level && last > level);
      if (hit) { value = { last, level }; detail = `Price broke ${rule.direction === 'bearish' ? 'below recent support' : 'above recent resistance'} at ${level}.`; }
    }
    if (rule.type === 'news_sentiment') {
      const expected = rule.direction === 'any' ? ['strongly_bullish','bullish','bearish','strongly_bearish'] : rule.direction === 'bullish' ? ['strongly_bullish','bullish'] : ['strongly_bearish','bearish'];
      const article = news.find((candidate: Record<string, any>) => expected.includes(candidate.analysis?.sentiment) && (!candidate.analysis?.instruments?.length || candidate.analysis.instruments.some((name: string) => String(name).toUpperCase().includes(rule.instrument))));
      if (article) { hit = true; value = article.analysis; detail = article.headline; }
    }
    if (rule.type === 'high_volatility' && Number.isFinite(changePct) && Math.abs(changePct) >= Number(rule.threshold)) {
      hit = true; value = changePct; detail = `Daily move reached ${changePct.toFixed(2)}%, above the configured volatility threshold.`;
    }
    if (rule.type === 'sentiment_disagreement' && item?.technical) {
      const bars = item.candles ?? []; const last = Number(bars.at(-1)?.c); const prior = Number(bars.at(-2)?.c);
      const techDirection = Number.isFinite(last) && Number.isFinite(prior) ? (last >= prior ? 'bullish' : 'bearish') : null;
      const article = news.find((candidate: Record<string, any>) => ['strongly_bullish','bullish','bearish','strongly_bearish'].includes(candidate.analysis?.sentiment));
      const newsDirection = article?.analysis?.sentiment?.includes('bullish') ? 'bullish' : article ? 'bearish' : null;
      if (techDirection && newsDirection && techDirection !== newsDirection) { hit = true; value = { techDirection, newsDirection, headline: article.headline }; detail = `Technical direction (${techDirection}) disagrees with AI headline interpretation (${newsDirection}): ${article.headline}`; }
    }
    if (!hit) continue;
    const now = new Date(); const lastTriggered = rule.lastTriggeredAt ? new Date(rule.lastTriggeredAt).getTime() : 0;
    if (now.getTime() - lastTriggered < rule.cooldownMinutes * 60_000) continue;
    const dedupeKey = `${rule._id}:${rule.instrument}:${rule.type}:${Math.floor(now.getTime() / (rule.cooldownMinutes * 60_000))}`;
    try {
      await GoldAlertEvent.create({ userId, ruleId: rule._id, instrument: rule.instrument, type: rule.type, title: `Gold alert · ${rule.instrument}`, message: detail, value, dedupeKey });
      await GoldAlertRule.updateOne({ _id: rule._id, userId }, { $set: { lastTriggeredAt: now } });
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 11000)) throw error;
    }
  }
}

router.get('/summary', asyncHandler(async (req, res) => {
  const payload = await fetchPythonGoldSummary(req.query.refresh === 'true');
  res.json(payload);
}));

router.get('/overview', validateQuery(z.object({ timeframe: z.enum(timeframes).optional().default('5m'), refresh: z.enum(['true','false']).optional() })), asyncHandler(async (req, res) => {
  const payload = await fetchPythonGoldOverview(String(req.query.timeframe), req.query.refresh === 'true');
  await persistOverview(payload);
  await evaluateRules(req.user!.id, payload);
  res.json(payload);
}));

router.get('/history/:instrument', validateQuery(z.object({ timeframe: z.enum(timeframes).optional().default('5m'), limit: z.coerce.number().int().min(10).max(2000).optional().default(500) })), asyncHandler(async (req, res) => {
  const instrument = instrumentEnum.safeParse(req.params.instrument);
  if (!instrument.success) throw new AppError(422, 'invalid_gold_instrument', 'Unsupported gold instrument');
  const timeframe = String(req.query.timeframe); const limit = Number(req.query.limit);
  const candles = await GoldPriceHistory.find({ instrument: instrument.data, timeframe }).sort({ bucketAt: -1 }).limit(limit).lean();
  res.json({ instrument: instrument.data, timeframe, candles: candles.reverse(), source: 'Persisted provider snapshots', status: candles.length ? 'available' : 'No persisted provider history yet' });
}));

router.get('/news', asyncHandler(async (req, res) => {
  const refresh = req.query.refresh === 'true';
  const fresh = await fetchPythonGoldNews(refresh, 30);
  for (const article of fresh.articles ?? []) {
    if (!article.url) continue;
    await GoldNews.updateOne({ url: article.url }, { $set: { headline: article.headline, publisher: article.publisher ?? 'Unknown source', publishedAt: article.publishedAt ?? null, source: article.source ?? 'Google News RSS', analysis: article.analysis ?? null, analyzedAt: article.analysis ? new Date() : null } }, { upsert: true });
  }
  const stored = await GoldNews.find().sort({ publishedAt: -1 }).limit(60).lean();
  res.json({ ...fresh, articles: stored });
}));

router.get('/alerts', asyncHandler(async (req, res) => {
  const [rules, events] = await Promise.all([
    GoldAlertRule.find({ userId: req.user!.id }).sort({ createdAt: -1 }).lean(),
    GoldAlertEvent.find({ userId: req.user!.id }).sort({ createdAt: -1 }).limit(100).lean(),
  ]);
  res.json({ rules, events });
}));

router.post('/alerts', validateBody(createAlertSchema), asyncHandler(async (req, res) => {
  const rule = await GoldAlertRule.create({ ...req.body, userId: req.user!.id });
  res.status(201).json({ rule });
}));

router.patch('/alerts/:id', validateBody(z.object({ enabled: z.boolean().optional(), threshold: z.number().positive().nullable().optional(), direction: z.enum(['bullish','bearish','any']).optional(), cooldownMinutes: z.number().int().min(1).max(1440).optional() })), asyncHandler(async (req, res) => {
  const rule = await GoldAlertRule.findOneAndUpdate({ _id: req.params.id, userId: req.user!.id }, { $set: req.body }, { new: true }).lean();
  if (!rule) throw new AppError(404, 'gold_alert_not_found', 'Gold alert not found');
  res.json({ rule });
}));

router.delete('/alerts/:id', asyncHandler(async (req, res) => {
  const rule = await GoldAlertRule.findOneAndDelete({ _id: req.params.id, userId: req.user!.id });
  if (!rule) throw new AppError(404, 'gold_alert_not_found', 'Gold alert not found');
  res.json({ deleted: true });
}));

router.post('/events/:id/read', asyncHandler(async (req, res) => {
  const event = await GoldAlertEvent.findOneAndUpdate({ _id: req.params.id, userId: req.user!.id }, { $set: { readAt: new Date() } }, { new: true }).lean();
  if (!event) throw new AppError(404, 'gold_alert_event_not_found', 'Gold alert event not found');
  res.json({ event });
}));

export default router;
