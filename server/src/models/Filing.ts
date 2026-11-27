import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const FilingSchema = new Schema(
  {
    symbol: { type: String, required: true, uppercase: true, trim: true, index: true },
    filingType: { type: String, enum: ['shareholding', 'financial-xbrl'], required: true, index: true },
    originalName: { type: String, required: true },
    mimeType: { type: String },
    sizeBytes: { type: Number, required: true },
    sha256: { type: String, required: true, index: true },
    storagePath: { type: String, required: true },
    status: { type: String, enum: ['parsed', 'failed'], default: 'parsed', index: true },
    parserVersion: { type: String },
    basis: { type: String, enum: ['unspecified', 'standalone', 'consolidated'] },
    reportingPeriod: { type: String, default: null },
    extracted: { type: Schema.Types.Mixed },
    extractedSummary: { type: Schema.Types.Mixed },
    parseResultPath: { type: String, default: null },
    parseMs: { type: Number },
    warnings: { type: [String], default: [] },
  },
  { timestamps: true, minimize: false },
);

FilingSchema.index({ symbol: 1, filingType: 1, sha256: 1 }, { unique: true });
FilingSchema.index({ symbol: 1, createdAt: -1 });

export type FilingDocument = InferSchemaType<typeof FilingSchema> & { _id: mongoose.Types.ObjectId };
export const Filing = mongoose.model('Filing', FilingSchema);
