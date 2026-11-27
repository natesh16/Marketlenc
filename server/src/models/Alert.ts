import mongoose, { Schema, type InferSchemaType } from 'mongoose';

export const ALERT_TYPES = [
  'price_above',
  'price_below',
  'change_pct_above',
  'change_pct_below',
  'year_high_break',
  'year_low_break',
  'rsi_above',
  'rsi_below',
  'news_mention',
] as const;

const AlertRuleSchema = new Schema(
  {
    symbol: { type: String, required: true, uppercase: true, trim: true, index: true },
    type: { type: String, enum: ALERT_TYPES, required: true },
    params: { type: Schema.Types.Mixed, default: {} },
    enabled: { type: Boolean, default: true },
    cooldownMinutes: { type: Number, default: 60, min: 1 },
    notifyEmail: { type: Boolean, default: true },
    lastTriggeredAt: { type: Date, default: null },
  },
  { timestamps: true },
);

AlertRuleSchema.index({ enabled: 1, symbol: 1 });

export type AlertRuleDocument = InferSchemaType<typeof AlertRuleSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const AlertRule = mongoose.model('AlertRule', AlertRuleSchema);

const AlertEventSchema = new Schema(
  {
    ruleId: { type: Schema.Types.ObjectId, ref: 'AlertRule', index: true },
    symbol: { type: String, required: true, uppercase: true, index: true },
    type: { type: String, required: true },
    severity: { type: String, enum: ['info', 'warning', 'critical'], default: 'info' },
    title: { type: String, required: true },
    message: { type: String, required: true },
    value: { type: Schema.Types.Mixed },
    dedupeKey: { type: String, required: true, unique: true },
    delivered: { type: Boolean, default: false },
    deliveryNote: { type: String, default: null },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

AlertEventSchema.index({ createdAt: -1 });
AlertEventSchema.index({ readAt: 1 });

export type AlertEventDocument = InferSchemaType<typeof AlertEventSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const AlertEvent = mongoose.model('AlertEvent', AlertEventSchema);
