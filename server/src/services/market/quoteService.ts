import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errors.js';
import { QuoteSnapshot } from '../../models/QuoteSnapshot.js';
import { logger } from '../../utils/logger.js';
import { normalizeSymbol, providerSymbol } from '../../utils/symbols.js';
import { istNow, quoteTtlMs } from '../market/marketClock.js';
import { fetchCandles, fetchMarketStatus, fetchQuotes, type PythonQuote } from '../pythonClient.js';

export interface LiveQuote {
  symbol: string;
  provider_symbol?: string;
  price?: number | null;
  previous_close?: number | null;
  change?: number | null;
  change_pct?: number | null;
  day_open?: number | null;
  day_high?: number | null;
  day_low?: number | null;
  year_high?: number | null;
  year_low?: number | null;
  volume?: number | null;
  avg_volume_20d?: number | null;
  currency?: string;
  rsi14?: number | null;
  ma20?: number | null;
  ma50?: number | null;
  ma200?: number | null;
  market_state?: string;
  provider?: string;
  delay_seconds?: number;
  as_of?: string;
  is_stale?: boolean;
  stale_reason?: string | null;
  error?: string;
  cache?: string;
  captured_at?: string;
  [key: string]: unknown;
}

type CacheEntry = { at: number; quote: LiveQuote };

const cache = new Map<string, CacheEntry>();
const lastPersisted = new Map<string, number>();
const inFlightBatches = new Map<string, Promise<Map<string, LiveQuote>>>();
const candleCache = new Map<string, { at: number; ttlMs: number; data: Record<string, unknown> }>();
const inFlightCandles = new Map<string, Promise<Record<string, unknown>>>();
let statusCache: { at: number; data: Record<string, unknown> } | null = null;
let inFlightStatus: Promise<Record<string, unknown>> | null = null;

function baseFromProvider(symbol: unknown): string {
  return String(symbol ?? '').toUpperCase().replace(/\.(NS|BO)$/, '');
}

function persistQuote(quote: LiveQuote) {
  if (quote.error || quote.price == null) return;
  const now = Date.now();
  const key = quote.symbol;
  if (now - (lastPersisted.get(key) ?? 0) < env.QUOTE_SNAPSHOT_PERSIST_MS) return;
  lastPersisted.set(key, now);
  void QuoteSnapshot.updateOne(
    { symbol: key },
    {
      $set: {
        price: quote.price,
        changePct: quote.change_pct ?? null,
        marketState: quote.market_state ?? istNow().state,
        provider: quote.provider ?? null,
        asOf: quote.as_of ?? null,
        delaySeconds: quote.delay_seconds ?? null,
        quote,
      },
    },
    { upsert: true },
  ).catch((error: unknown) => logger.debug('quote_snapshot_write_failed', { error: String(error) }));
}

async function fallbackQuotes(symbols: string[]): Promise<Map<string, LiveQuote>> {
  const rows = await QuoteSnapshot.find({ symbol: { $in: symbols } }).lean();
  const result = new Map<string, LiveQuote>();
  for (const row of rows as unknown as Array<Record<string, unknown>>) {
    const stored = (row.quote ?? {}) as LiveQuote;
    result.set(String(row.symbol), {
      ...stored,
      symbol: String(row.symbol),
      is_stale: true,
      stale_reason: 'Live provider unavailable; showing the last stored snapshot.',
      cache: 'database',
      captured_at: row.updatedAt ? new Date(row.updatedAt as string).toISOString() : undefined,
    });
  }
  return result;
}

export async function getQuotes(
  rawSymbols: string[],
  options: { force?: boolean; maxAgeMs?: number; includeTechnicals?: boolean } = {},
): Promise<{ quotes: LiveQuote[]; marketState: string; providerStatus?: unknown }> {
  const symbols: string[] = [];
  for (const raw of rawSymbols) {
    try {
      const base = normalizeSymbol(raw);
      if (!symbols.includes(base)) symbols.push(base);
    } catch {
      // Ignore invalid symbols here; route-level validation reports them.
    }
  }
  if (!symbols.length) return { quotes: [], marketState: istNow().state };

  const ttl = options.maxAgeMs ?? quoteTtlMs();
  const now = Date.now();
  const quotes: LiveQuote[] = [];
  const missing: string[] = [];

  for (const symbol of symbols) {
    const hit = cache.get(symbol);
    if (!options.force && hit && now - hit.at < ttl) {
      quotes.push({ ...hit.quote, cache: 'memory' });
    } else {
      missing.push(symbol);
    }
  }

  if (missing.length) {
    const technicals = options.includeTechnicals !== false;
    const maxAgeSeconds = options.maxAgeMs != null ? Math.max(1, Math.round(options.maxAgeMs / 1000)) : undefined;
    const batchKey = `${[...missing].sort().join(',')}:${technicals ? '1' : '0'}:${maxAgeSeconds ?? 'default'}`;
    let pending = inFlightBatches.get(batchKey);
    if (!pending) {
      pending = (async () => {
        const fetched = new Map<string, LiveQuote>();
        try {
          const response = await fetchQuotes(missing.map(providerSymbol), {
            technicals,
            maxAgeSeconds,
          });
          const byBase = new Map<string, PythonQuote>();
          for (const quote of response.quotes ?? []) byBase.set(baseFromProvider(quote.symbol), quote);
          for (const symbol of missing) {
            const upstream = byBase.get(symbol);
            if (!upstream) {
              const fallback = await fallbackQuotes([symbol]);
              fetched.set(
                symbol,
                fallback.get(symbol) ?? {
                  symbol,
                  is_stale: true,
                  stale_reason: 'No quote returned by provider.',
                  cache: 'none',
                },
              );
              continue;
            }
            const prevQuote = cache.get(symbol)?.quote;
            const rawQuote: LiveQuote = { ...(upstream as LiveQuote), symbol, cache: 'provider' };
            if (rawQuote.error) {
              const fallback = await fallbackQuotes([symbol]);
              fetched.set(symbol, fallback.get(symbol) ?? rawQuote);
              continue;
            }
            const quote: LiveQuote = !technicals && prevQuote
              ? {
                  ...rawQuote,
                  rsi14: rawQuote.rsi14 ?? prevQuote.rsi14 ?? null,
                  ma20: rawQuote.ma20 ?? prevQuote.ma20 ?? null,
                  ma50: rawQuote.ma50 ?? prevQuote.ma50 ?? null,
                  ma200: rawQuote.ma200 ?? prevQuote.ma200 ?? null,
                  year_high: rawQuote.year_high ?? prevQuote.year_high ?? null,
                  year_low: rawQuote.year_low ?? prevQuote.year_low ?? null,
                  avg_volume_20d: rawQuote.avg_volume_20d ?? prevQuote.avg_volume_20d ?? null,
                }
              : rawQuote;
            cache.set(symbol, { at: Date.now(), quote });
            persistQuote(quote);
            fetched.set(symbol, quote);
          }
        } catch (error) {
          logger.warn('quote_provider_failed', { symbols: missing, error: String(error) });
          const fallback = await fallbackQuotes(missing);
          for (const symbol of missing) {
            fetched.set(
              symbol,
              fallback.get(symbol) ?? {
                symbol,
                is_stale: true,
                stale_reason: error instanceof AppError ? error.message : 'Quote provider unavailable.',
                cache: 'none',
              },
            );
          }
        } finally {
          inFlightBatches.delete(batchKey);
        }
        return fetched;
      })();
      inFlightBatches.set(batchKey, pending);
    }
    const fetchedMap = await pending;
    for (const symbol of missing) {
      const q = fetchedMap.get(symbol);
      if (q) quotes.push(q);
    }
  }

  const order = new Map(symbols.map((symbol, index) => [symbol, index]));
  quotes.sort((a, b) => (order.get(a.symbol) ?? 99) - (order.get(b.symbol) ?? 99));
  return { quotes, marketState: istNow().state };
}

export async function getQuote(symbol: string): Promise<LiveQuote> {
  const result = await getQuotes([symbol]);
  const quote = result.quotes[0];
  if (!quote) throw new AppError(404, 'quote_not_found', `No quote available for ${symbol}`);
  return quote;
}

export async function getCandles(
  symbol: string,
  interval: string,
  range: string,
  options: { force?: boolean } = {},
) {
  const base = normalizeSymbol(symbol);
  const allowedIntervals = new Set(['1m', '5m', '15m', '30m', '1h', '1d']);
  const allowedRanges = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y']);
  const safeInterval = allowedIntervals.has(interval) ? interval : '5m';
  let safeRange = allowedRanges.has(range) ? range : '1d';
  if (safeInterval === '1m' && safeRange !== '1d' && safeRange !== '5d') {
    safeRange = '1d';
  }
  const key = `${base}:${safeInterval}:${safeRange}`;
  const now = Date.now();
  const cached = candleCache.get(key);
  if (!options.force && cached && now - cached.at < cached.ttlMs) {
    return { ...cached.data, cache: 'memory' };
  }

  let pending = options.force ? undefined : inFlightCandles.get(key);
  if (!pending) {
    const ttlMs = safeInterval === '1m' ? 15_000 : safeInterval === '1h' || safeInterval === '1d' ? 120_000 : 30_000;
    pending = fetchCandles(providerSymbol(base), safeInterval, safeRange)
      .then((payload) => {
        const result = { ...payload, symbol: base, interval: safeInterval, range: safeRange, cache: 'miss' };
        if (candleCache.size >= 200) {
          const oldestKey = candleCache.keys().next().value;
          if (oldestKey) candleCache.delete(oldestKey);
        }
        candleCache.set(key, { at: Date.now(), ttlMs, data: result });
        return result;
      })
      .finally(() => {
        inFlightCandles.delete(key);
      });
    if (!options.force) inFlightCandles.set(key, pending);
  }
  return pending;
}

export async function getMarketStatus() {
  const now = Date.now();
  if (statusCache && now - statusCache.at < 15_000) {
    return statusCache.data;
  }
  if (!inFlightStatus) {
    inFlightStatus = (async () => {
      const local = istNow();
      try {
        const upstream = await fetchMarketStatus();
        const result = { ...upstream, local, source: 'python-service' };
        statusCache = { at: Date.now(), data: result };
        return result;
      } catch (error) {
        return {
          state: local.state,
          is_open: local.isOpen,
          is_trading_day: local.isTradingDay,
          now_ist: local.nowIst,
          time_label: local.timeLabel,
          source: 'local-fallback',
          error: error instanceof AppError ? error.message : 'Market status provider unavailable',
          market_data: { provider: 'Yahoo Finance via yfinance (unofficial, delayed)' },
        };
      } finally {
        inFlightStatus = null;
      }
    })();
  }
  return inFlightStatus;
}
