import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import StockSearchInput from '../../components/StockSearchInput';
import { useLiveQuotes } from '../../hooks/useLiveQuotes';
import { api } from '../../lib/api';
import { changeClass, money, relativeTime, signedPercent } from '../../lib/format';
import type { Quote, StockSearchResult, WatchlistItem } from '../../lib/types';
import './watchlist-page.css';

export default function WatchlistPage() {
  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [symbol, setSymbol] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api.get<{ items: WatchlistItem[] }>('/watchlist');
      setItems(result.items ?? []);
      setError('');
      setUpdatedAt(new Date().toISOString());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load your watchlist');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const symbols = useMemo(() => items.map((item) => item.symbol), [items]);
  const { quotes, connected, mode, error: quoteError, lastAt, refreshNow } = useLiveQuotes(symbols, symbols.length > 0, 2_000);

  async function addStock(candidate?: string | StockSearchResult) {
    const value = (typeof candidate === 'string' ? candidate : candidate?.symbol ?? symbol).trim().toUpperCase();
    if (!value) return;
    setSaving(true);
    setError('');
    try {
      await api.post('/watchlist', { symbol: value });
      setSymbol('');
      await load();
      window.setTimeout(() => void refreshNow(), 0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : `Could not add ${value}`);
    } finally {
      setSaving(false);
    }
  }

  async function removeStock(value: string) {
    setSaving(true);
    setError('');
    try {
      await api.del(`/watchlist/${encodeURIComponent(value)}`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : `Could not remove ${value}`);
    } finally {
      setSaving(false);
    }
  }

  async function togglePreference(item: WatchlistItem, key: 'alertsEnabled' | 'newsAlertsEnabled') {
    const next = !Boolean(item[key]);
    setItems((current) => current.map((row) => row.symbol === item.symbol ? { ...row, [key]: next } : row));
    try {
      await api.patch(`/watchlist/${encodeURIComponent(item.symbol)}`, { [key]: next });
    } catch (reason) {
      setItems((current) => current.map((row) => row.symbol === item.symbol ? { ...row, [key]: !next } : row));
      setError(reason instanceof Error ? reason.message : `Could not update ${item.symbol}`);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void addStock();
  }

  const liveStatus = connected ? 'Live stream' : mode === 'polling' ? 'Polling fallback' : items.length ? 'Connecting' : 'No instruments';

  return (
    <main className="page-shell watchlist-page">
      <header className="watchlist-page-header">
        <div>
          <p className="eyebrow">Market workspace</p>
          <h1>Market Watch</h1>
          <p className="muted">Your saved NSE and BSE instruments, with provider-sourced prices.</p>
        </div>
        <div className="watchlist-page-status">
          <span className={`watchlist-status-dot ${connected ? 'active' : ''}`} />
          <span>{liveStatus}</span>
          <span className="muted">{lastAt ? relativeTime(lastAt) : updatedAt ? `List updated ${relativeTime(updatedAt)}` : 'Waiting for data'}</span>
          <button type="button" className="secondary" onClick={() => { void load(); void refreshNow(); }} disabled={loading}>Refresh</button>
        </div>
      </header>

      <section className="watchlist-add-card card">
        <div>
          <h2>Add an instrument</h2>
          <p className="muted small">Search by company or symbol, or enter an exchange symbol directly.</p>
        </div>
        <form className="watchlist-add-form" onSubmit={submit}>
          <StockSearchInput
            value={symbol}
            onChange={setSymbol}
            onSelect={(item) => void addStock(item)}
            placeholder="Search NSE/BSE stocks (e.g. INFY, Tata Motors)"
            ariaLabel="Search instrument to add"
            watchlistSymbols={symbols}
            showQuotes
          />
          <button type="submit" disabled={saving || !symbol.trim()}>{saving ? 'Saving…' : 'Add to watchlist'}</button>
        </form>
      </section>

      {error && <div className="watchlist-page-error" role="alert"><span>{error}</span><button className="secondary small" type="button" onClick={() => void load()}>Retry</button></div>}
      {quoteError && items.length > 0 && <p className="muted small watchlist-quote-note">{quoteError}</p>}

      <section className="watchlist-table-card card" aria-labelledby="watchlist-table-title">
        <div className="watchlist-table-head">
          <div><h2 id="watchlist-table-title">Your instruments</h2><p className="muted small">{items.length} saved {items.length === 1 ? 'instrument' : 'instruments'} · quotes update automatically</p></div>
          <span className="watchlist-feed-label">{connected ? 'Provider feed connected' : 'Provider data status shown per instrument'}</span>
        </div>
        {loading && items.length === 0 ? <div className="watchlist-empty muted">Loading watchlist…</div> : items.length === 0 ? (
          <div className="watchlist-empty"><strong>Your watchlist is empty</strong><p className="muted">Search for a stock above to add it here.</p></div>
        ) : (
          <div className="watchlist-table-scroll">
            <table className="watchlist-table">
              <thead><tr><th>Instrument</th><th>Last price</th><th>Change</th><th>Day range</th><th>Price alerts</th><th>News alerts</th><th /></tr></thead>
              <tbody>{items.map((item) => {
                const quote: Quote | undefined = quotes[item.symbol];
                const hasPrice = quote?.price != null && !quote.error;
                return <tr key={item.symbol}>
                  <td><strong>{item.symbol}</strong><small>{item.displayName || quote?.currency || 'NSE / BSE'}</small></td>
                  <td className="watchlist-price">{hasPrice ? money(quote.price) : '—'}<small>{quote?.provider ?? quote?.error ?? 'Waiting for provider data'}</small></td>
                  <td className={changeClass(quote?.change_pct)}>{quote?.change != null ? `${Number(quote.change) > 0 ? '+' : ''}${money(quote.change)}` : '—'}<small>{quote?.change_pct != null ? signedPercent(quote.change_pct) : 'Change unavailable'}</small></td>
                  <td>{quote?.day_low != null && quote?.day_high != null ? `${money(quote.day_low)} – ${money(quote.day_high)}` : '—'}</td>
                  <td><label className="watchlist-toggle"><input type="checkbox" checked={item.alertsEnabled} onChange={() => void togglePreference(item, 'alertsEnabled')} /><span>{item.alertsEnabled ? 'On' : 'Off'}</span></label></td>
                  <td><label className="watchlist-toggle"><input type="checkbox" checked={item.newsAlertsEnabled ?? true} onChange={() => void togglePreference(item, 'newsAlertsEnabled')} /><span>{(item.newsAlertsEnabled ?? true) ? 'On' : 'Off'}</span></label></td>
                  <td><button type="button" className="secondary small" disabled={saving} onClick={() => void removeStock(item.symbol)}>Remove</button></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
