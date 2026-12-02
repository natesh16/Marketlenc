import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';
import { AlertEvent, AlertRule, type AlertRuleDocument } from '../../models/Alert.js';
import { Watchlist } from '../../models/Watchlist.js';
import { logger } from '../../utils/logger.js';
import { eventBus } from '../events.js';
import { istNow } from '../market/marketClock.js';
import { analyzeHeadlineSentiment, type NewsSentiment } from '../market/newsSentiment.js';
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

const RULE_TITLES: Record<string, string> = {
  price_above: 'Price Above Target',
  price_below: 'Price Below Target',
  change_pct_above: 'Intraday Surge',
  change_pct_below: 'Intraday Drop',
  year_high_break: '52-Week High Test',
  year_low_break: '52-Week Low Test',
  rsi_above: 'RSI Overbought',
  rsi_below: 'RSI Oversold',
  news_mention: 'Market News',
};

export function ruleTargetValue(rule: Pick<AlertRuleDocument, 'type' | 'params'>, quote?: LiveQuote): number | null {
  switch (rule.type) {
    case 'price_above':
    case 'price_below':
      return numberParam(rule.params, 'level', NaN) || null;
    case 'change_pct_above':
    case 'change_pct_below':
      return numberParam(rule.params, 'thresholdPct', NaN) || null;
    case 'rsi_above':
    case 'rsi_below':
      return numberParam(rule.params, 'threshold', NaN) || null;
    case 'year_high_break':
      return quote?.year_high != null && Number.isFinite(Number(quote.year_high)) ? Number(quote.year_high) : null;
    case 'year_low_break':
      return quote?.year_low != null && Number.isFinite(Number(quote.year_low)) ? Number(quote.year_low) : null;
    default:
      return null;
  }
}

export function formatNewsHeadlineMessage(item: Pick<PythonNewsItem, 'publisher' | 'published_at'>): string {
  const publisher = item.publisher?.trim() || 'Market news';
  if (!item.published_at) return `Published by ${publisher}`;
  const parsed = new Date(item.published_at);
  if (Number.isNaN(parsed.getTime())) return `Published by ${publisher}`;
  const formatted = parsed.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return `Published by ${publisher} · ${formatted} IST`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeHref(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function formatInr(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n)
    ? `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : '—';
}

function buildRuleAlertEmail(
  rule: Pick<AlertRuleDocument, 'symbol' | 'type' | 'params'>,
  quote: LiveQuote,
  evaluation: AlertEvaluation,
): { subject: string; text: string; html: string } {
  const ruleLabel = RULE_TITLES[rule.type] ?? rule.type.replace(/_/g, ' ');
  const target = ruleTargetValue(rule, quote);
  const targetStr =
    target == null
      ? '—'
      : rule.type.startsWith('change_pct')
        ? `${rule.type === 'change_pct_below' ? '-' : '+'}${Math.abs(target).toFixed(2)}%`
        : rule.type.startsWith('rsi')
          ? target.toFixed(1)
          : formatInr(target);
  const changeNum = Number(quote.change_pct);
  const changeStr = Number.isFinite(changeNum) ? `${changeNum > 0 ? '+' : ''}${changeNum.toFixed(2)}%` : '—';
  const subject = `MarketLens Alert · ${rule.symbol} (${ruleLabel})`;

  const text = [
    `${rule.symbol} — ${ruleLabel}`,
    evaluation.message,
    '',
    `Current Price: ${formatInr(quote.price)}`,
    `Day Change: ${changeStr}`,
    `Trigger Target: ${targetStr}`,
    `Day Range: ${formatInr(quote.day_low)} – ${formatInr(quote.day_high)}`,
    quote.rsi14 != null ? `RSI-14: ${Number(quote.rsi14).toFixed(1)}` : null,
    `Time (IST): ${istNow().timeLabel}`,
    '',
    'MarketLens · Evidence-first Indian equity monitoring (not investment advice).',
  ]
    .filter(Boolean)
    .join('\n');

  const severityColor = evaluation.severity === 'critical' ? '#b91c1c' : evaluation.severity === 'warning' ? '#b45309' : '#1d4ed8';
  const changeColor = Number.isFinite(changeNum) && changeNum > 0 ? '#047857' : Number.isFinite(changeNum) && changeNum < 0 ? '#b91c1c' : '#475569';

  const html = `
  <div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#f4f7fb;padding:24px;color:#172033;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
      <div style="padding:18px 22px;background:#101c35;color:#ffffff;">
        <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#93b4ff;font-weight:700;">MarketLens Alert</div>
        <div style="font-size:20px;font-weight:700;margin-top:4px;">${escapeHtml(rule.symbol)} · ${escapeHtml(ruleLabel)}</div>
      </div>
      <div style="padding:20px 22px;">
        <span style="display:inline-block;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;text-transform:uppercase;background:#f8fafc;border:1px solid #e2e8f0;color:${severityColor};">
          ${escapeHtml(evaluation.severity)}
        </span>
        <p style="margin:12px 0 18px;font-size:14px;line-height:1.55;color:#172033;">${escapeHtml(evaluation.message)}</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
          <tr>
            <td style="padding:10px 12px;color:#68758b;border-bottom:1px solid #e2e8f0;">Current Price</td>
            <td style="padding:10px 12px;font-weight:700;text-align:right;border-bottom:1px solid #e2e8f0;">${escapeHtml(formatInr(quote.price))}</td>
          </tr>
          <tr>
            <td style="padding:10px 12px;color:#68758b;border-bottom:1px solid #e2e8f0;">Day Change</td>
            <td style="padding:10px 12px;font-weight:700;text-align:right;color:${changeColor};border-bottom:1px solid #e2e8f0;">${escapeHtml(changeStr)}</td>
          </tr>
          <tr>
            <td style="padding:10px 12px;color:#68758b;border-bottom:1px solid #e2e8f0;">Alert Target</td>
            <td style="padding:10px 12px;font-weight:700;text-align:right;border-bottom:1px solid #e2e8f0;">${escapeHtml(targetStr)}</td>
          </tr>
          <tr>
            <td style="padding:10px 12px;color:#68758b;">Day Range</td>
            <td style="padding:10px 12px;font-weight:600;text-align:right;">${escapeHtml(`${formatInr(quote.day_low)} – ${formatInr(quote.day_high)}`)}</td>
          </tr>
        </table>
        <p style="margin:16px 0 0;font-size:11px;color:#68758b;">Observed at ${escapeHtml(istNow().timeLabel)} IST · MarketLens automated monitoring</p>
      </div>
    </div>
  </div>`.trim();

  return { subject, text, html };
}

function buildNewsAlertEmail(
  symbol: string,
  items: Array<{ item: PythonNewsItem; sentiment?: NewsSentiment }>,
): { subject: string; text: string; html: string } {
  const subject = `MarketLens News · ${symbol} (${items.length} new)`;
  const text = [
    `${symbol} — ${items.length} new market headline(s)`,
    '',
    ...items.map(({ item, sentiment }, i) => {
      const impact = sentiment ?? item.sentiment ?? analyzeHeadlineSentiment(item.title);
      return `${i + 1}. [${impact.tag}] ${item.title}\n   ${formatNewsHeadlineMessage(item)} · ${impact.reason}`;
    }),
    '',
    'Open MarketLens Alerts to read the linked articles.',
  ].join('\n');

  const cardsHtml = items
    .map(({ item, sentiment }) => {
      const href = safeHref(item.url);
      const impact = sentiment ?? item.sentiment ?? analyzeHeadlineSentiment(item.title);
      const badgeStyle =
        impact.label === 'positive'
          ? 'background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;'
          : impact.label === 'negative'
            ? 'background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;'
            : 'background:#f8fafc;color:#475569;border:1px solid #e2e8f0;';
      const badgeGlyph = impact.label === 'positive' ? '&#9650;' : impact.label === 'negative' ? '&#9660;' : '&#8226;';
      const linkHtml = href
        ? `<a href="${escapeHtml(href)}" style="display:inline-block;margin-top:8px;font-size:12px;font-weight:600;color:#2563eb;text-decoration:none;">Read full article &rarr;</a>`
        : '';
      return `
        <div style="padding:12px 14px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;margin-bottom:10px;">
          <div style="margin-bottom:6px;">
            <span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;${badgeStyle}">
              ${badgeGlyph} ${escapeHtml(impact.tag)}
            </span>
            <span style="font-size:11px;color:#68758b;margin-left:6px;">${escapeHtml(impact.reason)}</span>
          </div>
          <div style="font-size:14px;font-weight:700;color:#172033;line-height:1.4;">${escapeHtml(item.title)}</div>
          <div style="font-size:12px;color:#68758b;margin-top:4px;">${escapeHtml(formatNewsHeadlineMessage(item))}</div>
          ${linkHtml}
        </div>
      `;
    })
    .join('');

  const html = `
  <div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#f4f7fb;padding:24px;color:#172033;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
      <div style="padding:18px 22px;background:#101c35;color:#ffffff;">
        <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#93b4ff;font-weight:700;">MarketLens News Alert</div>
        <div style="font-size:20px;font-weight:700;margin-top:4px;">${escapeHtml(symbol)} · ${items.length} new headline${items.length === 1 ? '' : 's'}</div>
      </div>
      <div style="padding:20px 22px;">
        ${cardsHtml}
        <p style="margin:10px 0 0;font-size:11px;color:#68758b;">MarketLens automated news tracking · Click any headline link above to open the source article.</p>
      </div>
    </div>
  </div>`.trim();

  return { subject, text, html };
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
let priceMonitorTimer: NodeJS.Timeout | null = null;
let priceMonitorActive = false;
let lastMonitorAt: string | null = null;
let monitoredSymbols: string[] = [];
const monitoredQuotes = new Map<string, LiveQuote>();

const PRICE_MONITOR_INTERVAL_MS = 1000;

export function getAlertMonitorSnapshot() {
  const quotes: Record<string, LiveQuote> = {};
  for (const symbol of monitoredSymbols) {
    const q = monitoredQuotes.get(symbol);
    if (q) quotes[symbol] = q;
  }
  return {
    intervalMs: PRICE_MONITOR_INTERVAL_MS,
    activeSymbols: monitoredSymbols,
    quotes,
    lastCheckedAt: lastMonitorAt,
    marketState: istNow().state,
  };
}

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
      const enrichedFresh: Array<{ item: PythonNewsItem; dedupeKey: string; sentiment: NewsSentiment }> = [];
      for (const { item, dedupeKey } of fresh) {
        const sentiment = item.sentiment ?? analyzeHeadlineSentiment(item.title);
        const enrichedItem: PythonNewsItem = { ...item, sentiment };
        try {
          const event = await AlertEvent.create({
            ruleId: target.ruleId ?? null,
            symbol: target.symbol,
            type: 'news_mention',
            severity: 'info',
            title: `${target.symbol} · ${item.title}`,
            message: formatNewsHeadlineMessage(item),
            value: enrichedItem,
            dedupeKey,
          });
          createdIds.push(event._id);
          enrichedFresh.push({ item: enrichedItem, dedupeKey, sentiment });
          triggered += 1;
          eventBus.emitAlert({
            _id: String(event._id),
            id: String(event._id),
            symbol: event.symbol,
            type: event.type,
            severity: event.severity,
            title: event.title,
            message: event.message,
            value: event.value,
            readAt: event.readAt,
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
        const email = buildNewsAlertEmail(target.symbol, enrichedFresh);
        const delivery = target.notifyEmail
          ? await deliverAlertEmail(email.subject, email.text, email.html)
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

async function evaluatePriceRules(
  rules: AlertRuleDocument[],
  options: { maxAgeMs?: number; symbolFilter?: string } = {},
) {
  const priceRules = rules.filter(
    (rule) =>
      rule.type !== 'news_mention' &&
      (!options.symbolFilter || rule.symbol === options.symbolFilter.trim().toUpperCase()),
  );
  if (!priceRules.length) {
    if (!options.symbolFilter) {
      monitoredSymbols = [];
      lastMonitorAt = new Date().toISOString();
      eventBus.emitAlertMonitor(getAlertMonitorSnapshot());
    }
    return { checked: 0, triggered: 0, quotes: 0 };
  }

  const symbols = [...new Set(priceRules.map((rule) => rule.symbol))];
  const needsTechnicals = priceRules.some(
    (rule) => rule.type === 'rsi_above' || rule.type === 'rsi_below' || rule.type === 'year_high_break' || rule.type === 'year_low_break',
  );
  const { quotes } = await getQuotes(symbols, {
    ...(options.maxAgeMs != null ? { maxAgeMs: options.maxAgeMs } : {}),
    includeTechnicals: needsTechnicals,
  });
  const bySymbol = new Map(quotes.map((quote) => [quote.symbol, quote]));

  if (!options.symbolFilter) {
    monitoredSymbols = symbols;
  }
  for (const quote of quotes) {
    monitoredQuotes.set(quote.symbol, quote);
  }
  lastMonitorAt = new Date().toISOString();

  let triggered = 0;
  for (const rule of priceRules) {
    const quote = bySymbol.get(rule.symbol);
    if (!quote || quote.error || quote.price == null) continue;
    const evaluation = evaluateRule(rule, quote);
    if (!evaluation.triggered) continue;

    const cooldownMs = Math.max(1, Number(rule.cooldownMinutes ?? 60)) * 60_000;
    const last = rule.lastTriggeredAt ? new Date(rule.lastTriggeredAt).getTime() : 0;
    if (Date.now() - last < cooldownMs) continue;

    const dedupeSuffix = cooldownMs < 86_400_000
      ? `${istNow().isoDate}:${Math.floor(Date.now() / cooldownMs)}`
      : evaluation.bucket;
    const dedupeKey = `${String(rule._id)}:${rule.type}:${dedupeSuffix}`;

    try {
      const ruleLabel = RULE_TITLES[rule.type] ?? rule.type.replace(/_/g, ' ');
      const targetValue = ruleTargetValue(rule, quote);
      const event = await AlertEvent.create({
        ruleId: rule._id,
        symbol: rule.symbol,
        type: rule.type,
        severity: evaluation.severity,
        title: `${rule.symbol} · ${ruleLabel}`,
        message: evaluation.message,
        value: {
          observed: evaluation.value,
          target: targetValue,
          price: quote.price,
          previousClose: quote.previous_close ?? null,
          changePct: quote.change_pct ?? null,
          dayHigh: quote.day_high ?? null,
          dayLow: quote.day_low ?? null,
          yearHigh: quote.year_high ?? null,
          yearLow: quote.year_low ?? null,
          rsi14: quote.rsi14 ?? null,
          asOf: quote.as_of ?? null,
        },
        dedupeKey,
      });
      await AlertRule.updateOne({ _id: rule._id }, { $set: { lastTriggeredAt: new Date() } });
      triggered += 1;

      const email = buildRuleAlertEmail(rule, quote, evaluation);
      const delivery = rule.notifyEmail
        ? await deliverAlertEmail(email.subject, email.text, email.html)
        : { delivered: false, note: 'Email disabled for this rule' };
      await AlertEvent.updateOne(
        { _id: event._id },
        { $set: { delivered: delivery.delivered, deliveryNote: delivery.note } },
      );
      eventBus.emitAlert({
        _id: String(event._id),
        id: String(event._id),
        symbol: event.symbol,
        type: event.type,
        severity: event.severity,
        title: event.title,
        message: event.message,
        value: event.value,
        delivered: delivery.delivered,
        deliveryNote: delivery.note,
        readAt: event.readAt,
        createdAt: event.createdAt,
      });
    } catch (error) {
      if ((error as { code?: string }).code !== '11000') {
        logger.warn('alert_event_failed', { ruleId: String(rule._id), error: String(error) });
      }
    }
  }

  eventBus.emitAlertMonitor(getAlertMonitorSnapshot());
  return { checked: priceRules.length, triggered, quotes: quotes.length };
}

export async function runPriceAlertTick(options: { symbol?: string; force?: boolean } = {}) {
  if (sweeping) return { skipped: true, reason: 'sweep already running' };
  sweeping = true;
  try {
    const filter: Record<string, unknown> = { enabled: true, type: { $ne: 'news_mention' } };
    if (options.symbol) filter.symbol = options.symbol.trim().toUpperCase();
    const rules = (await AlertRule.find(filter).lean()) as unknown as AlertRuleDocument[];
    return await evaluatePriceRules(rules, {
      maxAgeMs: options.force ? 0 : PRICE_MONITOR_INTERVAL_MS,
      symbolFilter: options.symbol,
    });
  } finally {
    sweeping = false;
  }
}

export async function runAlertSweep(options: { force?: boolean } = {}) {
  if (sweeping) return { skipped: true, reason: 'sweep already running' };
  if (!options.force && !istNow().isOpen) return { skipped: true, reason: 'market closed' };
  sweeping = true;
  try {
    const rules = (await AlertRule.find({ enabled: true }).lean()) as unknown as AlertRuleDocument[];
    if (!rules.length) return { checked: 0, triggered: 0 };
    return await evaluatePriceRules(rules, { maxAgeMs: options.force ? 0 : PRICE_MONITOR_INTERVAL_MS });
  } finally {
    sweeping = false;
  }
}

function scheduleNextPriceTick() {
  if (!priceMonitorActive) return;
  priceMonitorTimer = setTimeout(() => {
    void runPriceAlertTick()
      .catch((error) => logger.warn('price_alert_tick_failed', { error: String(error) }))
      .finally(() => {
        if (priceMonitorActive) scheduleNextPriceTick();
      });
  }, PRICE_MONITOR_INTERVAL_MS);
  priceMonitorTimer.unref?.();
}

export function startAlertScheduler() {
  if (!priceMonitorActive) {
    priceMonitorActive = true;
    scheduleNextPriceTick();
    logger.info('price_alert_monitor_started', { intervalMs: PRICE_MONITOR_INTERVAL_MS });
  }
  if (timer) return;
  timer = setInterval(() => {
    void runWatchlistNewsSweep().catch((error) => logger.warn('news_sweep_failed', { error: String(error) }));
  }, env.ALERT_SWEEP_INTERVAL_MS);
  timer.unref?.();
  logger.info('alert_scheduler_started', { intervalMs: env.ALERT_SWEEP_INTERVAL_MS });
}

export function stopAlertScheduler() {
  priceMonitorActive = false;
  if (priceMonitorTimer) clearTimeout(priceMonitorTimer);
  priceMonitorTimer = null;
  if (timer) clearInterval(timer);
  timer = null;
}
