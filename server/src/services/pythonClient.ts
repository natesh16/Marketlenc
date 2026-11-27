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

export async function fetchQuotes(symbols: string[]) {
  const query = encodeURIComponent(symbols.join(','));
  return request<{ quotes: PythonQuote[]; market_state: string }>(
    `/internal/quotes?symbols=${query}`,
    {},
    25_000,
  );
}

export async function fetchCandles(symbol: string, interval: string, range: string) {
  const params = new URLSearchParams({ interval, range });
  return request<{ candles: Array<{ t: string; o: number; h: number; l: number; c: number; v: number | null }> }>(
    `/internal/quotes/${encodeURIComponent(symbol)}/candles?${params.toString()}`,
    {},
    25_000,
  );
}

export async function fetchMarketStatus() {
  return request<Json>('/internal/market/status', {}, 8_000);
}

export interface PythonNewsItem {
  title: string;
  url: string;
  published_at?: string;
  publisher?: string;
  source?: string;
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
