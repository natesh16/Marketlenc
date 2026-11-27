import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';
import { AlertEvent, AlertRule, type AlertRuleDocument } from '../../models/Alert.js';
import { Watchlist } from '../../models/Watchlist.js';
import { logger } from '../../utils/logger.js';
import { eventBus } from '../events.js';
import { istNow } from '../market/marketClock.js';
import { getQuotes, type LiveQuote } from '../market/quoteService.js';
import { fetchNews, type PythonNewsItem } from '../pythonClient.js';
import { deliverAlertEmail } from './notifier.js';

export interface AlertEvaluation {
  triggered: boolean;
  value?: number | null;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  bucket: string;
}

function numberParam(params: unknown, key: string, fallback: number): number {
  const value = Number((params as Record<string, unknown> | undefined)?.[key]);
  return Number.isFinite(value) ? value : fallback;
}

export function evaluateRule(rule: Pick<AlertRuleDocument, 'type' | 'params'>, quote: LiveQuote): AlertEvaluation {
  const price = Number(quote.price);
  const changePct = Number(quote.change_pct);
  const rsi = Number(quote.rsi14);
  const day = istNow().isoDate;
  const hour = String(istNow().hour).padStart(2, '0');

  switch (rule.type) {
    case 'price_above': {
      const level = numberParam(rule.params, 'level', 0);
      return {
        triggered: Number.isFinite(price) && price >= level,
        value: price,
        message: `${quote.symbol} traded at ₹${price.toFixed(2)}, at or above the ₹${level.toFixed(2)} alert level.`,
        severity: 'warning',
        bucket: `${day}`,
      };
    }
    case 'price_below': {
      const level = numberParam(rule.params, 'level', 0);
      return {
        triggered: Number.isFinite(price) && price <= level,
        value: price,
        message: `${quote.symbol} traded at ₹${price.toFixed(2)}, at or below the ₹${level.toFixed(2)} alert level.`,
        severity: 'warning',
        bucket: `${day}`,
      };
    }
    case 'change_pct_above': {
      const threshold = numberParam(rule.params, 'thresholdPct', 3);
      return {
        triggered: Number.isFinite(changePct) && changePct >= threshold,
        value: changePct,
        message: `${quote.symbol} is up ${changePct.toFixed(2)}% today, above the ${threshold}% alert threshold.`,
        severity: 'info',
        bucket: `${day}-${hour}`,
      };
    }
    case 'change_pct_below': {
      const threshold = Math.abs(numberParam(rule.params, 'thresholdPct', 3));
      return {
        triggered: Number.isFinite(changePct) && changePct <= -threshold,
        value: changePct,
        message: `${quote.symbol} is down ${changePct.toFixed(2)}% today, beyond the -${threshold}% alert threshold.`,
        severity: 'critical',
        bucket: `${day}-${hour}`,
      };
    }
    case 'year_high_break': {
      const yearHigh = Number(quote.year_high);
      return {
        triggered: Number.isFinite(price) && Number.isFinite(yearHigh) && price >= yearHigh * 0.999,
        value: price,
        message: `${quote.symbol} is testing its 52-week high (₹${yearHigh.toFixed(2)}) at ₹${price.toFixed(2)}.`,
        severity: 'info',
        bucket: `${day}`,
      };
    }
    case 'year_low_break': {
      const yearLow = Number(quote.year_low);
      return {
        triggered: Number.isFinite(price) && Number.isFinite(yearLow) && price <= yearLow * 1.001,
        value: price,
        message: `${quote.symbol} is testing its 52-week low (₹${yearLow.toFixed(2)}) at ₹${price.toFixed(2)}.`,
        severity: 'critical',
        bucket: `${day}`,
      };
    }
    case 'rsi_above': {
      const threshold = numberParam(rule.params, 'threshold', 70);
      return {
        triggered: Number.isFinite(rsi) && rsi >= threshold,
        value: rsi,
        message: `${quote.symbol} daily RSI-14 is ${rsi.toFixed(1)}, at or above ${threshold} (conventional overbought zone; not a sell signal).`,
        severity: 'info',
        bucket: `${day}`,
      };
    }
    case 'rsi_below': {
      const threshold = numberParam(rule.params, 'threshold', 30);
      return {
        triggered: Number.isFinite(rsi) && rsi <= threshold,
        value: rsi,
        message: `${quote.symbol} daily RSI-14 is ${rsi.toFixed(1)}, at or below ${threshold} (conventional oversold zone; not a buy signal).`,
        severity: 'info',
        bucket: `${day}`,
      };
    }
    default:
      return { triggered: false, message: '', severity: 'info', bucket: `${day}` };
  }
}

let sweeping = false;
let newsSweeping = false;
let timer: NodeJS.Timeout | null = null;

export function newsArticleDedupeKey(symbol: string, article: Pick<PythonNewsItem, 'title' | 'url'>): string {
  const norm = `${symbol.trim().toUpperCase()}|${article.title.trim().toLowerCase()}`;
  const hash = createHash('sha256').update(norm).digest('hex').slice(0, 24);
  return `news:${symbol.trim().toUpperCase()}:${hash}`;
}

export function matchesNewsKeywords(title: string, keywordsParam?: unknown): boolean {
  if (typeof keywordsParam !== 'string' || !keywordsParam.trim()) return true;
  const hay = title.toLowerCase();
  const terms = keywordsParam
    .split(',')
    .map((term) => term.trim().toLowerCase())
    .filter(Boolean);
  return terms.length === 0 || terms.some((term) => hay.includes(term));
}

export function isRecentNews(publishedAt?: string, maxAgeHours = 48, nowMs = Date.now()): boolean {
  if (!publishedAt) return true;
  const parsed = Date.parse(publishedAt);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed <= maxAgeHours * 3_600_000;
}

export async function runWatchlistNewsSweep(options: { symbol?: string } = {}) {
  if (newsSweeping) return { skipped: true, reason: 'news sweep already running' };
  newsSweeping = true;
  try {
    const watchFilter: Record<string, unknown> = {
      alertsEnabled: { $ne: false },
      newsAlertsEnabled: { $ne: false },
    };
    if (options.symbol) watchFilter.symbol = options.symbol.trim().toUpperCase();

    const [watchItems, newsRules] = await Promise.all([
      Watchlist.find(watchFilter).lean(),
      AlertRule.find({
        enabled: true,
        type: 'news_mention',
        ...(options.symbol ? { symbol: options.symbol.trim().toUpperCase() } : {}),
      }).lean(),
    ]);

    const targets = new Map<
      string,
      { symbol: string; displayName?: string | null; notifyEmail: boolean; keywords?: string; ruleId?: unknown }
    >();
    for (const item of watchItems as unknown as Array<{ symbol: string; displayName?: string | null }>) {
      targets.set(item.symbol, { symbol: item.symbol, displayName: item.displayName, notifyEmail: true });
    }
    for (const rule of newsRules as unknown as AlertRuleDocument[]) {
      const existing = targets.get(rule.symbol);
      const keywords = typeof (rule.params as Record<string, unknown>)?.keywords === 'string'
        ? String((rule.params as Record<string, unknown>).keywords)
        : undefined;
      targets.set(rule.symbol, {
        symbol: rule.symbol,
        displayName: existing?.displayName ?? null,
        notifyEmail: Boolean(rule.notifyEmail),
        keywords,
        ruleId: rule._id,
      });
    }

    if (!targets.size) return { checked: 0, triggered: 0 };

    let triggered = 0;
    for (const target of targets.values()) {
      let news: PythonNewsItem[] = [];
      try {
        const res = await fetchNews(target.symbol, target.displayName ?? undefined);
        news = res.news ?? [];
      } catch (error) {
        logger.warn('news_fetch_failed', { symbol: target.symbol, error: String(error) });
        continue;
      }

      const candidates = news
        .filter((item) => item.title && isRecentNews(item.published_at) && matchesNewsKeywords(item.title, target.keywords))
        .map((item) => ({ item, dedupeKey: newsArticleDedupeKey(target.symbol, item) }));
      if (!candidates.length) continue;

      const existingKeys = new Set(
        (
          await AlertEvent.find({ dedupeKey: { $in: candidates.map((c) => c.dedupeKey) } })
            .select('dedupeKey')
            .lean()
        ).map((doc) => String(doc.dedupeKey)),
      );
      const fresh = candidates.filter((c) => !existingKeys.has(c.dedupeKey)).slice(0, 5);
      if (!fresh.length) continue;

      const createdIds: unknown[] = [];
      for (const { item, dedupeKey } of fresh) {
        try {
          const event = await AlertEvent.create({
            ruleId: target.ruleId ?? null,
            symbol: target.symbol,
            type: 'news_mention',
            severity: 'info',
            title: `${target.symbol} news · ${item.title}`,
            message: `${item.publisher ?? 'Market news'}${item.published_at ? ` (${item.published_at})` : ''} — ${item.url}`,
            value: item,
            dedupeKey,
          });
          createdIds.push(event._id);
          triggered += 1;
          eventBus.emitAlert({
            id: String(event._id),
            symbol: event.symbol,
            type: event.type,
            severity: event.severity,
            title: event.title,
            message: event.message,
            createdAt: event.createdAt,
          });
        } catch (error) {
          if ((error as { code?: string }).code !== '11000') {
            logger.warn('news_alert_event_failed', { symbol: target.symbol, error: String(error) });
          }
        }
      }

      if (createdIds.length) {
        if (target.ruleId) {
          await AlertRule.updateOne({ _id: target.ruleId }, { $set: { lastTriggeredAt: new Date() } });
        }
        const emailBody = [
          `New market news detected for ${target.symbol}:`,
          '',
          ...fresh.map(
            ({ item }, i) =>
              `${i + 1}. ${item.title}\n   Source: ${item.publisher ?? 'Unknown'} | ${item.published_at ?? 'Recent'}\n   Link: ${item.url}`,
          ),
        ].join('\n');
        const delivery = target.notifyEmail
          ? await deliverAlertEmail(`MarketLens news alert · ${target.symbol} (${fresh.length} new)`, emailBody)
          : { delivered: false, note: 'Email disabled for this rule' };
        await AlertEvent.updateMany(
          { _id: { $in: createdIds } },
          { $set: { delivered: delivery.delivered, deliveryNote: delivery.note } },
        );
      }
    }

    return { checked: targets.size, triggered };
  } finally {
    newsSweeping = false;
  }
}

export async function runAlertSweep(options: { force?: boolean } = {}) {
  if (sweeping) return { skipped: true, reason: 'sweep already running' };
  if (!options.force && !istNow().isOpen) return { skipped: true, reason: 'market closed' };
  sweeping = true;
  try {
    const rules = await AlertRule.find({ enabled: true }).lean();
    if (!rules.length) return { checked: 0, triggered: 0 };

    const symbols = [...new Set((rules as unknown as AlertRuleDocument[]).map((rule) => rule.symbol))];
    const { quotes } = await getQuotes(symbols);
    const bySymbol = new Map(quotes.map((quote) => [quote.symbol, quote]));
    let triggered = 0;

    for (const rule of rules as unknown as AlertRuleDocument[]) {
      const quote = bySymbol.get(rule.symbol);
      if (!quote || quote.error || quote.price == null) continue;
      const evaluation = evaluateRule(rule, quote);
      if (!evaluation.triggered) continue;

      const cooldownMs = Math.max(1, Number(rule.cooldownMinutes ?? 60)) * 60_000;
      const last = rule.lastTriggeredAt ? new Date(rule.lastTriggeredAt).getTime() : 0;
      if (Date.now() - last < cooldownMs) continue;

      const dedupeKey = `${String(rule._id)}:${rule.type}:${evaluation.bucket}`;
      try {
        const event = await AlertEvent.create({
          ruleId: rule._id,
          symbol: rule.symbol,
          type: rule.type,
          severity: evaluation.severity,
          title: `${rule.symbol} alert · ${rule.type.replace(/_/g, ' ')}`,
          message: evaluation.message,
          value: { observed: evaluation.value, price: quote.price, changePct: quote.change_pct, rsi14: quote.rsi14 },
          dedupeKey,
        });
        await AlertRule.updateOne({ _id: rule._id }, { $set: { lastTriggeredAt: new Date() } });
        triggered += 1;

        const delivery = rule.notifyEmail
          ? await deliverAlertEmail(`MarketLens alert · ${rule.symbol}`, evaluation.message)
          : { delivered: false, note: 'Email disabled for this rule' };
        if (delivery.delivered) {
          await AlertEvent.updateOne({ _id: event._id }, { $set: { delivered: true, deliveryNote: delivery.note } });
        } else {
          await AlertEvent.updateOne({ _id: event._id }, { $set: { delivered: false, deliveryNote: delivery.note } });
        }
        eventBus.emitAlert({
          id: String(event._id),
          symbol: event.symbol,
          type: event.type,
          severity: event.severity,
          title: event.title,
          message: event.message,
          createdAt: event.createdAt,
        });
      } catch (error) {
        if ((error as { code?: string }).code !== '11000') {
          logger.warn('alert_event_failed', { ruleId: String(rule._id), error: String(error) });
        }
      }
    }
    return { checked: rules.length, triggered, quotes: quotes.length };
  } finally {
    sweeping = false;
  }
}

export function startAlertScheduler() {
  if (timer) return;
  timer = setInterval(() => {
    void runAlertSweep().catch((error) => logger.warn('alert_sweep_failed', { error: String(error) }));
    void runWatchlistNewsSweep().catch((error) => logger.warn('news_sweep_failed', { error: String(error) }));
  }, env.ALERT_SWEEP_INTERVAL_MS);
  timer.unref?.();
  logger.info('alert_scheduler_started', { intervalMs: env.ALERT_SWEEP_INTERVAL_MS });
}

export function stopAlertScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
