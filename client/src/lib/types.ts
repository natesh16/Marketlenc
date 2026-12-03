export type MarketState = 'OPEN' | 'PRE_OPEN' | 'CLOSED' | 'HOLIDAY';

export interface Quote {
  symbol: string;
  price?: number | null;
  previous_close?: number | null;
  change?: number | null;
  change_pct?: number | null;
  day_open?: number | null;
  day_high?: number | null;
  day_low?: number | null;
  year_high?: number | null;
  year_low?: number | null;
  volume?: number | null;
  avg_volume_20d?: number | null;
  currency?: string;
  rsi14?: number | null;
  ma20?: number | null;
  ma50?: number | null;
  ma200?: number | null;
  market_state?: MarketState;
  provider?: string;
  delay_seconds?: number;
  as_of?: string;
  is_stale?: boolean;
  stale_reason?: string | null;
  error?: string;
  cache?: string;
  captured_at?: string;
}

export interface MarketStatus {
  state: MarketState;
  is_open: boolean;
  is_trading_day: boolean;
  now_ist: string;
  time_label?: string;
  source?: string;
  market_data?: { provider?: string; delay_seconds?: number; mode?: string };
  local?: { timeLabel: string; isoDate: string };
}

export interface StockSearchResult {
  symbol: string;
  name: string;
  exchange?: string;
  sector?: string;
}

export interface IndiaOverviewItem {
  symbol: string;
  ticker: string;
  exchange: string;
  kind: 'index' | 'stock';
  price?: number | null;
  previous_close?: number | null;
  change?: number | null;
  change_pct?: number | null;
  day_high?: number | null;
  day_low?: number | null;
  as_of?: string;
  is_stale?: boolean;
  error?: string;
}

export interface IndiaOverviewResponse {
  market_state: MarketState;
  provider: string;
  delay_seconds?: number;
  fetched_at: string;
  indices: IndiaOverviewItem[];
  stocks: IndiaOverviewItem[];
  cache?: string;
}

export type NewsSentimentLabel = 'positive' | 'negative' | 'neutral';

export interface NewsSentiment {
  label: NewsSentimentLabel;
  tag: string;
  score: number;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}

export interface NewsSentimentSummary {
  positive: number;
  negative: number;
  neutral: number;
  total: number;
  overall_label: NewsSentimentLabel;
  overall_tag: string;
}

export interface IndiaNewsItem {
  title: string;
  url: string;
  publisher?: string;
  published_at?: string;
  source?: string;
  section?: string;
  sentiment?: NewsSentiment;
}

export interface IndiaNewsSection {
  id: string;
  title: string;
  description: string;
  count: number;
  status: string;
  sentiment_summary?: NewsSentimentSummary;
  items: IndiaNewsItem[];
}

export interface IndiaNewsResponse {
  region: string;
  source: string;
  fetched_at: string;
  cache?: string;
  market_sentiment?: NewsSentimentSummary;
  sections: IndiaNewsSection[];
}

export interface WatchlistItem {
  _id: string;
  symbol: string;
  displayName?: string | null;
  alertsEnabled: boolean;
  newsAlertsEnabled?: boolean;
  notes?: string | null;
  createdAt: string;
}

export interface AlertRule {
  _id: string;
  symbol: string;
  type: string;
  params: Record<string, unknown>;
  enabled: boolean;
  cooldownMinutes: number;
  notifyEmail: boolean;
  lastTriggeredAt?: string | null;
  createdAt: string;
}

export interface AlertEvent {
  _id: string;
  symbol: string;
  type: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  value?: Record<string, unknown>;
  delivered?: boolean;
  deliveryNote?: string | null;
  readAt?: string | null;
  createdAt: string;
}

export interface RunProgress {
  step: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  message?: string;
  at: string;
}

export interface ResearchRun {
  _id: string;
  symbol: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  attempts?: number;
  progress?: RunProgress[];
  result?: ResearchResult | null;
  error?: string | null;
  durationMs?: number;
  createdAt: string;
  completedAt?: string | null;
}

export interface ResearchResult {
  symbol: string;
  company?: { name?: string; sector?: string; industry?: string; market_cap?: number; stock_type?: string };
  market?: Record<string, any>;
  fundamentals?: Record<string, any>;
  technicals?: Record<string, any>;
  shareholding?: Record<string, any>;
  agents?: Record<string, any>;
  deterministic_research?: { risk_flags?: Array<Record<string, any>>; fundamentals?: any; technicals?: any };
  agent_health?: { successful_agents: number; total_agents: number; complete: boolean; failed_agents: string[] };
  uploaded_filings?: Array<Record<string, any>>;
  official_financial_filings?: Array<Record<string, any>>;
  source_registry?: Array<Record<string, any>>;
  source_links?: Array<Record<string, any>>;
  news?: Array<Record<string, any>>;
  data_quality?: { primary_market_source?: string; known_gaps?: string[]; [key: string]: any };
  market_clock?: Record<string, any>;
  pipeline?: Record<string, any>;
  generated_at_utc?: string;
  disclaimer?: string;
}

export type StockInPlayStatus = 'HIGH_CONVICTION' | 'WATCHLIST' | 'IGNORE';
export type CatalystType = 'EARNINGS' | 'ORDER_WIN' | 'REGULATORY' | 'MACRO' | 'BLOCK_DEAL' | 'NONE';
export type DirectionalBias = 'BULLISH' | 'BEARISH' | 'VOLATILE_TWO_WAY' | 'NEUTRAL';

export interface StockInPlayVerdict {
  ticker: string;
  in_play_status: StockInPlayStatus;
  catalyst_type: CatalystType;
  directional_bias: DirectionalBias;
  catalyst_summary: string;
  key_risk_or_trap: string;
  intraday_execution_note: string;
}

export interface StockInPlayMetrics {
  price?: number | null;
  previous_close?: number | null;
  day_open?: number | null;
  day_high?: number | null;
  day_low?: number | null;
  change?: number | null;
  change_pct?: number | null;
  gap_pct?: number | null;
  day_range_pct?: number | null;
  volume?: number | null;
  avg_volume_20d?: number | null;
  rvol?: number | null;
  rvol_abnormal?: boolean;
  rsi14?: number | null;
  ma20?: number | null;
  vwap?: number | null;
  opening_range_high?: number | null;
  opening_range_low?: number | null;
  year_high?: number | null;
  year_low?: number | null;
  as_of?: string;
  market_state?: MarketState;
  provider?: string;
  delay_seconds?: number;
}

export interface StockInPlayResponse {
  verdict: StockInPlayVerdict;
  sector: string;
  company_name?: string | null;
  metrics: StockInPlayMetrics;
  headlines: Array<{
    title?: string;
    publisher?: string;
    published_at?: string;
    url?: string;
    sentiment?: NewsSentimentLabel;
  }>;
  news_status?: string;
  macro_snapshot?: {
    indices?: Array<{ symbol?: string; price?: number | null; change_pct?: number | null }>;
    headlines?: Array<{ section?: string; title?: string; publisher?: string; published_at?: string }>;
  };
  meta?: {
    provider?: string | null;
    model?: string | null;
    latency_ms?: number | null;
    fallback?: boolean;
    generated_at_utc?: string;
  };
  api_cache?: string;
}

export interface WatchlistInPlayScanResponse {
  results: StockInPlayResponse[];
  errors?: Array<{ symbol: string; error: string }>;
  scanned_at_utc: string;
}
