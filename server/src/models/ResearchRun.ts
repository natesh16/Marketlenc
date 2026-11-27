import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const ProgressSchema = new Schema(
  {
    step: { type: String, required: true },
    status: { type: String, enum: ['pending', 'running', 'done', 'failed'], required: true },
    message: { type: String },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const ResearchRunSchema = new Schema(
  {
    symbol: { type: String, required: true, uppercase: true, trim: true, index: true },
    providerSymbol: { type: String },
    status: { type: String, enum: ['queued', 'running', 'completed', 'failed'], default: 'queued', index: true },
    requestedRefresh: { type: Boolean, default: false },
    attempts: { type: Number, default: 0 },
    progress: { type: [ProgressSchema], default: [] },
    evidenceFilings: [{ type: Schema.Types.ObjectId, ref: 'Filing' }],
    evidencePacket: { type: Schema.Types.Mixed },
    evidenceHash: { type: String, index: true },
    result: { type: Schema.Types.Mixed },
    error: { type: String, default: null },
    durationMs: { type: Number },
    startedAt: { type: Date },
    completedAt: { type: Date },
  },
  { timestamps: true, minimize: false },
);

ResearchRunSchema.index({ symbol: 1, createdAt: -1 });
ResearchRunSchema.index({ status: 1, createdAt: 1 });
ResearchRunSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 });

export type ResearchRunDocument = InferSchemaType<typeof ResearchRunSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const ResearchRun =
  mongoose.model('ResearchRun', ResearchRunSchema);
