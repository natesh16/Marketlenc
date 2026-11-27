import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const QuoteSnapshotSchema = new Schema(
  {
    symbol: { type: String, required: true, uppercase: true, trim: true, unique: true },
    price: { type: Number },
    changePct: { type: Number },
    marketState: { type: String },
    provider: { type: String },
    asOf: { type: String },
    delaySeconds: { type: Number },
    quote: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false },
);

export type QuoteSnapshotDocument = InferSchemaType<typeof QuoteSnapshotSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const QuoteSnapshot =
  mongoose.model('QuoteSnapshot', QuoteSnapshotSchema);
