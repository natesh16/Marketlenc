import { useEffect, useMemo, useState } from 'react';
import { API_BASE } from '../lib/api';
import type { Quote } from '../lib/types';

export function useLiveQuotes(symbols: string[], enabled = true) {
  const key = useMemo(() => [...new Set(symbols.filter(Boolean))].sort().join(','), [symbols]);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [lastAt, setLastAt] = useState<string | null>(null);

  useEffect(() => {
    if (!key || !enabled) {
      setConnected(false);
      return;
    }
    const source = new EventSource(`${API_BASE}/market/stream/quotes?symbols=${encodeURIComponent(key)}`);
    source.onopen = () => {
      setConnected(true);
      setError('');
    };
    source.onerror = () => {
      setConnected(false);
      setError('Live stream interrupted — reconnecting…');
    };
    const onQuotes = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as { quotes?: Quote[]; fetchedAt?: string };
        setQuotes((previous) => {
          const next = { ...previous };
          for (const quote of payload.quotes ?? []) next[quote.symbol] = quote;
          return next;
        });
        setLastAt(payload.fetchedAt ?? new Date().toISOString());
      } catch {
        // Ignore malformed frames; EventSource will keep delivering.
      }
    };
    source.addEventListener('quotes', onQuotes as EventListener);
    return () => source.close();
  }, [key, enabled]);

  return { quotes, connected, error, lastAt };
}
