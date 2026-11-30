import { describe, expect, it } from 'vitest';
import {
  evaluateRule,
  formatNewsHeadlineMessage,
  isRecentNews,
  matchesNewsKeywords,
  newsArticleDedupeKey,
  ruleTargetValue,
} from '../src/services/monitoring/alertEngine.js';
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

  it('deduplicates news articles deterministically by symbol and normalized title', () => {
    const a = newsArticleDedupeKey('itc', { title: 'ITC Q4 Results Beat Estimates', url: 'https://a.com' });
    const b = newsArticleDedupeKey('ITC', { title: '  itc q4 results beat estimates ', url: 'https://b.com' });
    const c = newsArticleDedupeKey('TCS', { title: 'ITC Q4 Results Beat Estimates', url: 'https://a.com' });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('filters news headlines by optional comma-separated keywords', () => {
    expect(matchesNewsKeywords('ITC declares interim dividend', undefined)).toBe(true);
    expect(matchesNewsKeywords('ITC declares interim dividend', 'earnings, dividend')).toBe(true);
    expect(matchesNewsKeywords('ITC opens new factory', 'earnings, dividend')).toBe(false);
  });

  it('checks news recency within the configured window', () => {
    const now = Date.parse('2026-11-27T12:00:00Z');
    expect(isRecentNews('2026-11-27T08:00:00Z', 48, now)).toBe(true);
    expect(isRecentNews('2026-11-20T08:00:00Z', 48, now)).toBe(false);
    expect(isRecentNews(undefined, 48, now)).toBe(true);
  });

  it('formats news alert messages cleanly without raw URLs', () => {
    const msg = formatNewsHeadlineMessage({
      publisher: 'Economic Times',
      published_at: '2026-11-30T04:45:00Z',
    });
    expect(msg).toContain('Published by Economic Times');
    expect(msg).not.toMatch(/https?:\/\//);
  });

  it('extracts rule target values for price, percentage, RSI, and 52-week rules', () => {
    expect(ruleTargetValue({ type: 'price_above', params: { level: 450 } }, quote)).toBe(450);
    expect(ruleTargetValue({ type: 'change_pct_below', params: { thresholdPct: 3 } }, quote)).toBe(3);
    expect(ruleTargetValue({ type: 'rsi_above', params: { threshold: 70 } }, quote)).toBe(70);
    expect(ruleTargetValue({ type: 'year_high_break', params: {} }, quote)).toBe(420.2);
  });
});
