import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const StrategyVersionSchema = new Schema(
  {
    strategyId: { type: Schema.Types.ObjectId, ref: 'AlgoStrategy', required: true, index: true },
    userId: { type: String, required: true, index: true },
    version: { type: Number, required: true, min: 1 },
    snapshot: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true },
);

StrategyVersionSchema.index({ strategyId: 1, version: -1 }, { unique: true });

export type StrategyVersionDocument = InferSchemaType<typeof StrategyVersionSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const StrategyVersion = mongoose.model('StrategyVersion', StrategyVersionSchema);
