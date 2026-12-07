export const EXAMPLE_STRATEGY_TEMPLATES = [
  {
    key: 'ema_rsi_vwap_momentum',
    strategyName: 'Example: EMA 9/20 + RSI + VWAP Momentum',
    description:
      'Example trend-continuation setup: enters Long when EMA 9 crosses above EMA 20 with RSI > 50, price above VWAP, and volume above 20-bar average.',
    exchange: 'NSE' as const,
    segment: 'EQUITY' as const,
    symbols: ['RELIANCE', 'TCS'],
    timeframe: '5m' as const,
    direction: 'LONG' as const,
    executionMode: 'PAPER' as const,
    isTemplate: true,
    templateDisclaimer:
      'Educational example strategy for testing & simulation only — not a profitable or recommended trading system.',
    entryConditions: {
      logic: 'AND' as const,
      conditions: [
        {
          left: { kind: 'indicator' as const, indicator: 'ema_9' as const },
          operator: 'crosses_above' as const,
          right: { kind: 'indicator' as const, indicator: 'ema_20' as const },
        },
        {
          left: { kind: 'indicator' as const, indicator: 'rsi_14' as const },
          operator: 'gt' as const,
          right: { kind: 'number' as const, value: 50 },
        },
        {
          left: { kind: 'indicator' as const, indicator: 'close' as const },
          operator: 'gt' as const,
          right: { kind: 'indicator' as const, indicator: 'vwap' as const },
        },
        {
          left: { kind: 'indicator' as const, indicator: 'volume' as const },
          operator: 'gt' as const,
          right: { kind: 'indicator' as const, indicator: 'volume_sma_20' as const },
        },
      ],
    },
    exitConditions: {
      logic: 'OR' as const,
      conditions: [
        {
          left: { kind: 'indicator' as const, indicator: 'ema_9' as const },
          operator: 'crosses_below' as const,
          right: { kind: 'indicator' as const, indicator: 'ema_20' as const },
        },
        {
          left: { kind: 'indicator' as const, indicator: 'rsi_14' as const },
          operator: 'lt' as const,
          right: { kind: 'number' as const, value: 40 },
        },
      ],
    },
    riskConfiguration: {
      stopLossPct: 1.2,
      targetPct: 2.5,
      trailingStopPct: 1.0,
      capitalAllocationPct: 20,
      riskPerTradePct: 1.0,
      positionSizing: 'fixed_capital_pct' as const,
      fixedQty: 10,
      maxOpenPositions: 2,
    },
  },
  {
    key: 'supertrend_adx_breakout',
    strategyName: 'Example: Supertrend + ADX Trend Filter',
    description:
      'Example swing/intraday setup combining Supertrend bullish alignment with ADX > 20 trend strength and ORB breakout confirmation.',
    exchange: 'NSE' as const,
    segment: 'EQUITY' as const,
    symbols: ['INFY', 'HDFCBANK'],
    timeframe: '15m' as const,
    direction: 'LONG' as const,
    executionMode: 'PAPER' as const,
    isTemplate: true,
    templateDisclaimer:
      'Educational example strategy for testing & simulation only — not a profitable or recommended trading system.',
    entryConditions: {
      logic: 'AND' as const,
      conditions: [
        {
          left: { kind: 'indicator' as const, indicator: 'supertrend_dir' as const },
          operator: 'eq' as const,
          right: { kind: 'number' as const, value: 1 },
        },
        {
          left: { kind: 'indicator' as const, indicator: 'adx_14' as const },
          operator: 'gt' as const,
          right: { kind: 'number' as const, value: 20 },
        },
        {
          left: { kind: 'indicator' as const, indicator: 'close' as const },
          operator: 'gt' as const,
          right: { kind: 'indicator' as const, indicator: 'orb_high' as const },
        },
      ],
    },
    exitConditions: {
      logic: 'OR' as const,
      conditions: [
        {
          left: { kind: 'indicator' as const, indicator: 'supertrend_dir' as const },
          operator: 'lt' as const,
          right: { kind: 'number' as const, value: 0 },
        },
      ],
    },
    riskConfiguration: {
      stopLossPct: 1.5,
      targetPct: 3.0,
      trailingStopPct: 1.2,
      capitalAllocationPct: 25,
      riskPerTradePct: 1.0,
      positionSizing: 'fixed_capital_pct' as const,
      fixedQty: 10,
      maxOpenPositions: 2,
    },
  },
  {
    key: 'bollinger_mean_reversion',
    strategyName: 'Example: Bollinger Band + RSI Mean Reversion',
    description:
      'Example daily mean-reversion setup: enters Long when price closes below lower Bollinger Band and RSI-14 is below 35; exits at SMA 20 basis.',
    exchange: 'NSE' as const,
    segment: 'EQUITY' as const,
    symbols: ['ITC', 'SBIN'],
    timeframe: '1d' as const,
    direction: 'LONG' as const,
    executionMode: 'BACKTEST' as const,
    isTemplate: true,
    templateDisclaimer:
      'Educational example strategy for testing & simulation only — not a profitable or recommended trading system.',
    entryConditions: {
      logic: 'AND' as const,
      conditions: [
        {
          left: { kind: 'indicator' as const, indicator: 'close' as const },
          operator: 'lt' as const,
          right: { kind: 'indicator' as const, indicator: 'bb_lower' as const },
        },
        {
          left: { kind: 'indicator' as const, indicator: 'rsi_14' as const },
          operator: 'lt' as const,
          right: { kind: 'number' as const, value: 35 },
        },
      ],
    },
    exitConditions: {
      logic: 'OR' as const,
      conditions: [
        {
          left: { kind: 'indicator' as const, indicator: 'close' as const },
          operator: 'gte' as const,
          right: { kind: 'indicator' as const, indicator: 'bb_basis' as const },
        },
      ],
    },
    riskConfiguration: {
      stopLossPct: 3.0,
      targetPct: 6.0,
      trailingStopPct: null,
      capitalAllocationPct: 20,
      riskPerTradePct: 1.5,
      positionSizing: 'fixed_capital_pct' as const,
      fixedQty: 20,
      maxOpenPositions: 3,
    },
  },
];
