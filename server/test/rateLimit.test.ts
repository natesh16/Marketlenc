import { describe, expect, it } from 'vitest';
import { isRateLimitExempt } from '../src/middleware/rateLimit.js';

describe('rate limit exemptions', () => {
  it('exempts health, readiness, and SSE streams', () => {
    expect(isRateLimitExempt('/v1/health')).toBe(true);
    expect(isRateLimitExempt('/v1/ready')).toBe(true);
    expect(isRateLimitExempt('/v1/market/stream/quotes')).toBe(true);
    expect(isRateLimitExempt('/v1/market/stream/india-overview')).toBe(true);
    expect(isRateLimitExempt('/v1/alerts/stream')).toBe(true);
    expect(isRateLimitExempt('/v1/alerts/monitor/stream')).toBe(true);
    expect(isRateLimitExempt('/v1/research/12345/stream')).toBe(true);
  });

  it('does not exempt normal REST API endpoints', () => {
    expect(isRateLimitExempt('/v1/market/quotes')).toBe(false);
    expect(isRateLimitExempt('/v1/market/search')).toBe(false);
    expect(isRateLimitExempt('/v1/alerts/sweep')).toBe(false);
    expect(isRateLimitExempt('/v1/research/ITC')).toBe(false);
  });
});
