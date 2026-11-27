import { describe, expect, it } from 'vitest';
import { evaluateRule } from '../src/services/monitoring/alertEngine.js';
import type { LiveQuote } from '../src/services/market/quoteService.js';

const quote: LiveQuote = {
  symbol: 'TCS',
  price: 420,
  previous_close: 400,
  change_pct: 5,
  rsi14: 72,
  year_high: 420.2,
  year_low: 300,
};

describe('alert rule evaluation', () => {
  it('triggers a price_above rule at or above the level', () => {
    const result = evaluateRule({ type: 'price_above', params: { level: 410 } }, quote);
    expect(result.triggered).toBe(true);
    expect(result.value).toBe(420);
  });

  it('does not trigger price_below when the level is below the price', () => {
    const result = evaluateRule({ type: 'price_below', params: { level: 380 } }, quote);
    expect(result.triggered).toBe(false);
  });

  it('treats negative day moves correctly for change_pct_below', () => {
    const falling = { ...quote, change_pct: -4.2 };
    expect(evaluateRule({ type: 'change_pct_below', params: { thresholdPct: 3 } }, falling).triggered).toBe(true);
    expect(evaluateRule({ type: 'change_pct_below', params: { thresholdPct: 3 } }, quote).triggered).toBe(false);
  });

  it('flags an overbought RSI and a 52-week high test', () => {
    expect(evaluateRule({ type: 'rsi_above', params: { threshold: 70 } }, quote).triggered).toBe(true);
    expect(evaluateRule({ type: 'rsi_below', params: { threshold: 30 } }, quote).triggered).toBe(false);
    expect(evaluateRule({ type: 'year_high_break', params: {} }, quote).triggered).toBe(true);
  });

  it('never triggers on missing market data', () => {
    const empty: LiveQuote = { symbol: 'TCS' };
    for (const type of ['price_above', 'change_pct_below', 'rsi_above', 'year_low_break'] as const) {
      expect(evaluateRule({ type, params: { level: 1, thresholdPct: 1, threshold: 50 } }, empty).triggered).toBe(false);
    }
  });
});
