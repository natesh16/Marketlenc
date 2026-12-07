import { AppError } from '../../middleware/errors.js';
import { getBrokerAdapter, listSupportedBrokers, type SupportedBrokerName } from '../adapters/BrokerAdapter.js';
import { AlgoStrategy } from '../models/AlgoStrategy.js';
import { BrokerConnection } from '../models/BrokerConnection.js';
import { decryptBrokerCredentials, encryptBrokerCredentials } from '../utils/crypto.js';
import { recordTradingAudit } from './TradingAuditService.js';

export async function listBrokerStatus(userId: string) {
  const docs = await BrokerConnection.find({ userId }).lean();
  const byName = new Map(docs.map((d) => [d.brokerName, d]));

  return listSupportedBrokers().map((cap) => {
    const saved = byName.get(cap.brokerName);
    return {
      ...cap,
      connectionStatus: saved?.connectionStatus ?? 'DISCONNECTED',
      hasCredentials: Boolean(saved?.encryptedCredentials),
      liveTradingAuthorized: Boolean(saved?.liveTradingAuthorized),
      liveAuthorizedAt: saved?.liveAuthorizedAt ?? null,
      accountSummary: saved?.accountSummary ?? {},
      lastCheckedAt: saved?.lastCheckedAt ?? null,
      lastError: saved?.lastError ?? null,
    };
  });
}

export async function saveBrokerConnection(
  userId: string,
  input: {
    brokerName: SupportedBrokerName;
    apiKey: string;
    apiSecret: string;
    accessToken?: string;
    clientId?: string;
  },
) {
  const encrypted = encryptBrokerCredentials({
    apiKey: input.apiKey,
    apiSecret: input.apiSecret,
    accessToken: input.accessToken ?? '',
    clientId: input.clientId ?? '',
  });
  const adapter = getBrokerAdapter(input.brokerName);
  const check = await adapter.verifyConnection({
    apiKey: input.apiKey,
    apiSecret: input.apiSecret,
    accessToken: input.accessToken ?? '',
  });

  const saved = await BrokerConnection.findOneAndUpdate(
    { userId, brokerName: input.brokerName },
    {
      $set: {
        ...encrypted,
        connectionStatus: check.status,
        accountSummary: check.accountSummary,
        lastCheckedAt: new Date(),
        lastError: check.status === 'ERROR' ? check.message : null,
        // Never enable liveTradingAuthorized merely by saving credentials.
        liveTradingAuthorized: false,
        liveAuthorizedAt: null,
      },
    },
    { upsert: true, new: true },
  ).lean();

  await recordTradingAudit({
    userId,
    category: 'BROKER',
    action: 'BROKER_CREDENTIALS_STORED',
    message: `Encrypted credentials saved for ${adapter.capabilities.displayName} (live trading remains disabled)`,
    details: { brokerName: input.brokerName, status: check.status },
  });

  return {
    brokerName: input.brokerName,
    connectionStatus: saved?.connectionStatus ?? check.status,
    liveTradingAuthorized: false,
    message: check.message,
  };
}

export async function disconnectBroker(userId: string, brokerName: SupportedBrokerName) {
  await BrokerConnection.findOneAndUpdate(
    { userId, brokerName },
    {
      $set: {
        encryptedCredentials: '',
        iv: '',
        authTag: '',
        connectionStatus: 'DISCONNECTED',
        liveTradingAuthorized: false,
        liveAuthorizedAt: null,
        accountSummary: {},
        lastCheckedAt: new Date(),
      },
    },
  );
  // Also revoke live authorization on user strategies for safety.
  await AlgoStrategy.updateMany(
    { userId, executionMode: 'LIVE' },
    { $set: { status: 'PAUSED', liveAuthorized: false, liveAuthorizedAt: null } },
  );

  await recordTradingAudit({
    userId,
    category: 'BROKER',
    action: 'BROKER_DISCONNECTED',
    severity: 'warning',
    message: `Disconnected ${brokerName} and paused live strategies`,
    details: { brokerName },
    sseEvent: 'broker_disconnected',
  });
  return { disconnected: true, brokerName };
}

export async function authorizeLiveTrading(
  userId: string,
  input: { brokerName: SupportedBrokerName; authorize: boolean; confirmationPhrase: string },
) {
  const conn = await BrokerConnection.findOne({ userId, brokerName: input.brokerName });
  if (!conn || !conn.encryptedCredentials) {
    throw new AppError(400, 'broker_not_configured', 'Configure and encrypt broker API credentials first.');
  }

  if (input.authorize) {
    if (input.confirmationPhrase.toUpperCase() !== 'ENABLE LIVE TRADING') {
      throw new AppError(400, 'invalid_confirmation', 'Type "ENABLE LIVE TRADING" exactly to authorize live mode.');
    }
    const creds = decryptBrokerCredentials({
      encryptedCredentials: conn.encryptedCredentials,
      iv: conn.iv,
      authTag: conn.authTag,
    });
    if (!creds.apiKey || !creds.apiSecret) {
      throw new AppError(400, 'incomplete_credentials', 'Stored broker credentials are incomplete.');
    }
    conn.liveTradingAuthorized = true;
    conn.liveAuthorizedAt = new Date();
  } else {
    conn.liveTradingAuthorized = false;
    conn.liveAuthorizedAt = null;
    await AlgoStrategy.updateMany(
      { userId, executionMode: 'LIVE' },
      { $set: { status: 'PAUSED', liveAuthorized: false, liveAuthorizedAt: null } },
    );
  }
  await conn.save();

  await recordTradingAudit({
    userId,
    category: 'BROKER',
    action: input.authorize ? 'LIVE_TRADING_AUTHORIZED' : 'LIVE_TRADING_REVOKED',
    severity: input.authorize ? 'critical' : 'info',
    message: input.authorize
      ? `Explicit live authorization recorded for ${input.brokerName}`
      : `Live trading authorization revoked for ${input.brokerName}`,
    details: { brokerName: input.brokerName, liveTradingAuthorized: conn.liveTradingAuthorized },
  });

  return {
    brokerName: input.brokerName,
    liveTradingAuthorized: conn.liveTradingAuthorized,
    liveAuthorizedAt: conn.liveAuthorizedAt,
  };
}
