import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const TradingRiskConfigurationSchema = new Schema(
  {
    userId: { type: String, required: true, unique: true },
    maximumCapital: { type: Number, default: 500_000, min: 1000 },
    maximumPositionSize: { type: Number, default: 125_000, min: 500 },
    maximumDailyLoss: { type: Number, default: 15_000, min: 100 },
    maximumOpenPositions: { type: Number, default: 5, min: 1, max: 50 },
    maximumTradesPerDay: { type: Number, default: 20, min: 1, max: 200 },
    maximumStrategyAllocation: { type: Number, default: 150_000, min: 500 },
    riskPerTradePct: { type: Number, default: 1.5, min: 0.1, max: 10 },
    consecutiveLossLimit: { type: Number, default: 4, min: 1, max: 20 },
    tradingSessionOnly: { type: Boolean, default: false },
    killSwitchEnabled: { type: Boolean, default: false },
    killSwitchReason: { type: String, default: null },
    killSwitchActivatedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type TradingRiskConfigurationDocument = InferSchemaType<typeof TradingRiskConfigurationSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const TradingRiskConfiguration = mongoose.model(
  'TradingRiskConfiguration',
  TradingRiskConfigurationSchema,
);
