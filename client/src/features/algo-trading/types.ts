export type AlgoExchange = 'NSE' | 'BSE';
export type AlgoTimeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '1d';
export type AlgoDirection = 'LONG' | 'SHORT' | 'BOTH';
export type AlgoExecutionMode = 'BACKTEST' | 'PAPER' | 'LIVE';
export type AlgoStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'STOPPED';

export interface ConditionOperand {
  kind: 'indicator' | 'number';
  indicator?: string;
  value?: number;
  multiplier?: number;
}

export interface ConditionRule {
  left: ConditionOperand;
  operator: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'crosses_above' | 'crosses_below';
  right: ConditionOperand;
}

export interface ConditionGroup {
  logic: 'AND' | 'OR';
  conditions: ConditionRule[];
}

export interface StrategyRiskConfig {
  stopLossPct: number;
  targetPct: number;
  trailingStopPct: number | null;
  capitalAllocationPct: number;
  riskPerTradePct: number;
  positionSizing: 'fixed_capital_pct' | 'risk_per_trade' | 'fixed_qty';
  fixedQty: number;
  maxOpenPositions: number;
}

export interface AlgoStrategy {
  _id: string;
  strategyName: string;
  description: string;
  exchange: AlgoExchange;
  segment: 'EQUITY' | 'FO';
  symbols: string[];
  timeframe: AlgoTimeframe;
  direction: AlgoDirection;
  entryConditions: ConditionGroup;
  exitConditions: ConditionGroup;
  riskConfiguration: StrategyRiskConfig;
  executionMode: AlgoExecutionMode;
  status: AlgoStatus;
  isTemplate?: boolean;
  templateDisclaimer?: string | null;
  liveAuthorized?: boolean;
  lastEvaluatedAt?: string | null;
  lastSignal?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StrategyTemplate extends Omit<AlgoStrategy, '_id' | 'status'> {
  key: string;
}

export interface TradingRiskConfig {
  maximumCapital: number;
  maximumPositionSize: number;
  maximumDailyLoss: number;
  maximumOpenPositions: number;
  maximumTradesPerDay: number;
  maximumStrategyAllocation: number;
  riskPerTradePct: number;
  consecutiveLossLimit: number;
  tradingSessionOnly: boolean;
  killSwitchEnabled: boolean;
  killSwitchReason?: string | null;
  killSwitchActivatedAt?: string | null;
}

export interface TradingPosition {
  _id: string;
  strategyId?: string | null;
  strategyName?: string;
  symbol: string;
  exchange: AlgoExchange;
  side: 'LONG' | 'SHORT';
  quantity: number;
  averageEntryPrice: number;
  currentPrice: number;
  stopLoss?: number | null;
  target?: number | null;
  realizedPnL: number;
  unrealizedPnL: number;
  executionMode: 'PAPER' | 'LIVE';
  positionStatus: 'OPEN' | 'CLOSED';
  exitReason?: string | null;
  openedAt?: string;
  closedAt?: string | null;
}

export interface TradingOrder {
  _id: string;
  strategyName?: string;
  symbol: string;
  exchange: AlgoExchange;
  orderType: 'MARKET' | 'LIMIT' | 'SL' | 'SL-M';
  transactionType: 'BUY' | 'SELL';
  quantity: number;
  orderPrice?: number | null;
  executionPrice?: number | null;
  charges: number;
  orderStatus: 'PENDING' | 'EXECUTED' | 'REJECTED' | 'CANCELLED';
  rejectionReason?: string | null;
  executionMode: 'PAPER' | 'LIVE';
  marketDataReference?: {
    provider?: string;
    delay_seconds?: number | null;
    market_state?: string | null;
    as_of?: string | null;
    is_stale?: boolean;
  } | null;
  createdAt: string;
}

export interface StrategyExecutionLog {
  _id: string;
  strategyName?: string;
  symbol: string;
  exchange: AlgoExchange;
  candleTimestamp: string;
  signal: 'ENTER_LONG' | 'ENTER_SHORT' | 'EXIT' | 'HOLD';
  executionResult: string;
  errorDetails?: string | null;
  marketDataReference?: {
    provider?: string;
    delay_seconds?: number | null;
    market_state?: string | null;
    is_stale?: boolean;
  };
  createdAt: string;
}

export interface AlgoOverview {
  metrics: {
    totalStrategies: number;
    activeStrategies: number;
    pausedStrategies: number;
    paperStrategies: number;
    todayPnL: number;
    totalRealizedPnL: number;
    unrealizedPnL: number;
    winRate: number;
    totalTrades: number;
    avgRiskReward: number | null;
    maxDrawdown: number;
    initialVirtualCapital: number;
    availableVirtualCapital: number;
    usedCapital: number;
  };
  riskConfig: TradingRiskConfig;
  openPositions: TradingPosition[];
  closedPositions: TradingPosition[];
  pendingOrders: TradingOrder[];
  recentOrders: TradingOrder[];
  executions: StrategyExecutionLog[];
  strategyBreakdown: Array<{
    strategyId: string;
    strategyName: string;
    status: AlgoStatus;
    executionMode: AlgoExecutionMode;
    trades: number;
    openPositions: number;
    winRate: number;
    realizedPnL: number;
    unrealizedPnL: number;
  }>;
}

export interface BacktestMetrics {
  total_trades: number;
  winning_trades: number;
  losing_trades: number;
  win_rate: number;
  net_profit: number;
  net_return_pct: number;
  gross_profit: number;
  gross_loss: number;
  profit_factor: number;
  avg_profit_per_trade: number;
  avg_loss_per_trade: number;
  max_drawdown: number;
  max_drawdown_pct: number;
  sharpe_ratio: number | null;
  avg_holding_bars: number;
  avg_rr_ratio: number | null;
  final_equity: number;
}

export interface BacktestTrade {
  side: 'LONG' | 'SHORT';
  qty: number;
  entry_time: string;
  entry_price: number;
  exit_time: string;
  exit_price: number;
  gross_pnl: number;
  charges: number;
  net_pnl: number;
  return_pct: number;
  exit_reason: string;
  holding_bars: number;
}

export interface BacktestRunRecord {
  _id: string;
  strategyName: string;
  symbol: string;
  exchange: AlgoExchange;
  timeframe: string;
  initialCapital: number;
  performanceMetrics: BacktestMetrics;
  tradeResults: BacktestTrade[];
  equityCurve: Array<{ t: string; equity: number }>;
  drawdownCurve: Array<{ t: string; drawdown: number; drawdown_pct: number }>;
  monthlyReturns: Array<{ month: string; net_pnl: number; trades: number; wins: number }>;
  markers: Array<{
    time: string;
    position: 'aboveBar' | 'belowBar';
    color: string;
    shape: 'arrowUp' | 'arrowDown';
    text: string;
  }>;
  candles: Array<{ t: string; o: number; h: number; l: number; c: number; v?: number }>;
  dataQuality?: {
    candle_count?: number;
    provider?: string;
    delay_seconds?: number;
    warnings?: string[];
  };
  disclaimer?: string;
  executionStatus: string;
  createdAt: string;
}

export interface BrokerStatusItem {
  brokerName: 'ZERODHA_KITE' | 'UPSTOX' | 'ANGEL_ONE';
  displayName: string;
  authFlow: string;
  supportedExchanges: Array<'NSE' | 'BSE'>;
  supportedOrderTypes: Array<'MARKET' | 'LIMIT' | 'SL' | 'SL-M'>;
  requiresDailyTokenRefresh: boolean;
  regulatoryNotes: string;
  connectionStatus: 'DISCONNECTED' | 'CONFIGURED' | 'CONNECTED' | 'ERROR';
  hasCredentials: boolean;
  liveTradingAuthorized: boolean;
  liveAuthorizedAt?: string | null;
  accountSummary?: Record<string, unknown>;
}

export interface TradingAuditItem {
  _id: string;
  category: string;
  action: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  createdAt: string;
}

export const INDICATOR_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'close', label: 'Close Price' },
  { value: 'open', label: 'Open Price' },
  { value: 'high', label: 'High Price' },
  { value: 'low', label: 'Low Price' },
  { value: 'vwap', label: 'VWAP' },
  { value: 'ema_9', label: 'EMA 9' },
  { value: 'ema_20', label: 'EMA 20' },
  { value: 'ema_50', label: 'EMA 50' },
  { value: 'ema_200', label: 'EMA 200' },
  { value: 'sma_20', label: 'SMA 20' },
  { value: 'sma_50', label: 'SMA 50' },
  { value: 'rsi_14', label: 'RSI (14)' },
  { value: 'macd', label: 'MACD (12,26,9)' },
  { value: 'macd_signal', label: 'MACD Signal' },
  { value: 'macd_hist', label: 'MACD Histogram' },
  { value: 'bb_upper', label: 'Bollinger Upper' },
  { value: 'bb_basis', label: 'Bollinger Basis (SMA 20)' },
  { value: 'bb_lower', label: 'Bollinger Lower' },
  { value: 'atr_14', label: 'ATR (14)' },
  { value: 'supertrend', label: 'Supertrend' },
  { value: 'supertrend_dir', label: 'Supertrend Dir (+1/-1)' },
  { value: 'adx_14', label: 'ADX (14)' },
  { value: 'volume', label: 'Volume' },
  { value: 'volume_sma_20', label: 'Volume SMA (20)' },
  { value: 'orb_high', label: 'ORB High (15m)' },
  { value: 'orb_low', label: 'ORB Low (15m)' },
  { value: 'prev_close', label: 'Previous Close' },
];
