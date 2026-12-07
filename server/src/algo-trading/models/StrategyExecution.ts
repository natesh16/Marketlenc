import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const StrategyExecutionSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    strategyId: { type: Schema.Types.ObjectId, ref: 'AlgoStrategy', required: true, index: true },
    strategyVersionId: { type: Schema.Types.ObjectId, ref: 'StrategyVersion', default: null },
    strategySnapshot: { type: Schema.Types.Mixed, default: null },
    strategyName: { type: String, default: '' },
    symbol: { type: String, required: true, uppercase: true, trim: true },
    exchange: { type: String, enum: ['NSE', 'BSE'], default: 'NSE' },
    timeframe: { type: String, default: '5m' },
    executionMode: { type: String, enum: ['BACKTEST', 'PAPER', 'LIVE'], default: 'PAPER' },
    signalTimestamp: { type: Date, default: () => new Date() },
    candleTimestamp: { type: String, required: true },
    idempotencyKey: { type: String, required: true, unique: true },
    signal: { type: String, enum: ['ENTER_LONG', 'ENTER_SHORT', 'EXIT', 'HOLD'], required: true },
    entryPrice: { type: Number, default: null },
    exitPrice: { type: Number, default: null },
    realizedPnL: { type: Number, default: null },
    evaluatedConditions: { type: Schema.Types.Mixed, default: {} },
    marketDataReference: { type: Schema.Types.Mixed, default: {} },
    executionResult: { type: String, enum: ['NO_ACTION', 'EXECUTED', 'REJECTED', 'SKIPPED', 'ERROR'], default: 'NO_ACTION' },
    timeline: { type: [Schema.Types.Mixed], default: [] },
    errorDetails: { type: String, default: null },
  },
  { timestamps: true },
);

StrategyExecutionSchema.index({ userId: 1, createdAt: -1 });

export type StrategyExecutionDocument = InferSchemaType<typeof StrategyExecutionSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const StrategyExecution = mongoose.model('StrategyExecution', StrategyExecutionSchema);
