import mongoose, { Schema } from 'mongoose';

export const GOLD_INSTRUMENTS = ['XAUUSD', 'MCX_GOLD', 'MCX_GOLD_MINI', 'GOLD_24K_INR', 'GOLD_22K_INR', 'USDINR', 'XAGUSD'] as const;

const GoldPriceHistorySchema = new Schema({
  instrument: { type: String, enum: GOLD_INSTRUMENTS, required: true },
  timeframe: { type: String, required: true },
  bucketAt: { type: Date, required: true },
  quote: { type: Schema.Types.Mixed, required: true },
  technical: { type: Schema.Types.Mixed, default: null },
  provider: { type: String, required: true },
  delaySeconds: { type: Number, default: null },
  stale: { type: Boolean, default: true },
  observedAt: { type: Date, required: true },
}, { timestamps: true });
GoldPriceHistorySchema.index({ instrument: 1, timeframe: 1, bucketAt: 1 }, { unique: true });
GoldPriceHistorySchema.index({ instrument: 1, timeframe: 1, bucketAt: -1 });
export const GoldPriceHistory = mongoose.models.GoldPriceHistory ?? mongoose.model('GoldPriceHistory', GoldPriceHistorySchema);

const GoldNewsSchema = new Schema({
  headline: { type: String, required: true }, publisher: { type: String, required: true },
  publishedAt: { type: String, default: null }, url: { type: String, required: true, unique: true },
  source: { type: String, required: true }, analysis: { type: Schema.Types.Mixed, default: null },
  analyzedAt: { type: Date, default: null },
}, { timestamps: true });
GoldNewsSchema.index({ publishedAt: -1 });
export const GoldNews = mongoose.models.GoldNews ?? mongoose.model('GoldNews', GoldNewsSchema);

const GoldSignalSchema = new Schema({
  instrument: { type: String, enum: GOLD_INSTRUMENTS, required: true }, direction: { type: String, enum: ['bullish','bearish','neutral'], required: true },
  setup: { type: String, required: true }, status: { type: String, required: true }, evidence: { type: [String], default: [] }, observedAt: { type: Date, required: true },
}, { timestamps: true });
GoldSignalSchema.index({ instrument: 1, observedAt: -1 });
export const GoldSignal = mongoose.models.GoldSignal ?? mongoose.model('GoldSignal', GoldSignalSchema);

const GoldAlertRuleSchema = new Schema({
  userId: { type: String, required: true, index: true },
  instrument: { type: String, enum: GOLD_INSTRUMENTS, required: true },
  type: { type: String, enum: ['price_above','price_below','change_pct_above','change_pct_below','technical_breakout','news_sentiment','high_volatility','sentiment_disagreement'], required: true },
  threshold: { type: Number, default: null }, direction: { type: String, enum: ['bullish','bearish','any'], default: 'any' },
  enabled: { type: Boolean, default: true }, cooldownMinutes: { type: Number, default: 60, min: 1, max: 1440 }, lastTriggeredAt: { type: Date, default: null },
}, { timestamps: true });
GoldAlertRuleSchema.index({ userId: 1, enabled: 1 });
export const GoldAlertRule = mongoose.models.GoldAlertRule ?? mongoose.model('GoldAlertRule', GoldAlertRuleSchema);

const GoldAlertEventSchema = new Schema({
  userId: { type: String, required: true, index: true }, ruleId: { type: Schema.Types.ObjectId, ref: 'GoldAlertRule', required: true },
  instrument: { type: String, enum: GOLD_INSTRUMENTS, required: true }, type: { type: String, required: true },
  title: { type: String, required: true }, message: { type: String, required: true }, value: { type: Schema.Types.Mixed },
  dedupeKey: { type: String, required: true, unique: true }, readAt: { type: Date, default: null },
}, { timestamps: true });
GoldAlertEventSchema.index({ userId: 1, createdAt: -1 });
export const GoldAlertEvent = mongoose.models.GoldAlertEvent ?? mongoose.model('GoldAlertEvent', GoldAlertEventSchema);

const GoldEconomicEventSchema = new Schema({
  providerEventId: { type: String, required: true, unique: true }, title: { type: String, required: true },
  country: { type: String, required: true }, importance: { type: String, enum: ['low','medium','high'], required: true },
  scheduledAt: { type: Date, required: true }, actual: { type: String, default: null }, forecast: { type: String, default: null }, previous: { type: String, default: null },
  source: { type: String, required: true }, sourceUrl: { type: String, required: true },
}, { timestamps: true });
GoldEconomicEventSchema.index({ scheduledAt: 1, importance: 1 });
export const GoldEconomicEvent = mongoose.models.GoldEconomicEvent ?? mongoose.model('GoldEconomicEvent', GoldEconomicEventSchema);
