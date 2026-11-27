import { useEffect, useRef, useState } from 'react';
import { API_BASE, ApiError, apiGet } from '../lib/api';
import type { AlertEvent, MarketStatus } from '../lib/types';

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

    const source = new EventSource(`${API_BASE}/alerts/stream`);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    const onSnapshot = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as { events?: AlertEvent[] };
        setUnread((payload.events ?? []).filter((item) => !item.readAt).length);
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
