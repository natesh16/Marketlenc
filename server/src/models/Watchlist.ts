import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const WatchlistSchema = new Schema(
  {
    symbol: { type: String, required: true, uppercase: true, trim: true, unique: true },
    displayName: { type: String, default: null },
    alertsEnabled: { type: Boolean, default: true },
    newsAlertsEnabled: { type: Boolean, default: true },
    notes: { type: String, default: null },
  },
  { timestamps: true },
);

export type WatchlistDocument = InferSchemaType<typeof WatchlistSchema> & { _id: mongoose.Types.ObjectId };
export const Watchlist = mongoose.model('Watchlist', WatchlistSchema);
