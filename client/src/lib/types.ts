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

export interface WatchlistItem {
  _id: string;
  symbol: string;
  displayName?: string | null;
  alertsEnabled: boolean;
  notes?: string | null;
  createdAt: string;
}

export interface FilingSummary {
  _id: string;
  symbol: string;
  filingType: 'shareholding' | 'financial-xbrl';
  originalName: string;
  sizeBytes: number;
  sha256: string;
  parserVersion?: string;
  basis?: string;
  reportingPeriod?: string | null;
  status: string;
  warnings?: string[];
  parseMs?: number;
  createdAt: string;
  extractedSummary?: Record<string, unknown> | null;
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
