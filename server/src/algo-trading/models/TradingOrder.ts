import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const TradingOrderSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    strategyId: { type: Schema.Types.ObjectId, ref: 'AlgoStrategy', index: true, default: null },
    strategyName: { type: String, default: '' },
    symbol: { type: String, required: true, uppercase: true, trim: true, index: true },
    exchange: { type: String, enum: ['NSE', 'BSE'], default: 'NSE' },
    orderType: { type: String, enum: ['MARKET', 'LIMIT', 'SL', 'SL-M'], default: 'MARKET' },
    transactionType: { type: String, enum: ['BUY', 'SELL'], required: true },
    quantity: { type: Number, required: true, min: 1 },
    orderPrice: { type: Number, default: null },
    executionPrice: { type: Number, default: null },
    charges: { type: Number, default: 0 },
    orderStatus: {
      type: String,
      enum: ['PENDING', 'EXECUTED', 'REJECTED', 'CANCELLED'],
      default: 'PENDING',
      index: true,
    },
    rejectionReason: { type: String, default: null },
    executionMode: { type: String, enum: ['PAPER', 'LIVE'], default: 'PAPER', index: true },
    brokerOrderId: { type: String, default: null },
    idempotencyKey: { type: String, required: true, unique: true },
    marketDataReference: { type: Schema.Types.Mixed, default: null },
    executedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

TradingOrderSchema.index({ userId: 1, createdAt: -1 });

export type TradingOrderDocument = InferSchemaType<typeof TradingOrderSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const TradingOrder = mongoose.model('TradingOrder', TradingOrderSchema);
