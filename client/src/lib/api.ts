const configuredBase = import.meta.env.VITE_API_BASE?.trim();

if (!configuredBase) {
  throw new Error(
    'VITE_API_BASE is not set. Add it to client/.env (see client/.env.example).',
  );
}

export const API_BASE = configuredBase.replace(/\/$/, '');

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
    const error = body?.error ?? {};
    const retryAfterMs = response.status === 429 ? parseRetryAfterMs(response, body) : undefined;
    throw new ApiError(
      response.status,
      error.code || 'request_failed',
      error.message || body?.detail || `Request failed with HTTP ${response.status}`,
      error.details,
      retryAfterMs,
    );
  }
  return body as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  const url = `${API_BASE}${path}`;
  try {
    return await parse<T>(await fetch(url, { headers: { Accept: 'application/json' } }));
  } catch (error) {
    const transient =
      !(error instanceof ApiError) ||
      error.status === 502 ||
      error.status === 503;
    if (!transient) throw error;
    await new Promise((resolve) => setTimeout(resolve, 600 + Math.random() * 400));
    return parse<T>(await fetch(url, { headers: { Accept: 'application/json' } }));
  }
}

export async function apiJson<T>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  return parse<T>(
    await fetch(`${API_BASE}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

export async function apiForm<T>(path: string, form: FormData): Promise<T> {
  return parse<T>(await fetch(`${API_BASE}${path}`, { method: 'POST', body: form }));
}

export const api = {
  get: apiGet,
  post: <T>(path: string, body?: unknown) => apiJson<T>(path, 'POST', body),
  patch: <T>(path: string, body?: unknown) => apiJson<T>(path, 'PATCH', body),
  del: <T>(path: string) => apiJson<T>(path, 'DELETE'),
  form: apiForm,
};

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}
