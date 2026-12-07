import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const ConditionOperandSchema = new Schema(
  {
    kind: { type: String, enum: ['indicator', 'number'], required: true },
    indicator: { type: String, default: undefined },
    value: { type: Number, default: undefined },
    multiplier: { type: Number, default: undefined },
  },
  { _id: false },
);

const ConditionRuleSchema = new Schema(
  {
    left: { type: ConditionOperandSchema, required: true },
    operator: {
      type: String,
      enum: ['gt', 'gte', 'lt', 'lte', 'eq', 'crosses_above', 'crosses_below'],
      required: true,
    },
    right: { type: ConditionOperandSchema, required: true },
  },
  { _id: false },
);

const ConditionGroupSchema = new Schema(
  {
    logic: { type: String, enum: ['AND', 'OR'], default: 'AND' },
    conditions: { type: [ConditionRuleSchema], default: [] },
  },
  { _id: false },
);

const StrategyRiskConfigSchema = new Schema(
  {
    stopLossPct: { type: Number, default: 1.5, min: 0.05, max: 50 },
    targetPct: { type: Number, default: 3.0, min: 0.05, max: 200 },
    trailingStopPct: { type: Number, default: null },
    capitalAllocationPct: { type: Number, default: 20, min: 1, max: 100 },
    riskPerTradePct: { type: Number, default: 1, min: 0.1, max: 20 },
    positionSizing: { type: String, enum: ['fixed_capital_pct', 'risk_per_trade', 'fixed_qty'], default: 'fixed_capital_pct' },
    fixedQty: { type: Number, default: 10, min: 1 },
    maxOpenPositions: { type: Number, default: 2, min: 1, max: 25 },
  },
  { _id: false },
);

const AlgoStrategySchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    strategyName: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 1000 },
    exchange: { type: String, enum: ['NSE', 'BSE'], default: 'NSE' },
    segment: { type: String, enum: ['EQUITY', 'FO'], default: 'EQUITY' },
    symbols: { type: [String], required: true, default: ['RELIANCE'] },
    timeframe: { type: String, enum: ['1m', '5m', '15m', '30m', '1h', '1d'], default: '5m' },
    direction: { type: String, enum: ['LONG', 'SHORT', 'BOTH'], default: 'LONG' },
    strategyConfig: { type: Schema.Types.Mixed, default: {} },
    strategyRuntimeState: { type: Schema.Types.Mixed, default: {} },
    entryConditions: { type: ConditionGroupSchema, required: true },
    exitConditions: { type: ConditionGroupSchema, default: () => ({ logic: 'OR', conditions: [] }) },
    riskConfiguration: { type: StrategyRiskConfigSchema, default: () => ({}) },
    executionMode: { type: String, enum: ['BACKTEST', 'PAPER', 'LIVE'], default: 'PAPER' },
    status: { type: String, enum: ['DRAFT', 'ACTIVE', 'PAUSED', 'STOPPED'], default: 'DRAFT', index: true },
    executionStatus: {
      type: String,
      enum: ['DRAFT', 'BACKTESTING', 'READY', 'PAPER_RUNNING', 'PAUSED', 'STOPPED', 'LIVE_RUNNING'],
      default: 'DRAFT',
    },
    archived: { type: Boolean, default: false, index: true },
    currentVersion: { type: Number, default: 1, min: 1 },
    currentVersionId: { type: Schema.Types.ObjectId, ref: 'StrategyVersion', default: null },
    lastBacktestSummary: { type: Schema.Types.Mixed, default: null },
    isTemplate: { type: Boolean, default: false },
    templateDisclaimer: { type: String, default: null },
    liveAuthorized: { type: Boolean, default: false },
    liveAuthorizedAt: { type: Date, default: null },
    lastEvaluatedAt: { type: Date, default: null },
    lastSignal: { type: String, default: null },
  },
  { timestamps: true },
);

AlgoStrategySchema.index({ userId: 1, status: 1, updatedAt: -1 });
AlgoStrategySchema.index({ status: 1, executionMode: 1 });

export type AlgoStrategyDocument = InferSchemaType<typeof AlgoStrategySchema> & {
  _id: mongoose.Types.ObjectId;
};
export const AlgoStrategy = mongoose.model('AlgoStrategy', AlgoStrategySchema);
