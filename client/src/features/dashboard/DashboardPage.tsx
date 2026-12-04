import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import DayRange from '../../components/DayRange';
import PriceChart from '../../components/PriceChart';
import StatGrid from '../../components/StatGrid';
import StockSearchInput from '../../components/StockSearchInput';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useLiveQuotes } from '../../hooks/useLiveQuotes';
import { useAlertsLive, useMarketStatus } from '../../hooks/useMarket';
import { formatAlertEvent } from '../../lib/alerts';
import { api } from '../../lib/api';
import { changeClass, formatDateTime, money, relativeTime, signedPercent } from '../../lib/format';
import { sentimentGlyph } from '../../lib/newsSentiment';
import type { AlertEvent, Quote, WatchlistItem } from '../../lib/types';

const SUGGESTIONS = ['ITC', 'TCS', 'INFY', 'RELIANCE', 'HDFCBANK', 'SBIN'];

export default function DashboardPage() {
  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [symbol, setSymbol] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [chartSymbol, setChartSymbol] = useState<string>('^NSEI');
  const chartPickedRef = useRef(false);
  const { status } = useMarketStatus();
  const { quotes, connected, mode, error: liveError, lastAt, refreshNow: refreshQuotes } = useLiveQuotes(
    items.map((item) => item.symbol),
  );

  const load = useCallback(async () => {
    try {
      const [watchlist, alerts] = await Promise.all([
        api.get<{ items: WatchlistItem[] }>('/watchlist'),
        api.get<{ events: AlertEvent[]; unread: number }>('/alerts/events?limit=6'),
      ]);
      setItems(watchlist.items ?? []);
      setEvents(alerts.events ?? []);
      setUnreadCount(alerts.unread ?? (alerts.events ?? []).filter((event) => !event.readAt).length);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load watchlist');
    } finally {
      setLoading(false);
    }
  }, []);

  const { refresh, refreshing, lastUpdatedAt, rateLimitedUntil } = useAutoRefresh(load, {
    intervalMs: 45_000,
    staleAfterMs: 15_000,
  });

  useAlertsLive((newEvent) => {
    const eventId = newEvent._id ?? (newEvent as { id?: string }).id;
    const normalized = eventId && !newEvent._id ? { ...newEvent, _id: eventId } : newEvent;
    setEvents((prev) => {
      const seen = normalized._id && prev.some((item) => item._id === normalized._id);
      if (!seen && !normalized.readAt) {
        setUnreadCount((count) => count + 1);
      }
      return [normalized, ...prev.filter((item) => item._id !== normalized._id)].slice(0, 6);
    });
  });

  async function add(symbolToAdd?: string) {
    const candidate = (symbolToAdd ?? symbol).trim().toUpperCase();
    if (!candidate) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/watchlist', { symbol: candidate });
      setSymbol('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add symbol');
    } finally {
      setBusy(false);
    }
  }

  async function remove(symbolToRemove: string) {
    setBusy(true);
    try {
      await api.del(`/watchlist/${encodeURIComponent(symbolToRemove)}`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove symbol');
    } finally {
      setBusy(false);
    }
  }

  async function toggleAlerts(item: WatchlistItem) {
    try {
      await api.patch(`/watchlist/${encodeURIComponent(item.symbol)}`, { alertsEnabled: !item.alertsEnabled });
      setItems((previous) => previous.map((row) => (row.symbol === item.symbol ? { ...row, alertsEnabled: !row.alertsEnabled } : row)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update watchlist');
    }
  }

  const unread = unreadCount;
  const liveSymbols = items.filter((item) => quotes[item.symbol] && !quotes[item.symbol].error).length;

  useEffect(() => {
    if (items.length > 0 && !chartPickedRef.current) {
      setChartSymbol(items[0].symbol);
      chartPickedRef.current = true;
    } else if (
      chartSymbol !== '^NSEI' &&
      chartSymbol !== '^BSESN' &&
      items.length > 0 &&
      !items.some((i) => i.symbol === chartSymbol)
    ) {
      setChartSymbol(items[0].symbol);
    } else if (items.length === 0 && chartSymbol !== '^NSEI' && chartSymbol !== '^BSESN') {
      setChartSymbol('^NSEI');
    }
  }, [items, chartSymbol]);

  function selectChartSymbol(sym: string) {
    chartPickedRef.current = true;
    setChartSymbol(sym);
  }

  return (
    <div className="stack">
      <section className="hero">
        <div>
          <p className="eyebrow">Live market workspace</p>
          <h1>Watch the market. Verify the evidence.</h1>
          <p>
            Prices refresh during market hours, deterministic signals are recalculated on a fixed cadence, and
            AI research runs only on demand or when an alert fires.
          </p>
        </div>
        <div className="hero-side">
          <div className="hero-pill">
            <span className={`market-dot ${(status?.state ?? 'CLOSED').toLowerCase()}`} />
            <div>
              <strong>{status?.state ?? 'CLOSED'}</strong>
              <small>{status?.now_ist ? formatDateTime(status.now_ist) : 'IST'}</small>
            </div>
          </div>
          <p className="muted small">
            {status?.market_data?.provider ?? 'Yahoo Finance via yfinance'}
            {status?.market_data?.delay_seconds
              ? ` · delayed ~${Math.round(Number(status.market_data.delay_seconds) / 60)} min`
              : ''}
          </p>
        </div>
      </section>

      <StatGrid
        items={[
          { label: 'Watchlist symbols', value: items.length },
          { label: 'Live quotes', value: `${liveSymbols}/${items.length}` },
          { label: 'Unread alerts', value: unread },
          {
            label: 'Stream',
            value: connected ? 'Connected' : errorsOrIdle(liveError),
            hint: lastAt ? `Updated ${relativeTime(lastAt)}` : 'Waiting for data',
            className: connected ? 'positive' : 'neutral',
          },
        ]}
      />

      <section className="card">
        <div className="section-head">
          <div>
            <h2>Watchlist</h2>
            <p className="muted">Turn alert evaluation on or off per symbol. Quotes are delayed unless a licensed feed is configured.</p>
          </div>
          <div className="refresh-bar">
            <span className={`conn-pill ${connected ? 'on' : 'off'}`}>
              {connected ? 'SSE live' : mode === 'polling' ? 'Polling fallback' : 'Idle'}
            </span>
            {lastUpdatedAt && <small className="muted">Synced {relativeTime(lastUpdatedAt)}</small>}
            <button
              type="button"
              className="secondary small"
              disabled={refreshing}
              onClick={() => {
                void refresh();
                void refreshQuotes();
              }}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>
        {rateLimitedUntil && Date.now() < rateLimitedUntil && (
          <p className="warn-inline">Rate limit reached; auto-refresh will resume automatically.</p>
        )}

        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <StockSearchInput
            value={symbol}
            onChange={setSymbol}
            onSelect={(item) => void add(item.symbol)}
            placeholder="Search NSE/BSE stock or company (e.g. ITC, Tata)"
            ariaLabel="Add symbol"
            watchlistSymbols={items.map((item) => item.symbol)}
          />
          <button disabled={busy || !symbol.trim()}>Add to watchlist</button>
          <div className="chip-row">
            {SUGGESTIONS.map((item) => (
              <button type="button" className="chip" key={item} onClick={() => void add(item)} disabled={busy}>
                + {item}
              </button>
            ))}
          </div>
        </form>

        {error && <p className="error">{error}</p>}
        {liveError && <p className="warn-inline">{liveError}</p>}

        {loading ? (
          <p className="muted">Loading watchlist…</p>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <h3>No symbols yet</h3>
            <p>Add a ticker to start streaming quotes, deterministic signals and alerts.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="watch-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Price</th>
                  <th>Day</th>
                  <th>Range</th>
                  <th>RSI-14</th>
                  <th>52-week</th>
                  <th>Alerts</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const quote: Quote = quotes[item.symbol] ?? { symbol: item.symbol };
                  const stale = quote.is_stale;
                  return (
                    <tr key={item.symbol} className={stale ? 'stale' : ''}>
                      <td>
                        <strong>{item.symbol}</strong>
                        <small className="block muted">
                          {stale
                            ? quote.stale_reason ?? 'Stale snapshot'
                            : quote.as_of
                              ? `as of ${relativeTime(quote.as_of)}`
                              : 'loading…'}
                        </small>
                      </td>
                      <td>
                        <strong>{quote.error ? '—' : money(quote.price)}</strong>
                        <small className={`block ${changeClass(quote.change_pct)}`}>
                          {quote.error ? quote.error.slice(0, 48) : signedPercent(quote.change_pct)}
                        </small>
                      </td>
                      <td><DayRange quote={quote} /></td>
                      <td>{quote.rsi14 == null ? '—' : Number(quote.rsi14).toFixed(1)}</td>
                      <td>
                        <small className="block">{money(quote.year_low)}</small>
                        <small className="block">{money(quote.year_high)}</small>
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`toggle ${item.alertsEnabled ? 'on' : ''}`}
                          onClick={() => void toggleAlerts(item)}
                          aria-label={`Toggle alerts for ${item.symbol}`}
                        >
                          {item.alertsEnabled ? 'On' : 'Off'}
                        </button>
                      </td>
                      <td className="row-actions">
                        <button
                          type="button"
                          className={`secondary small ${chartSymbol === item.symbol ? 'btn-live-active' : ''}`}
                          onClick={() => selectChartSymbol(item.symbol)}
                        >
                          Chart
                        </button>
                        <Link className="button secondary small" to={`/in-play/${item.symbol}`}>In Play</Link>
                        <Link className="button secondary small" to={`/fundamental/${item.symbol}`}>Fundamentals</Link>
                        <Link className="button small" to={`/research/${item.symbol}`}>Analyze</Link>
                        <button className="secondary small" onClick={() => void remove(item.symbol)}>Remove</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="stack">
        <div className="section-head" style={{ paddingInline: 2 }}>
          <div className="chart-shortcuts">
            <span className="muted small">Live Market Graph:</span>
            <button
              type="button"
              className={`chip ${chartSymbol === '^NSEI' ? 'active' : ''}`}
              onClick={() => selectChartSymbol('^NSEI')}
            >
              NIFTY 50
            </button>
            <button
              type="button"
              className={`chip ${chartSymbol === '^BSESN' ? 'active' : ''}`}
              onClick={() => selectChartSymbol('^BSESN')}
            >
              SENSEX
            </button>
            {items.map((item) => (
              <button
                key={`dash-chart-${item.symbol}`}
                type="button"
                className={`chip ${chartSymbol === item.symbol ? 'active' : ''}`}
                onClick={() => selectChartSymbol(item.symbol)}
              >
                {item.symbol}
              </button>
            ))}
          </div>
          <Link className="text-link" to={`/charts/${encodeURIComponent(chartSymbol)}`}>
            Open full trading desk →
          </Link>
        </div>
        <PriceChart
          key={chartSymbol}
          symbol={chartSymbol}
          title={chartSymbol === '^NSEI' ? 'NIFTY 50 Live Candlestick Chart' : chartSymbol === '^BSESN' ? 'SENSEX Live Candlestick Chart' : `${chartSymbol} Live Candlestick Chart`}
          height={420}
          defaultRange="1d"
          defaultInterval="5m"
          defaultEngine="tradingview"
          externalQuote={quotes[chartSymbol] ?? null}
          liveConnected={connected}
          referenceLines={
            quotes[chartSymbol]?.previous_close != null
              ? [{ label: `Prev Close ${money(quotes[chartSymbol].previous_close)}`, price: Number(quotes[chartSymbol].previous_close), color: '#64748b' }]
              : []
          }
        />
      </div>

      <div className="two-col">
        <section className="card">
          <div className="section-head">
            <h2>Recent alerts</h2>
            <Link className="text-link" to="/alerts">Manage alerts →</Link>
          </div>
          {events.length === 0 ? (
            <p className="muted">No alerts yet. Create a rule to be notified about price, RSI or 52-week events.</p>
          ) : (
            <ul className="event-list">
              {events.map((event) => {
                const formatted = formatAlertEvent(event);
                return (
                  <li key={event._id} className={event.readAt ? 'read' : ''}>
                    <span className={`severity ${event.severity}`} />
                    <div>
                      <div className="event-head">
                        <span className={`toast-badge ${formatted.tone}`}>{formatted.badge}</span>
                        {formatted.sentiment && (
                          <span
                            className={`sentiment-tag ${formatted.sentiment.label}`}
                            title={formatted.sentiment.reason}
                          >
                            {sentimentGlyph(formatted.sentiment.label)} {formatted.sentiment.tag}
                          </span>
                        )}
                      </div>
                      <strong>{formatted.title}</strong>
                      <p className="muted">
                        {formatted.message}{' '}
                        {formatted.url && (
                          <a href={formatted.url} target="_blank" rel="noreferrer">
                            Read article ↗
                          </a>
                        )}
                      </p>
                      {formatted.details.length > 0 && (
                        <div className="toast-details">
                          {formatted.details.map((detail) => (
                            <span key={detail.label} className="toast-detail">
                              <span className="toast-detail-label">{detail.label}:</span>{' '}
                              <span className={detail.tone ?? ''}>{detail.value}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      <small>{relativeTime(event.createdAt)}{event.delivered ? ' · emailed' : ''}</small>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card">
          <h2>How this stays honest</h2>
          <ul className="quality-list">
            <li>Quotes are labelled with provider, delay and observation time.</li>
            <li>Deterministic indicators are computed outside the language model.</li>
            <li>AI agents run on demand and cite the exact supplied evidence.</li>
            <li>Alerts are deduplicated, cooled down and stored for audit.</li>
          </ul>
          <p className="muted small">
            Every number on this page links back to a provider label or deterministic calculation.
          </p>
        </section>
      </div>
    </div>
  );
}

function errorsOrIdle(error: string) {
  return error ? 'Reconnecting' : 'Idle';
}
