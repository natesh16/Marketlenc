import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const TradingPositionSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    strategyId: { type: Schema.Types.ObjectId, ref: 'AlgoStrategy', index: true, default: null },
    strategyName: { type: String, default: '' },
    symbol: { type: String, required: true, uppercase: true, trim: true, index: true },
    exchange: { type: String, enum: ['NSE', 'BSE'], default: 'NSE' },
    side: { type: String, enum: ['LONG', 'SHORT'], default: 'LONG' },
    quantity: { type: Number, required: true, min: 0 },
    averageEntryPrice: { type: Number, required: true },
    currentPrice: { type: Number, required: true },
    stopLoss: { type: Number, default: null },
    target: { type: Number, default: null },
    trailingStopPct: { type: Number, default: null },
    extremePrice: { type: Number, default: null },
    entryCharges: { type: Number, default: 0 },
    realizedPnL: { type: Number, default: 0 },
    unrealizedPnL: { type: Number, default: 0 },
    executionMode: { type: String, enum: ['PAPER', 'LIVE'], default: 'PAPER' },
    positionStatus: { type: String, enum: ['OPEN', 'CLOSED'], default: 'OPEN', index: true },
    exitReason: { type: String, default: null },
    openedAt: { type: Date, default: () => new Date() },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

TradingPositionSchema.index({ userId: 1, positionStatus: 1, updatedAt: -1 });
TradingPositionSchema.index({ userId: 1, strategyId: 1, symbol: 1, positionStatus: 1 });

export type TradingPositionDocument = InferSchemaType<typeof TradingPositionSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const TradingPosition = mongoose.model('TradingPosition', TradingPositionSchema);
