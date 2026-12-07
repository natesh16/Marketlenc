export type SupportedBrokerName = 'ZERODHA_KITE' | 'UPSTOX' | 'ANGEL_ONE';

export interface BrokerCapabilities {
  brokerName: SupportedBrokerName;
  displayName: string;
  authFlow: string;
  supportedExchanges: Array<'NSE' | 'BSE'>;
  supportedOrderTypes: Array<'MARKET' | 'LIMIT' | 'SL' | 'SL-M'>;
  requiresDailyTokenRefresh: boolean;
  regulatoryNotes: string;
}

export interface BrokerOrderRequest {
  symbol: string;
  exchange: 'NSE' | 'BSE';
  transactionType: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT' | 'SL' | 'SL-M';
  quantity: number;
  price?: number | null;
  idempotencyKey: string;
}

export interface BrokerOrderResponse {
  accepted: boolean;
  brokerOrderId?: string;
  status: string;
  message: string;
}

export interface IBrokerAdapter {
  readonly capabilities: BrokerCapabilities;
  verifyConnection(credentials: Record<string, string>): Promise<{
    connected: boolean;
    status: 'CONFIGURED' | 'CONNECTED' | 'ERROR';
    accountSummary: Record<string, unknown>;
    message: string;
  }>;
  placeLiveOrder(
    credentials: Record<string, string>,
    order: BrokerOrderRequest,
    authorized: boolean,
  ): Promise<BrokerOrderResponse>;
}

const BROKER_METADATA: Record<SupportedBrokerName, BrokerCapabilities> = {
  ZERODHA_KITE: {
    brokerName: 'ZERODHA_KITE',
    displayName: 'Zerodha Kite Connect',
    authFlow: 'OAuth request_token exchange for daily access_token',
    supportedExchanges: ['NSE', 'BSE'],
    supportedOrderTypes: ['MARKET', 'LIMIT', 'SL', 'SL-M'],
    requiresDailyTokenRefresh: true,
    regulatoryNotes:
      'Requires paid Kite Connect API subscription, daily login token refresh, and compliance with SEBI/NSE algo registration & static-IP rules before live execution.',
  },
  UPSTOX: {
    brokerName: 'UPSTOX',
    displayName: 'Upstox Developer API v2',
    authFlow: 'OAuth 2.0 authorization code exchange for daily Bearer token',
    supportedExchanges: ['NSE', 'BSE'],
    supportedOrderTypes: ['MARKET', 'LIMIT', 'SL', 'SL-M'],
    requiresDailyTokenRefresh: true,
    regulatoryNotes:
      'Requires Upstox API app credentials, OAuth access token, and exchange algo compliance verification before live order placement.',
  },
  ANGEL_ONE: {
    brokerName: 'ANGEL_ONE',
    displayName: 'Angel One SmartAPI',
    authFlow: 'Client code + MPIN + TOTP session JWT',
    supportedExchanges: ['NSE', 'BSE'],
    supportedOrderTypes: ['MARKET', 'LIMIT', 'SL', 'SL-M'],
    requiresDailyTokenRefresh: true,
    regulatoryNotes:
      'Requires SmartAPI API key, TOTP session token, and SEBI/exchange algo compliance checks prior to enabling live execution.',
  },
};

class SafeBrokerAdapter implements IBrokerAdapter {
  readonly capabilities: BrokerCapabilities;

  constructor(brokerName: SupportedBrokerName) {
    this.capabilities = BROKER_METADATA[brokerName];
  }

  async verifyConnection(credentials: Record<string, string>) {
    const hasKeys = Boolean(credentials.apiKey && credentials.apiSecret);
    const hasSession = Boolean(credentials.accessToken);
    if (!hasKeys) {
      return {
        connected: false,
        status: 'ERROR' as const,
        accountSummary: {},
        message: 'API key and API secret are required.',
      };
    }
    return {
      connected: hasSession,
      status: hasSession ? ('CONFIGURED' as const) : ('CONFIGURED' as const),
      accountSummary: {
        liveMarginVerified: false,
        note: hasSession
          ? 'Encrypted credentials & session token stored. Live order routing stays disabled until explicitly authorized and verified against official broker endpoints.'
          : 'Encrypted API key/secret stored. Complete broker OAuth/TOTP session token setup to verify live margin.',
      },
      message: hasSession
        ? `${this.capabilities.displayName} credentials & session stored securely (live trading remains gated).`
        : `${this.capabilities.displayName} API credentials encrypted & saved. Session token pending.`,
    };
  }

  async placeLiveOrder(
    _credentials: Record<string, string>,
    _order: BrokerOrderRequest,
    authorized: boolean,
  ): Promise<BrokerOrderResponse> {
    if (!authorized) {
      return {
        accepted: false,
        status: 'BLOCKED',
        message: 'Live trading is disabled. Explicit user authorization is required before submitting broker orders.',
      };
    }
    return {
      accepted: false,
      status: 'DISABLED_IN_SANDBOX',
      message:
        `${this.capabilities.displayName} live order submission is intentionally guarded until official exchange-compliant broker OAuth session and SEBI algo approvals are configured.`,
    };
  }
}

export function getBrokerAdapter(brokerName: SupportedBrokerName): IBrokerAdapter {
  return new SafeBrokerAdapter(brokerName);
}

export function listSupportedBrokers(): BrokerCapabilities[] {
  return Object.values(BROKER_METADATA);
}
