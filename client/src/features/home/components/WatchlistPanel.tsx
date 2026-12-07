import { Link, useNavigate } from 'react-router-dom';
import { changeClass, money, relativeTime, signedPercent } from '../../../lib/format';
import type { Quote, WatchlistItem } from '../../../lib/types';

interface WatchlistPanelProps {
  items: WatchlistItem[];
  quotes: Record<string, Quote>;
  loading: boolean;
  error: string;
  connected: boolean;
  mode: 'sse' | 'polling' | 'idle';
  lastAt: string | null;
  liveError: string;
  onRefresh: () => void;
  onManage: () => void;
  marketState?: string;
}

export default function WatchlistPanel({
  items,
  quotes,
  loading,
  error,
  connected,
  mode,
  lastAt,
  liveError,
  onRefresh,
  onManage,
  marketState = 'CLOSED',
}: WatchlistPanelProps) {
  const navigate = useNavigate();
  const rows = items.slice(0, 6);
  const connecting = items.length > 0 && !connected && mode === 'idle' && !lastAt;
  const connectionLabel = connected
    ? 'Live'
    : mode === 'polling'
      ? 'Polling'
      : connecting
        ? 'Connecting'
        : 'Idle';

  return (
    <section className="home-panel home-watchlist-panel" id="watchlist" aria-labelledby="home-watchlist-title">
      <div className="home-panel-head">
        <div className="home-panel-title-row">
          <span className="home-panel-mark" aria-hidden />
          <h2 id="home-watchlist-title" className="home-panel-title">
            Watchlist
          </h2>
          <span className={`home-live-pill ${connected ? 'on' : connecting ? 'connecting' : mode}`}>
            <span className="home-live-dot" aria-hidden />
            {connectionLabel}
          </span>
        </div>
        <div className="home-panel-actions">
          <button
            type="button"
            className="home-icon-button"
            onClick={onRefresh}
            title="Refresh watchlist and live quotes"
            aria-label="Refresh watchlist and live quotes"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 11a8 8 0 0 0-14.9-4M4 5v4h4M4 13a8 8 0 0 0 14.9 4M20 19v-4h-4" />
            </svg>
          </button>
          <button type="button" className="home-panel-link as-button" onClick={onManage}>
            View all
          </button>
        </div>
      </div>

      {loading ? (
        <div className="home-skeleton-list">
          {[0, 1, 2, 3, 4].map((item) => (
            <div className="home-skeleton-row watch" key={item}>
              <span className="skeleton home-skeleton-line w-45" />
              <span className="skeleton home-skeleton-line w-30" />
            </div>
          ))}
        </div>
      ) : error && items.length === 0 ? (
        <div className="home-empty">
          <strong>Watchlist unavailable</strong>
          <p>{error}</p>
          <button type="button" className="secondary small" onClick={onRefresh}>
            Retry
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="home-empty">
          <strong>Your watchlist is empty</strong>
          <p>Add NSE or BSE symbols to stream prices, changes, and alerts.</p>
          <button type="button" className="secondary small" onClick={onManage}>
            Add symbols
          </button>
        </div>
      ) : (
        <>
          <div className="home-watch-list">
            {rows.map((item) => {
              const quote = quotes[item.symbol] ?? { symbol: item.symbol };
              const unavailable = Boolean(quote.error);
              const change = quote.change;
              const pct = quote.change_pct;
              const rowClass = changeClass(pct);
              const updateLabel = quote.is_stale
                ? quote.stale_reason ?? 'Stale quote'
                : unavailable
                  ? 'Quote unavailable'
                  : quote.as_of
                    ? relativeTime(quote.as_of)
                    : 'Awaiting quote';
              return (
                <Link
                  key={item.symbol}
                  to={`/charts/${encodeURIComponent(item.symbol)}`}
                  className={`home-watch-row ${quote.is_stale ? 'stale' : ''}`}
                  title={`${item.symbol} — open live chart`}
                >
                  <div className="home-watch-ident">
                    <strong>{item.symbol}</strong>
                    <small>{item.displayName || updateLabel}</small>
                  </div>
                  <div className="home-watch-quote">
                    <strong className={unavailable ? 'muted' : ''}>{unavailable || quote.price == null ? '—' : money(quote.price)}</strong>
                    <span className={rowClass}>
                      {change != null ? `${Number(change) > 0 ? '+' : ''}${money(change)}` : '—'}
                      {pct != null ? ` (${signedPercent(pct)})` : ''}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
          <div className="home-panel-foot">
            <span className="home-footnote">
              {connected ? 'Streaming' : mode === 'polling' ? 'Polling fallback' : connecting ? 'Connecting to quote feed' : 'Idle'}
              {lastAt ? ` · ${relativeTime(lastAt)}` : ''}
              {marketState ? ` · ${marketState.toLowerCase()}` : ''}
            </span>
            <Link to={`/charts/${encodeURIComponent(rows[0]?.symbol ?? '^NSEI')}`} className="home-panel-link">
              Open chart →
            </Link>
          </div>
          {liveError && <p className="home-inline-warning">{liveError}</p>}
          <button type="button" className="home-panel-wide-action" onClick={() => navigate('/charts')}>
            Open full charting desk
          </button>
        </>
      )}
    </section>
  );
}
