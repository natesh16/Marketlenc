import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const StrategyTradeSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    strategyId: { type: Schema.Types.ObjectId, ref: 'AlgoStrategy', index: true, default: null },
    strategyVersionId: { type: Schema.Types.ObjectId, ref: 'StrategyVersion', default: null },
    strategySnapshot: { type: Schema.Types.Mixed, default: null },
    strategyName: { type: String, default: 'Manual Paper Trade', index: true },
    executionId: { type: Schema.Types.ObjectId, ref: 'StrategyExecution', default: null },
    positionId: { type: Schema.Types.ObjectId, ref: 'TradingPosition', default: null, index: true },
    symbol: { type: String, required: true, uppercase: true, trim: true, index: true },
    exchange: { type: String, enum: ['NSE', 'BSE'], default: 'NSE' },
    timeframe: { type: String, default: '5m' },
    executionMode: { type: String, enum: ['BACKTEST', 'PAPER', 'LIVE'], default: 'PAPER', index: true },
    side: { type: String, enum: ['LONG', 'SHORT'], default: 'LONG' },
    quantity: { type: Number, required: true, min: 1 },
    signalTimestamp: { type: Date, default: null },
    entryDate: { type: Date, required: true, index: true },
    exitDate: { type: Date, required: true, index: true },
    entryPrice: { type: Number, required: true },
    exitPrice: { type: Number, required: true },
    stopLoss: { type: Number, default: null },
    target: { type: Number, default: null },
    grossPnL: { type: Number, required: true },
    charges: { type: Number, default: 0 },
    netPnL: { type: Number, required: true },
    exitReason: { type: String, default: 'SIGNAL_EXIT' },
    holdingMinutes: { type: Number, default: 0 },
  },
  { timestamps: true },
);

StrategyTradeSchema.index({ userId: 1, exitDate: -1 });

export type StrategyTradeDocument = InferSchemaType<typeof StrategyTradeSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const StrategyTrade = mongoose.model('StrategyTrade', StrategyTradeSchema);
