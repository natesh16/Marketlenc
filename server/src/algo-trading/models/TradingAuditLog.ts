import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const TradingAuditLogSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    category: {
      type: String,
      enum: ['STRATEGY', 'BACKTEST', 'PAPER_ORDER', 'LIVE_ORDER', 'RISK', 'KILL_SWITCH', 'BROKER'],
      required: true,
      index: true,
    },
    action: { type: String, required: true },
    severity: { type: String, enum: ['info', 'warning', 'critical'], default: 'info' },
    message: { type: String, required: true },
    details: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

TradingAuditLogSchema.index({ userId: 1, createdAt: -1 });

export type TradingAuditLogDocument = InferSchemaType<typeof TradingAuditLogSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const TradingAuditLog = mongoose.model('TradingAuditLog', TradingAuditLogSchema);
