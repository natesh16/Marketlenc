import { env } from '../config/env.js';
import { AppError } from '../middleware/errors.js';
import { logger } from '../utils/logger.js';

type Json = Record<string, unknown>;

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = env.PYTHON_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetch(`${env.pythonBase}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'X-Service-Token': env.PYTHON_SERVICE_TOKEN,
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    const text = await response.text();
    let payload: Json | null = null;
    try {
      payload = text ? (JSON.parse(text) as Json) : null;
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const detail = String(payload?.detail ?? payload?.error ?? text.slice(0, 200) ?? '').trim();
      throw new AppError(
        response.status === 401 ? 502 : response.status,
        'python_service_error',
        detail || `Processing service returned HTTP ${response.status}`,
      );
    }
    logger.debug('python_call', { path, durationMs: Date.now() - started });
    return (payload ?? {}) as T;
  } catch (error) {
    if (error instanceof AppError) throw error;
    const aborted = error instanceof Error && error.name === 'AbortError';
    throw new AppError(
      502,
      aborted ? 'python_timeout' : 'python_unavailable',
      aborted ? 'Processing service timed out' : 'Processing service is unavailable',
      { path },
    );
  } finally {
    clearTimeout(timeout);
  }
}

export interface PythonQuote {
  symbol: string;
  price?: number | null;
  change_pct?: number | null;
  [key: string]: unknown;
}

export async function pythonHealth(timeoutMs = 2500) {
  return request<Json>('/internal/health', {}, timeoutMs);
}

export async function fetchQuotes(
  symbols: string[],
  options: { technicals?: boolean; maxAgeSeconds?: number } = {},
) {
  const params = new URLSearchParams({ symbols: symbols.join(',') });
  if (options.technicals === false) params.set('technicals', 'false');
  if (options.maxAgeSeconds != null) params.set('max_age', String(Math.max(0, Math.floor(options.maxAgeSeconds))));
  return request<{ quotes: PythonQuote[]; market_state: string }>(
    `/internal/quotes?${params.toString()}`,
    {},
    25_000,
  );
}

export async function fetchCandles(
  symbol: string,
  interval: string,
  range: string,
  options: { force?: boolean } = {},
) {
  const params = new URLSearchParams({ interval, range });
  if (options.force) params.set('force', 'true');
  return request<{ candles: Array<{ t: string; o: number; h: number; l: number; c: number; v: number | null }> }>(
    `/internal/quotes/${encodeURIComponent(symbol)}/candles?${params.toString()}`,
    {},
    25_000,
  );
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

export interface IndiaOverviewPayload {
  market_state: string;
  provider: string;
  delay_seconds?: number;
  fetched_at: string;
  indices: IndiaOverviewItem[];
  stocks: IndiaOverviewItem[];
  cache?: string;
}

export async function fetchMarketStatus() {
  return request<Json>('/internal/market/status', {}, 8_000);
}

export async function fetchIndiaOverview(refresh = false) {
  const qs = refresh ? '?refresh=true' : '';
  return request<IndiaOverviewPayload>(`/internal/market/india-overview${qs}`, {}, 20_000);
}

export async function fetchNseIntelligence(refresh = false) {
  const qs = refresh ? '?refresh=true' : '';
  return request<Record<string, unknown>>(`/internal/market/nse-intelligence${qs}`, {}, 25_000);
}

export async function fetchNseStockAnalytics(symbol: string) {
  return request<Record<string, unknown>>(`/internal/market/nse-stock/${encodeURIComponent(symbol)}`, {}, 20_000);
}

export async function runPythonAlgoBacktest(payload: Record<string, unknown>) {
  return request<Record<string, unknown>>(
    '/internal/algo/backtest',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    45_000,
  );
}

export async function runPythonAlgoOptimize(payload: Record<string, unknown>) {
  return request<Record<string, unknown>>(
    '/internal/algo/optimize',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    60_000,
  );
}

export async function evaluatePythonAlgoStrategy(payload: Record<string, unknown>) {
  return request<Record<string, unknown>>(
    '/internal/algo/evaluate',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    25_000,
  );
}

export async function visualizePythonAlgoStrategy(payload: Record<string, unknown>) {
  return request<Record<string, unknown>>(
    '/internal/algo/visualize',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    45_000,
  );
}

export async function runPythonSmaScanner(payload: {
  shortSma: number;
  longSma: number;
  lookbackDays: number;
  maxStocks: number;
}) {
  return request<Record<string, unknown>>(
    '/internal/algo/sma-scanner',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    60_000,
  );
}

export async function fetchPythonGoldOverview(timeframe = '5m', refresh = false) {
  const params = new URLSearchParams({ timeframe, refresh: String(refresh) });
  return request<Record<string, any>>(`/internal/gold/overview?${params}`, {}, 60_000);
}

export async function fetchPythonGoldSummary(refresh = false) {
  const params = new URLSearchParams({ refresh: String(refresh) });
  return request<Record<string, any>>(`/internal/gold/summary?${params}`, {}, 25_000);
}

export async function fetchPythonGoldNews(refresh = false, limit = 20) {
  const params = new URLSearchParams({ refresh: String(refresh), limit: String(limit) });
  return request<Record<string, any>>(`/internal/gold/news?${params}`, {}, 35_000);
}

import type { NewsSentiment, SentimentSummary } from './market/newsSentiment.js';

export interface PythonNewsItem {
  title: string;
  url: string;
  published_at?: string;
  publisher?: string;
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
  sentiment_summary?: SentimentSummary;
  items: PythonNewsItem[];
}

export interface IndiaNewsPayload {
  region: string;
  source: string;
  fetched_at: string;
  cache: string;
  market_sentiment?: SentimentSummary;
  sections: IndiaNewsSection[];
}

export interface StockSearchResult {
  symbol: string;
  name: string;
  exchange?: string;
  sector?: string;
}

export async function searchStocks(query: string) {
  return request<{ results: StockSearchResult[] }>(
    `/internal/search?q=${encodeURIComponent(query)}`,
    {},
    8_000,
  );
}

export async function fetchNews(symbol: string, companyName?: string) {
  const query = companyName ? `?company_name=${encodeURIComponent(companyName)}` : '';
  return request<{ symbol: string; news: PythonNewsItem[]; status: string }>(
    `/internal/news/${encodeURIComponent(symbol)}${query}`,
    {},
    20_000,
  );
}

export async function fetchIndiaNewsSections(options: { section?: string; limit?: number; refresh?: boolean } = {}) {
  const params = new URLSearchParams();
  if (options.section) params.set('section', options.section);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.refresh) params.set('refresh', 'true');
  const qs = params.toString();
  return request<IndiaNewsPayload>(`/internal/news/india/sections${qs ? `?${qs}` : ''}`, {}, 25_000);
}

export interface TranslateNewsPayload {
  source: string;
  target: string;
  translations: Record<string, string>;
  provider: string;
}

export async function translateNewsTexts(body: { texts: string[]; source?: string; target?: string }) {
  return request<TranslateNewsPayload>(
    '/internal/news/translate',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    25_000,
  );
}

export async function fetchFundamentalAnalysis(symbol: string, refresh = false) {
  const query = refresh ? '?refresh=true' : '';
  return request<Record<string, any>>(
    `/internal/fundamental/${encodeURIComponent(symbol)}${query}`,
    {},
    45_000,
  );
}

export async function parseShareholding(file: { buffer: Buffer; originalname: string; mimetype: string }) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), file.originalname);
  return request<{ data: unknown }>('/internal/parse/shareholding', { method: 'POST', body: form }, 120_000);
}

export async function parseFinancialXbrl(
  file: { buffer: Buffer; originalname: string; mimetype: string },
  symbol: string,
  basis: string,
) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), file.originalname);
  form.append('symbol', symbol);
  form.append('basis', basis);
  return request<{ data: unknown }>('/internal/parse/financial-xbrl', { method: 'POST', body: form }, 120_000);
}

export async function runResearch(symbol: string, evidence: unknown, refresh: boolean) {
  return request<{ status: string; research: Record<string, unknown> }>(
    `/internal/research/${encodeURIComponent(symbol)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, evidence, refresh }),
    },
    env.RESEARCH_TIMEOUT_MS,
  );
}

export interface StockInPlayRequestPayload {
  sector?: string;
  news_feed?: string;
  market_data?: string;
  macro_context?: string;
  refresh?: boolean;
}

export async function fetchStockInPlay(symbol: string, body: StockInPlayRequestPayload = {}) {
  return request<Record<string, unknown>>(
    `/internal/intraday/stock-in-play/${encodeURIComponent(symbol)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    60_000,
  );
}

export async function scanWatchlistInPlay(symbols: string[], refresh = false) {
  return request<Record<string, unknown>>(
    '/internal/intraday/watchlist-scan',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbols, refresh }),
    },
    120_000,
  );
}
