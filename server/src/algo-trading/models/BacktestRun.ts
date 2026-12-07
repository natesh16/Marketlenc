import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const BacktestRunSchema = new Schema(
  {
    strategyId: { type: Schema.Types.ObjectId, ref: 'AlgoStrategy', index: true, default: null },
    strategyName: { type: String, required: true },
    userId: { type: String, required: true, index: true },
    symbol: { type: String, required: true, uppercase: true, trim: true },
    exchange: { type: String, enum: ['NSE', 'BSE'], default: 'NSE' },
    timeframe: { type: String, default: '5m' },
    historicalPeriod: {
      startDate: { type: String, default: null },
      endDate: { type: String, default: null },
    },
    initialCapital: { type: Number, required: true, min: 1000 },
    transactionCostConfiguration: { type: Schema.Types.Mixed, default: {} },
    executionAssumptions: { type: Schema.Types.Mixed, default: {} },
    performanceMetrics: { type: Schema.Types.Mixed, default: {} },
    tradeResults: { type: [Schema.Types.Mixed], default: [] },
    equityCurve: { type: [Schema.Types.Mixed], default: [] },
    drawdownCurve: { type: [Schema.Types.Mixed], default: [] },
    monthlyReturns: { type: [Schema.Types.Mixed], default: [] },
    markers: { type: [Schema.Types.Mixed], default: [] },
    candles: { type: [Schema.Types.Mixed], default: [] },
    dataQuality: { type: Schema.Types.Mixed, default: {} },
    disclaimer: { type: String, default: '' },
    executionStatus: { type: String, enum: ['COMPLETED', 'FAILED'], default: 'COMPLETED' },
    errorMessage: { type: String, default: null },
  },
  { timestamps: true },
);

BacktestRunSchema.index({ userId: 1, createdAt: -1 });

export type BacktestRunDocument = InferSchemaType<typeof BacktestRunSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const BacktestRun = mongoose.model('BacktestRun', BacktestRunSchema);
