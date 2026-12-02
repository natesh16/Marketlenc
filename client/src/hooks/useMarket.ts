import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiGet, apiUrl } from '../lib/api';
import type { AlertEvent, IndiaOverviewResponse, MarketStatus, Quote } from '../lib/types';

export function useMarketStatus(intervalMs = 30_000) {
  const [status, setStatus] = useState<MarketStatus | null>(null);
  const [error, setError] = useState('');
  const lastFetchedRef = useRef(0);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const payload = await apiGet<MarketStatus>('/market/status');
        if (alive) {
          lastFetchedRef.current = Date.now();
          setStatus(payload);
          setError('');
        }
      } catch (e) {
        if (alive && !(e instanceof ApiError && e.status === 429)) {
          setError(e instanceof Error ? e.message : 'Market status unavailable');
        }
      }
    };
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, intervalMs);
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastFetchedRef.current >= 15_000) {
        void load();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);

  return { status, error };
}

export function useAlertsLive(onAlert?: (event: AlertEvent) => void) {
  const [unread, setUnread] = useState(0);
  const [connected, setConnected] = useState(false);
  const callback = useRef(onAlert);
  callback.current = onAlert;

  useEffect(() => {
    let alive = true;
    const loadCount = async () => {
      try {
        const payload = await apiGet<{ unread: number }>('/alerts/events?limit=1&unread=true');
        if (alive) setUnread(payload.unread ?? 0);
      } catch {
        // Badge is non-critical.
      }
    };
    void loadCount();

    const source = new EventSource(apiUrl('/alerts/stream'));
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    const onSnapshot = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as { events?: AlertEvent[]; unread?: number };
        if (typeof payload.unread === 'number') {
          setUnread(payload.unread);
        } else if (payload.events && payload.events.length < 20) {
          setUnread(payload.events.filter((item) => !item.readAt).length);
        }
      } catch {
        // ignore
      }
    };
    const onNew = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as AlertEvent;
        setUnread((value) => value + 1);
        callback.current?.(payload);
      } catch {
        // ignore
      }
    };
    source.addEventListener('snapshot', onSnapshot as EventListener);
    source.addEventListener('alert', onNew as EventListener);
    return () => {
      alive = false;
      source.close();
    };
  }, []);

  return { unread, setUnread, connected };
}

export function useGlobalAlertRefresh(refreshMs = 60_000) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), refreshMs);
    return () => clearInterval(timer);
  }, [refreshMs]);
  return tick;
}

export function useIndiaOverview() {
  const [data, setData] = useState<IndiaOverviewResponse | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchNow = useCallback(async (refresh = false) => {
    try {
      const payload = await apiGet<IndiaOverviewResponse>(
        `/market/india-overview${refresh ? '?refresh=true' : ''}`,
      );
      setData(payload);
      setError('');
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 429)) {
        setError(e instanceof Error ? e.message : 'India market overview unavailable');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    void fetchNow(false);

    const source = new EventSource(apiUrl('/market/stream/india-overview'));
    source.onopen = () => {
      if (!disposed) setConnected(true);
    };
    source.onerror = () => {
      if (!disposed) setConnected(false);
    };
    const onOverview = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as IndiaOverviewResponse;
        if (!disposed) {
          setData(payload);
          setLoading(false);
          setError('');
        }
      } catch {
        // Ignore malformed SSE frames.
      }
    };
    source.addEventListener('overview', onOverview as EventListener);

    const fallbackTimer = window.setInterval(() => {
      if (!disposed && !document.hidden) {
        void fetchNow(false);
      }
    }, 60_000);

    return () => {
      disposed = true;
      window.clearInterval(fallbackTimer);
      source.close();
    };
  }, [fetchNow]);

  return { data, connected, loading, error, refreshNow: () => fetchNow(true) };
}

export interface AlertMonitorSnapshot {
  intervalMs: number;
  activeSymbols: string[];
  quotes: Record<string, Quote>;
  lastCheckedAt: string | null;
  marketState?: string;
}

export function useAlertMonitor() {
  const [snapshot, setSnapshot] = useState<AlertMonitorSnapshot>({
    intervalMs: 1000,
    activeSymbols: [],
    quotes: {},
    lastCheckedAt: null,
  });
  const [connected, setConnected] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const payload = await apiGet<AlertMonitorSnapshot>('/alerts/monitor');
      setSnapshot(payload);
    } catch {
      // Non-critical; SSE will hydrate.
    }
  }, []);

  useEffect(() => {
    let disposed = false;

    const loadInitial = async () => {
      try {
        const payload = await apiGet<AlertMonitorSnapshot>('/alerts/monitor');
        if (!disposed) setSnapshot(payload);
      } catch {
        // Non-critical; SSE will hydrate.
      }
    };
    void loadInitial();

    const source = new EventSource(apiUrl('/alerts/monitor/stream'));
    source.onopen = () => {
      if (!disposed) setConnected(true);
    };
    source.onerror = () => {
      if (!disposed) setConnected(false);
    };
    const onMonitor = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as AlertMonitorSnapshot;
        if (!disposed) setSnapshot(payload);
      } catch {
        // Ignore malformed SSE frames.
      }
    };
    source.addEventListener('monitor', onMonitor as EventListener);

    return () => {
      disposed = true;
      source.close();
    };
  }, []);

  return { ...snapshot, connected, refresh };
}
