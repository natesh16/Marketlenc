import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const BrokerConnectionSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    brokerName: { type: String, enum: ['ZERODHA_KITE', 'UPSTOX', 'ANGEL_ONE'], required: true },
    encryptedCredentials: { type: String, default: '' },
    iv: { type: String, default: '' },
    authTag: { type: String, default: '' },
    connectionStatus: {
      type: String,
      enum: ['DISCONNECTED', 'CONFIGURED', 'CONNECTED', 'ERROR'],
      default: 'DISCONNECTED',
    },
    accountSummary: { type: Schema.Types.Mixed, default: {} },
    tokenExpiry: { type: Date, default: null },
    liveTradingAuthorized: { type: Boolean, default: false },
    liveAuthorizedAt: { type: Date, default: null },
    lastCheckedAt: { type: Date, default: null },
    lastError: { type: String, default: null },
  },
  { timestamps: true },
);

BrokerConnectionSchema.index({ userId: 1, brokerName: 1 }, { unique: true });

export type BrokerConnectionDocument = InferSchemaType<typeof BrokerConnectionSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const BrokerConnection = mongoose.model('BrokerConnection', BrokerConnectionSchema);
