import { describe, expect, it } from 'vitest';
import { normalizeSymbol, providerSymbol, tryNormalizeSymbol } from '../src/utils/symbols.js';

describe('symbol normalisation', () => {
  it('strips Yahoo exchange suffixes and upper-cases the ticker', () => {
    expect(normalizeSymbol(' tcs.ns ')).toBe('TCS');
    expect(normalizeSymbol('INFY.BO')).toBe('INFY');
  });

  it('accepts ampersands used by NSE tickers', () => {
    expect(normalizeSymbol('m&m')).toBe('M&M');
  });

  it('rejects empty and unsafe values', () => {
    expect(() => normalizeSymbol('')).toThrow();
    expect(() => normalizeSymbol('../etc/passwd')).toThrow();
    expect(tryNormalizeSymbol('???')).toBeNull();
    expect(tryNormalizeSymbol('TCS')).toBe('TCS');
  });

  it('adds the NSE suffix exactly once and preserves index symbols', () => {
    expect(providerSymbol('TCS')).toBe('TCS.NS');
    expect(providerSymbol('TCS.NS')).toBe('TCS.NS');
    expect(providerSymbol('TCS.BO')).toBe('TCS.BO');
    expect(normalizeSymbol('^nsei')).toBe('^NSEI');
    expect(providerSymbol('^NSEI')).toBe('^NSEI');
  });
});
