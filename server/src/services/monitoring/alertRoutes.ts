import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../../middleware/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { ALERT_TYPES, AlertEvent, AlertRule } from '../../models/Alert.js';
import { normalizeSymbol } from '../../utils/symbols.js';
import { eventBus } from '../events.js';
import { getAlertMonitorSnapshot, runAlertSweep, runPriceAlertTick, runWatchlistNewsSweep } from './alertEngine.js';
import { openSse } from '../sse.js';

const router = Router();

const ruleSchema = z
  .object({
    symbol: z.string().min(1),
    type: z.enum(ALERT_TYPES as unknown as [string, ...string[]]),
    params: z.record(z.unknown()).default({}),
    enabled: z.boolean().optional().default(true),
    cooldownMinutes: z.number().int().min(1).max(1440).optional().default(60),
    notifyEmail: z.boolean().optional().default(true),
  })
  .superRefine((rule, ctx) => {
    const params = rule.params as Record<string, unknown>;
    if (rule.type === 'price_above' || rule.type === 'price_below') {
      if (!(Number(params.level) > 0)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['params', 'level'], message: 'level must be a positive number' });
      }
    }
    if (rule.type === 'change_pct_above' || rule.type === 'change_pct_below') {
      if (!(Number(params.thresholdPct) > 0)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['params', 'thresholdPct'], message: 'thresholdPct must be positive' });
      }
    }
    if (rule.type === 'rsi_above' || rule.type === 'rsi_below') {
      const threshold = Number(params.threshold);
      if (!(threshold > 0 && threshold < 100)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['params', 'threshold'], message: 'threshold must be between 1 and 99' });
      }
    }
  });

router.get(
  '/rules',
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (typeof req.query.symbol === 'string') filter.symbol = normalizeSymbol(req.query.symbol);
    res.json({ rules: await AlertRule.find(filter).sort({ createdAt: -1 }).lean() });
  }),
);

router.post(
  '/rules',
  validateBody(ruleSchema),
  asyncHandler(async (req, res) => {
    const rule = await AlertRule.create({ ...req.body, symbol: normalizeSymbol(req.body.symbol) });
    if (rule.enabled && rule.type !== 'news_mention') {
      void runPriceAlertTick({ symbol: rule.symbol, force: true }).catch(() => undefined);
    }
    res.status(201).json({ rule: rule.toObject() });
  }),
);

router.patch(
  '/rules/:id',
  validateBody(
    z.object({
      enabled: z.boolean().optional(),
      cooldownMinutes: z.number().int().min(1).max(1440).optional(),
      notifyEmail: z.boolean().optional(),
      params: z.record(z.unknown()).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const rule = await AlertRule.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true }).lean();
    if (!rule) throw new AppError(404, 'alert_rule_not_found', 'Alert rule not found');
    if (rule.enabled && rule.type !== 'news_mention') {
      void runPriceAlertTick({ symbol: rule.symbol, force: true }).catch(() => undefined);
    }
    res.json({ rule });
  }),
);

router.delete(
  '/rules/:id',
  asyncHandler(async (req, res) => {
    const rule = await AlertRule.findByIdAndDelete(req.params.id).lean();
    if (!rule) throw new AppError(404, 'alert_rule_not_found', 'Alert rule not found');
    res.json({ deleted: true });
  }),
);

router.get(
  '/events',
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (typeof req.query.symbol === 'string') filter.symbol = normalizeSymbol(req.query.symbol);
    if (req.query.unread === 'true') filter.readAt = null;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));
    const [events, unread] = await Promise.all([
      AlertEvent.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      AlertEvent.countDocuments({ readAt: null }),
    ]);
    res.json({ events, unread });
  }),
);

router.post(
  '/events/:id/read',
  asyncHandler(async (req, res) => {
    const event = await AlertEvent.findByIdAndUpdate(req.params.id, { $set: { readAt: new Date() } }, { new: true }).lean();
    if (!event) throw new AppError(404, 'alert_event_not_found', 'Alert event not found');
    res.json({ event });
  }),
);

router.post(
  '/events/read-all',
  asyncHandler(async (_req, res) => {
    const result = await AlertEvent.updateMany({ readAt: null }, { $set: { readAt: new Date() } });
    res.json({ updated: result.modifiedCount });
  }),
);

router.post(
  '/sweep',
  asyncHandler(async (_req, res) => {
    const [quotesResult, newsResult] = await Promise.all([
      runAlertSweep({ force: true }),
      runWatchlistNewsSweep(),
    ]);
    res.json({
      ...quotesResult,
      newsChecked: newsResult.checked ?? 0,
      newsTriggered: newsResult.triggered ?? 0,
      triggered: (quotesResult.triggered ?? 0) + (newsResult.triggered ?? 0),
    });
  }),
);

router.post(
  '/news-sweep',
  asyncHandler(async (req, res) => {
    const symbol = typeof req.body?.symbol === 'string' && req.body.symbol.trim()
      ? normalizeSymbol(req.body.symbol)
      : undefined;
    const result = await runWatchlistNewsSweep({ symbol });
    res.json(result);
  }),
);

router.get(
  '/stream',
  asyncHandler(async (req, res) => {
    const sse = openSse(req, res);
    const recent = await AlertEvent.find().sort({ createdAt: -1 }).limit(20).lean();
    sse.send('snapshot', { events: recent });
    const unsubscribe = eventBus.onAlert((payload) => sse.send('alert', payload));
    res.on('close', unsubscribe);
  }),
);

router.get(
  '/monitor',
  asyncHandler(async (_req, res) => {
    res.json(getAlertMonitorSnapshot());
  }),
);

router.get(
  '/monitor/stream',
  asyncHandler(async (req, res) => {
    const sse = openSse(req, res);
    sse.send('monitor', getAlertMonitorSnapshot());
    const unsubscribe = eventBus.onAlertMonitor((payload) => sse.send('monitor', payload));
    res.on('close', unsubscribe);
  }),
);

export default router;
