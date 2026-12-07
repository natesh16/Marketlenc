import { describe, expect, it } from 'vitest';
import { getBrokerAdapter } from '../src/algo-trading/adapters/BrokerAdapter.js';
import { validateAndNormalizeStrategyInput } from '../src/algo-trading/services/StrategyValidationService.js';
import { decryptBrokerCredentials, encryptBrokerCredentials } from '../src/algo-trading/utils/crypto.js';
import { EXAMPLE_STRATEGY_TEMPLATES } from '../src/algo-trading/utils/templates.js';

describe('Algorithmic trading core safeguards', () => {
  it('normalizes symbols and validates strategy condition groups', () => {
    const clean = validateAndNormalizeStrategyInput({
      strategyName: 'EMA Momentum',
      exchange: 'NSE',
      symbols: [' reliance.ns ', 'tcs'],
      timeframe: '5m',
      direction: 'LONG',
      executionMode: 'PAPER',
      entryConditions: {
        logic: 'AND',
        conditions: [
          {
            left: { kind: 'indicator', indicator: 'ema_9' },
            operator: 'crosses_above',
            right: { kind: 'indicator', indicator: 'ema_20' },
          },
        ],
      },
    });
    expect(clean.symbols).toEqual(['RELIANCE', 'TCS']);
    expect(clean.executionMode).toBe('PAPER');
  });

  it('accepts custom period indicators like sma_6 and sma_30', () => {
    const clean = validateAndNormalizeStrategyInput({
      strategyName: 'SMA 6/30 Crossover',
      symbols: ['INFY'],
      strategyConfig: { indicators: ['sma_6', 'sma_30', 'rsi_14'] },
      entryConditions: {
        logic: 'AND',
        conditions: [
          {
            left: { kind: 'indicator', indicator: 'sma_6' },
            operator: 'crosses_above',
            right: { kind: 'indicator', indicator: 'sma_30' },
          },
        ],
      },
    });
    expect(clean.strategyConfig?.indicators).toEqual(['sma_6', 'sma_30', 'rsi_14']);
  });

  it('rejects strategies without entry conditions', () => {
    expect(() =>
      validateAndNormalizeStrategyInput({
        strategyName: 'Empty Strategy',
        symbols: ['INFY'],
        entryConditions: { logic: 'AND', conditions: [] },
      }),
    ).toThrow();
  });

  it('encrypts and decrypts broker credentials with AES-256-GCM without plaintext storage', () => {
    const secret = { apiKey: 'kite_key_123', apiSecret: 'kite_secret_xyz', accessToken: 'tok_999' };
    const encrypted = encryptBrokerCredentials(secret);
    expect(encrypted.encryptedCredentials).not.toContain('kite_secret_xyz');
    expect(decryptBrokerCredentials(encrypted)).toEqual(secret);
  });

  it('blocks live broker order placement when unauthorized', async () => {
    const adapter = getBrokerAdapter('ZERODHA_KITE');
    const res = await adapter.placeLiveOrder(
      { apiKey: 'k', apiSecret: 's' },
      {
        symbol: 'RELIANCE',
        exchange: 'NSE',
        transactionType: 'BUY',
        orderType: 'MARKET',
        quantity: 1,
        idempotencyKey: 'test-key-1',
      },
      false,
    );
    expect(res.accepted).toBe(false);
    expect(res.status).toBe('BLOCKED');
  });

  it('marks all built-in example templates with clear non-recommendation disclaimers', () => {
    expect(EXAMPLE_STRATEGY_TEMPLATES.length).toBeGreaterThanOrEqual(3);
    for (const tpl of EXAMPLE_STRATEGY_TEMPLATES) {
      expect(tpl.isTemplate).toBe(true);
      expect(tpl.templateDisclaimer).toMatch(/not a profitable|testing/i);
    }
  });
});
