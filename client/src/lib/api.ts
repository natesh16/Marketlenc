export const API_BASE = (import.meta.env.VITE_API_BASE || '/api/v1').replace(/\/$/, '');

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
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
    throw new ApiError(
      response.status,
      error.code || 'request_failed',
      error.message || body?.detail || `Request failed with HTTP ${response.status}`,
      error.details,
    );
  }
  return body as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  return parse<T>(await fetch(`${API_BASE}${path}`, { headers: { Accept: 'application/json' } }));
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
