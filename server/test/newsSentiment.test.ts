import { describe, expect, it } from 'vitest';
import { analyzeHeadlineSentiment, summarizeSentiments } from '../src/services/market/newsSentiment.js';

describe('market news sentiment analyzer', () => {
  it('tags positive, negative, and neutral headlines accurately', () => {
    const pos = analyzeHeadlineSentiment('Nifty 50 surges to record high on strong FII buying');
    expect(pos.label).toBe('positive');
    expect(pos.tag).toBe('Positive for Market');

    const neg = analyzeHeadlineSentiment('Sensex plunges 600 points as inflation rises and FII selling continues');
    expect(neg.label).toBe('negative');
    expect(neg.tag).toBe('Negative for Market');

    const negated = analyzeHeadlineSentiment('RBI signals no rate hike as inflation cools');
    expect(negated.label).toBe('positive');

    const neu = analyzeHeadlineSentiment('SEBI schedules board meeting for next Tuesday');
    expect(neu.label).toBe('neutral');
  });

  it('summarizes counts and overall bias across headlines', () => {
    const summary = summarizeSentiments([
      { sentiment: analyzeHeadlineSentiment('Nifty rallies 200 points') },
      { sentiment: analyzeHeadlineSentiment('Profit jumps 18% YoY') },
      { sentiment: analyzeHeadlineSentiment('Crude surges on supply fears') },
    ]);
    expect(summary.positive).toBe(2);
    expect(summary.negative).toBe(1);
    expect(summary.neutral).toBe(0);
    expect(summary.overall_label).toBe('positive');
  });
});
