import { z } from 'zod';

export const SUPPORTED_ALGO_INDICATORS = [
  'close',
  'open',
  'high',
  'low',
  'volume',
  'prev_close',
  'ema_9',
  'ema_20',
  'ema_50',
  'ema_200',
  'sma_20',
  'sma_50',
  'volume_sma_20',
  'rsi_14',
  'macd',
  'macd_signal',
  'macd_hist',
  'vwap',
  'bb_upper',
  'bb_basis',
  'bb_lower',
  'atr_14',
  'supertrend',
  'supertrend_dir',
  'adx_14',
  'orb_high',
  'orb_low',
] as const;

const indicatorStringSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine(
    (val) =>
      (SUPPORTED_ALGO_INDICATORS as readonly string[]).includes(val) ||
      /^(sma|ema|rsi)_\d{1,3}$/.test(val),
    { message: 'Unsupported indicator identifier' },
  );

export const conditionOperandSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('indicator'),
    indicator: indicatorStringSchema,
    multiplier: z.number().positive().max(100).optional(),
  }),
  z.object({
    kind: z.literal('number'),
    value: z.number().finite(),
  }),
]);

export const conditionRuleSchema = z.object({
  left: conditionOperandSchema,
  operator: z.enum(['gt', 'gte', 'lt', 'lte', 'eq', 'crosses_above', 'crosses_below']),
  right: conditionOperandSchema,
});

export const conditionGroupSchema = z.object({
  logic: z.enum(['AND', 'OR']).default('AND'),
  conditions: z.array(conditionRuleSchema).max(20),
});

export const strategyRiskConfigSchema = z.object({
  stopLossPct: z.coerce.number().min(0.05).max(50).default(1.5),
  targetPct: z.coerce.number().min(0.05).max(200).default(3.0),
  trailingStopPct: z.coerce.number().min(0.05).max(50).nullable().optional().default(null),
  capitalAllocationPct: z.coerce.number().min(1).max(100).default(20),
  riskPerTradePct: z.coerce.number().min(0.1).max(20).default(1),
  positionSizing: z.enum(['fixed_capital_pct', 'risk_per_trade', 'fixed_qty']).default('fixed_capital_pct'),
  fixedQty: z.coerce.number().int().min(1).max(100_000).default(10),
  maxOpenPositions: z.coerce.number().int().min(1).max(25).default(2),
});

export const createStrategySchema = z.object({
  strategyName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().default(''),
  exchange: z.enum(['NSE', 'BSE']).default('NSE'),
  segment: z.enum(['EQUITY', 'FO']).default('EQUITY'),
  symbols: z.array(z.string().trim().min(1).max(24)).min(1).max(20),
  timeframe: z.enum(['1m', '5m', '15m', '30m', '1h', '1d']).default('5m'),
  direction: z.enum(['LONG', 'SHORT', 'BOTH']).default('LONG'),
  executionMode: z.enum(['BACKTEST', 'PAPER', 'LIVE']).default('PAPER'),
  strategyConfig: z
    .object({
      indicators: z.array(z.union([z.string(), z.record(z.unknown())])).max(30).optional(),
    })
    .passthrough()
    .optional()
    .default({}),
  entryConditions: conditionGroupSchema.refine((g) => g.conditions.length >= 1, {
    message: 'At least one entry condition is required',
  }),
  exitConditions: conditionGroupSchema.optional().default({ logic: 'OR', conditions: [] }),
  riskConfiguration: strategyRiskConfigSchema.optional().default({}),
});

export const updateStrategySchema = createStrategySchema.partial();

export const backtestRequestSchema = z.object({
  strategyId: z.string().optional(),
  symbol: z.string().trim().min(1).max(24),
  exchange: z.enum(['NSE', 'BSE']).default('NSE'),
  timeframe: z.enum(['1m', '5m', '15m', '30m', '1h', '1d']).default('5m'),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
  initialCapital: z.coerce.number().min(1000).max(100_000_000).default(100_000),
  positionSizing: z.enum(['fixed_capital_pct', 'risk_per_trade', 'fixed_qty']).default('fixed_capital_pct'),
  capitalPct: z.coerce.number().min(1).max(100).default(25),
  fixedQty: z.coerce.number().int().min(1).max(100_000).default(10),
  brokeragePct: z.coerce.number().min(0).max(5).default(0.03),
  brokerageCap: z.coerce.number().min(0).max(1000).default(20),
  slippageBps: z.coerce.number().min(0).max(500).default(5),
  sttPct: z.coerce.number().min(0).max(2).default(0.025),
  stopLossPct: z.coerce.number().min(0.05).max(50).nullable().optional(),
  targetPct: z.coerce.number().min(0.05).max(200).nullable().optional(),
  trailingStopPct: z.coerce.number().min(0.05).max(50).nullable().optional(),
  strategy: createStrategySchema.optional(),
});

export const optimizeRequestSchema = backtestRequestSchema.extend({
  slGrid: z.array(z.coerce.number().min(0.1).max(25)).min(1).max(5).default([1.0, 1.5, 2.0]),
  targetGrid: z.array(z.coerce.number().min(0.2).max(50)).min(1).max(5).default([2.0, 3.0, 4.5]),
});

export const paperOrderRequestSchema = z.object({
  strategyId: z.string().optional().nullable(),
  symbol: z.string().trim().min(1).max(24),
  exchange: z.enum(['NSE', 'BSE']).default('NSE'),
  transactionType: z.enum(['BUY', 'SELL']),
  orderType: z.enum(['MARKET', 'LIMIT', 'SL', 'SL-M']).default('MARKET'),
  quantity: z.coerce.number().int().min(1).max(100_000),
  orderPrice: z.coerce.number().positive().optional().nullable(),
  stopLoss: z.coerce.number().positive().optional().nullable(),
  target: z.coerce.number().positive().optional().nullable(),
});

export const riskConfigUpdateSchema = z.object({
  maximumCapital: z.coerce.number().min(1000).max(1_000_000_000),
  maximumPositionSize: z.coerce.number().min(500).max(500_000_000),
  maximumDailyLoss: z.coerce.number().min(100).max(100_000_000),
  maximumOpenPositions: z.coerce.number().int().min(1).max(50),
  maximumTradesPerDay: z.coerce.number().int().min(1).max(200),
  maximumStrategyAllocation: z.coerce.number().min(500).max(500_000_000),
  riskPerTradePct: z.coerce.number().min(0.1).max(10),
  consecutiveLossLimit: z.coerce.number().int().min(1).max(20),
  tradingSessionOnly: z.boolean(),
});

export const killSwitchSchema = z.object({
  enabled: z.boolean(),
  reason: z.string().trim().max(240).optional().default('Manual operator action'),
});

export const brokerConfigSchema = z.object({
  brokerName: z.enum(['ZERODHA_KITE', 'UPSTOX', 'ANGEL_ONE']),
  apiKey: z.string().trim().min(4).max(200),
  apiSecret: z.string().trim().min(4).max(200),
  accessToken: z.string().trim().max(500).optional().default(''),
  clientId: z.string().trim().max(80).optional().default(''),
});

export const liveAuthSchema = z.object({
  brokerName: z.enum(['ZERODHA_KITE', 'UPSTOX', 'ANGEL_ONE']),
  authorize: z.boolean(),
  confirmationPhrase: z.string().trim(),
});
