const configuredBase = import.meta.env.VITE_API_BASE?.trim();

if (!configuredBase) {
  throw new Error(
    'VITE_API_BASE is not set. Add it to client/.env (see client/.env.example).',
  );
}

export const API_BASE = configuredBase.replace(/\/$/, '');

const TOKEN_STORAGE_KEY = 'marketlens.auth.token';
let unauthorizedHandler: (() => void) | null = null;

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota errors in restricted environments.
  }
}

export function clearAuthToken(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getAuthToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
}

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;
  retryAfterMs?: number;

  constructor(status: number, code: string, message: string, details?: unknown, retryAfterMs?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterMs = retryAfterMs;
  }
}

function readableErrorMessage(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    const messages = value.map(readableErrorMessage).filter((message): message is string => Boolean(message));
    return messages.length ? messages.join('; ') : undefined;
  }
  if (value && typeof value === 'object') {
    const payload = value as Record<string, unknown>;
    for (const key of ['message', 'detail', 'error', 'reason']) {
      const message = readableErrorMessage(payload[key]);
      if (message) return message;
    }
  }
  return undefined;
}

function parseRetryAfterMs(response: Response, body: any): number | undefined {
  const fromBody = Number(body?.error?.retryAfterSeconds);
  if (Number.isFinite(fromBody) && fromBody > 0) return fromBody * 1000;
  const header = response.headers.get('Retry-After');
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs) && dateMs > Date.now()) return dateMs - Date.now();
  return undefined;
}

async function parse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) {
    if (response.status === 401) {
      clearAuthToken();
      unauthorizedHandler?.();
    }
    const error = body?.error ?? {};
    const retryAfterMs = response.status === 429 ? parseRetryAfterMs(response, body) : undefined;
    throw new ApiError(
      response.status,
      error.code || 'request_failed',
      readableErrorMessage(error.message) ||
        readableErrorMessage(body?.detail) ||
        `Request failed with HTTP ${response.status}`,
      error.details,
      retryAfterMs,
    );
  }
  return body as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  const url = `${API_BASE}${path}`;
  try {
    return await parse<T>(await fetch(url, { headers: authHeaders({ Accept: 'application/json' }) }));
  } catch (error) {
    const transient =
      !(error instanceof ApiError) ||
      error.status === 502 ||
      error.status === 503;
    if (!transient) throw error;
    await new Promise((resolve) => setTimeout(resolve, 600 + Math.random() * 400));
    return parse<T>(await fetch(url, { headers: authHeaders({ Accept: 'application/json' }) }));
  }
}

export async function apiJson<T>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  return parse<T>(
    await fetch(`${API_BASE}${path}`, {
      method,
      headers: authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

export async function apiForm<T>(path: string, form: FormData): Promise<T> {
  return parse<T>(await fetch(`${API_BASE}${path}`, { method: 'POST', headers: authHeaders(), body: form }));
}

export const api = {
  get: apiGet,
  post: <T>(path: string, body?: unknown) => apiJson<T>(path, 'POST', body),
  patch: <T>(path: string, body?: unknown) => apiJson<T>(path, 'PATCH', body),
  del: <T>(path: string) => apiJson<T>(path, 'DELETE'),
  form: apiForm,
};

export function apiUrl(path: string): string {
  const base = `${API_BASE}${path}`;
  const token = getAuthToken();
  if (!token) return base;
  const separator = base.includes('?') ? '&' : '?';
  return `${base}${separator}token=${encodeURIComponent(token)}`;
}
