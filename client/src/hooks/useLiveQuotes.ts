import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiGet, apiUrl } from '../lib/api';
import type { Quote } from '../lib/types';

export function useLiveQuotes(symbols: string[], enabled = true, intervalMs?: number) {
  const key = useMemo(() => [...new Set(symbols.filter(Boolean))].sort().join(','), [symbols]);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [connected, setConnected] = useState(false);
  const [mode, setMode] = useState<'sse' | 'polling' | 'idle'>('idle');
  const [error, setError] = useState('');
  const [lastAt, setLastAt] = useState<string | null>(null);
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number | null>(null);
  const backoffRef = useRef(10_000);
  const connectedRef = useRef(false);
  const rateLimitedUntilRef = useRef<number | null>(null);

  const applyQuotes = useCallback((list: Quote[], fetchedAt?: string) => {
    setQuotes((previous) => {
      const next = { ...previous };
      for (const quote of list) next[quote.symbol] = quote;
      return next;
    });
    setLastAt(fetchedAt ?? new Date().toISOString());
  }, []);

  const pollOnce = useCallback(
    async (force = false) => {
      if (!key) return;
      try {
        const payload = await apiGet<{ quotes?: Quote[]; fetchedAt?: string }>(
          `/market/quotes?symbols=${encodeURIComponent(key)}${force ? '&force=true' : ''}`,
        );
        applyQuotes(payload.quotes ?? [], payload.fetchedAt);
        backoffRef.current = 10_000;
        rateLimitedUntilRef.current = null;
        setRateLimitedUntil(null);
        setError('');
      } catch (err) {
        if (err instanceof ApiError && err.status === 429) {
          const waitMs = Math.max(10_000, err.retryAfterMs ?? 30_000);
          const until = Date.now() + waitMs;
          rateLimitedUntilRef.current = until;
          setRateLimitedUntil(until);
          setError(`Rate limited — resuming in ${Math.ceil(waitMs / 1000)}s`);
        } else {
          backoffRef.current = Math.min(60_000, backoffRef.current * 2);
          setError('Live stream interrupted — polling fallback active');
        }
      }
    },
    [key, applyQuotes],
  );

  useEffect(() => {
    if (!key || !enabled) {
      connectedRef.current = false;
      setConnected(false);
      setMode('idle');
      return;
    }

    let disposed = false;
    let pollTimer: number | null = null;
    const intervalParam = intervalMs ? `&intervalMs=${Math.max(1000, Math.floor(intervalMs))}` : '';
    const source = new EventSource(apiUrl(`/market/stream/quotes?symbols=${encodeURIComponent(key)}${intervalParam}`));

    const scheduleFallbackPoll = () => {
      if (disposed || pollTimer !== null) return;
      const limitedUntil = rateLimitedUntilRef.current;
      const delay = limitedUntil && Date.now() < limitedUntil
        ? limitedUntil - Date.now()
        : backoffRef.current;
      pollTimer = window.setTimeout(async () => {
        pollTimer = null;
        if (disposed) return;
        if (!document.hidden) await pollOnce(false);
        if (!disposed && !connectedRef.current) scheduleFallbackPoll();
      }, delay);
    };

    source.onopen = () => {
      if (disposed) return;
      connectedRef.current = true;
      setConnected(true);
      setMode('sse');
      setError('');
      backoffRef.current = 10_000;
      if (pollTimer !== null) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    source.onerror = () => {
      if (disposed) return;
      connectedRef.current = false;
      setConnected(false);
      setMode('polling');
      setError('Live stream interrupted — polling fallback active');
      scheduleFallbackPoll();
    };

    const onQuotes = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as { quotes?: Quote[]; fetchedAt?: string };
        applyQuotes(payload.quotes ?? [], payload.fetchedAt);
      } catch {
        // Ignore malformed frames; EventSource will keep delivering.
      }
    };

    source.addEventListener('quotes', onQuotes as EventListener);
    return () => {
      disposed = true;
      connectedRef.current = false;
      if (pollTimer !== null) clearTimeout(pollTimer);
      source.close();
    };
  }, [key, enabled, intervalMs, applyQuotes, pollOnce]);

  return {
    quotes,
    connected,
    mode,
    error,
    lastAt,
    rateLimitedUntil,
    refreshNow: () => pollOnce(true),
  };
}
