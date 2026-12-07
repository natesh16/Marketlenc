import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeSearchInput, searchStocksFallback } from '../src/services/market/marketSearchFallback.js';

describe('marketSearchFallback', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes NSE/BSE prefixes and suffixes', () => {
    expect(normalizeSearchInput('NSE:INFY')).toEqual({ cleanTerm: 'INFY', preferredExchange: 'NSE' });
    expect(normalizeSearchInput('tcs.ns')).toEqual({ cleanTerm: 'tcs', preferredExchange: 'NSE' });
    expect(normalizeSearchInput('bse:500325.bo')).toEqual({ cleanTerm: '500325', preferredExchange: 'BSE' });
  });

  it('finds previously missing midcap/PSU tickers offline and merges external results', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      json: async () => ({}),
    } as Response);

    const hal = await searchStocksFallback('HAL', 10);
    expect(hal.results[0]?.symbol).toBe('HAL');

    const bel = await searchStocksFallback('bharat electronics', 10);
    expect(bel.results.some((r) => r.symbol === 'BEL')).toBe(true);
  });
});
