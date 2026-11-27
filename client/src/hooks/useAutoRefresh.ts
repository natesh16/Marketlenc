import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../lib/api';

interface UseAutoRefreshOptions {
  intervalMs: number;
  enabled?: boolean;
  staleAfterMs?: number;
}

export function useAutoRefresh(
  fn: () => Promise<void> | void,
  { intervalMs, enabled = true, staleAfterMs }: UseAutoRefreshOptions,
) {
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number | null>(null);
  const fnRef = useRef(fn);
  const lastRunMsRef = useRef(0);
  const inFlightRef = useRef(false);
  fnRef.current = fn;

  const refresh = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setRefreshing(true);
    try {
      await fnRef.current();
      lastRunMsRef.current = Date.now();
      setLastUpdatedAt(new Date(lastRunMsRef.current).toISOString());
      setRateLimitedUntil(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        const waitMs = Math.max(5_000, error.retryAfterMs ?? 30_000);
        setRateLimitedUntil(Date.now() + waitMs);
      }
      throw error;
    } finally {
      inFlightRef.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;

    const runSafe = () => {
      if (disposed || document.hidden) return;
      if (rateLimitedUntil && Date.now() < rateLimitedUntil) return;
      void refresh().catch(() => undefined);
    };

    runSafe();
    const timer = setInterval(runSafe, intervalMs);

    const onVisible = () => {
      if (disposed || document.hidden) return;
      const staleMs = staleAfterMs ?? Math.min(intervalMs, 15_000);
      if (Date.now() - lastRunMsRef.current >= staleMs) {
        runSafe();
      }
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [enabled, intervalMs, staleAfterMs, rateLimitedUntil, refresh]);

  return {
    refresh: () => refresh().catch(() => undefined),
    refreshing,
    lastUpdatedAt,
    rateLimitedUntil,
  };
}
