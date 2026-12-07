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

export function computeBollingerBands(
  candles: OhlcvCandle[],
  period = 20,
  mult = 2,
): { upper: Array<number | null>; basis: Array<number | null>; lower: Array<number | null> } {
  const n = candles.length;
  const upper: Array<number | null> = new Array(n).fill(null);
  const basis: Array<number | null> = new Array(n).fill(null);
  const lower: Array<number | null> = new Array(n).fill(null);
  if (period <= 1 || n < period) return { upper, basis, lower };

  for (let i = period - 1; i < n; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].c;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = candles[j].c - mean;
      sq += d * d;
    }
    const std = Math.sqrt(sq / period);
    basis[i] = mean;
    upper[i] = mean + mult * std;
    lower[i] = mean - mult * std;
  }
  return { upper, basis, lower };
}

/** Wilder's smoothed RSI matching TradingView's built-in RSI(14). */
export function computeRsi(candles: OhlcvCandle[], period = 14): Array<number | null> {
  const n = candles.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period <= 0 || n <= period) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = candles[i].c - candles[i - 1].c;
    if (diff > 0) avgGain += diff;
    else avgLoss += -diff;
  }
  avgGain /= period;
  avgLoss /= period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < n; i++) {
    const diff = candles[i].c - candles[i - 1].c;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/** Standard EMA helper over nullable numeric series. */
function emaSeries(values: Array<number | null>, period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  const k = 2 / (period + 1);
  let seedSum = 0;
  let seedCount = 0;
  let prev: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null || !Number.isFinite(v)) continue;
    if (prev == null) {
      seedSum += v;
      seedCount++;
      if (seedCount === period) {
        prev = seedSum / period;
        out[i] = prev;
      }
    } else {
      prev = v * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

export function computeMacd(
  candles: OhlcvCandle[],
  fast = 12,
  slow = 26,
  signalPeriod = 9,
): { macd: Array<number | null>; signal: Array<number | null>; histogram: Array<number | null> } {
  const n = candles.length;
  const emaFast = computeEma(candles, fast);
  const emaSlow = computeEma(candles, slow);
  const macd: Array<number | null> = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (emaFast[i] != null && emaSlow[i] != null) {
      macd[i] = (emaFast[i] as number) - (emaSlow[i] as number);
    }
  }
  const signal = emaSeries(macd, signalPeriod);
  const histogram: Array<number | null> = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (macd[i] != null && signal[i] != null) {
      histogram[i] = (macd[i] as number) - (signal[i] as number);
    }
  }
  return { macd, signal, histogram };
}
