import type { Quote } from './types';

export interface OhlcvCandle {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number | null;
}

export function computeSma(candles: OhlcvCandle[], period: number): Array<number | null> {
  if (period <= 0) return candles.map(() => null);
  const out: Array<number | null> = new Array(candles.length).fill(null);
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].c;
    if (i >= period) sum -= candles[i - period].c;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function computeEma(candles: OhlcvCandle[], period: number): Array<number | null> {
  if (period <= 0 || candles.length === 0) return candles.map(() => null);
  const out: Array<number | null> = new Array(candles.length).fill(null);
  if (candles.length < period) return out;
  let seed = 0;
  for (let i = 0; i < period; i++) seed += candles[i].c;
  let prev = seed / period;
  out[period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = period; i < candles.length; i++) {
    prev = candles[i].c * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Session-resetting intraday VWAP using (H+L+C)/3 weighted by bar volume. */
export function computeIntradayVwap(candles: OhlcvCandle[]): Array<number | null> {
  const out: Array<number | null> = new Array(candles.length).fill(null);
  let currentDay = '';
  let cumPV = 0;
  let cumV = 0;
  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i];
    const dayKey = bar.t.slice(0, 10);
    if (dayKey !== currentDay) {
      currentDay = dayKey;
      cumPV = 0;
      cumV = 0;
    }
    const vol = bar.v != null && Number.isFinite(bar.v) && bar.v > 0 ? bar.v : 0;
    if (vol > 0) {
      const typical = (bar.h + bar.l + bar.c) / 3;
      cumPV += typical * vol;
      cumV += vol;
      out[i] = cumV > 0 ? cumPV / cumV : null;
    } else if (cumV > 0) {
      out[i] = cumPV / cumV;
    }
  }
  return out;
}

/**
 * Merge a live quote tick into the latest candle without fabricating future
 * timestamps from local wall-clock time when the underlying feed is delayed.
 */
export function mergeLiveQuoteIntoCandles(
  candles: OhlcvCandle[],
  quote: Quote | null | undefined,
): OhlcvCandle[] {
  if (!candles.length || !quote || quote.error) return candles;
  const price = Number(quote.price);
  if (!Number.isFinite(price) || price <= 0) return candles;

  const last = candles[candles.length - 1];
  const updated: OhlcvCandle = {
    ...last,
    h: Math.max(last.h, price),
    l: Math.min(last.l, price),
    c: price,
  };
  return [...candles.slice(0, -1), updated];
}
