import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useIndiaOverview } from '../hooks/useMarket';
import { changeClass, number, relativeTime, signedPercent } from '../lib/format';
import type { IndiaOverviewItem } from '../lib/types';

type ViewMode = 'all' | 'indices' | 'stocks';

function formatQuotePrice(item: IndiaOverviewItem): string {
  if (item.price == null || !Number.isFinite(Number(item.price))) return '—';
  return item.kind === 'stock'
    ? `₹${number(item.price, 2)}`
    : number(item.price, 2);
}

function formatPointChange(value: number | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}`;
}

export default function IndiaTickerBar() {
  const { data, connected, loading, error, refreshNow } = useIndiaOverview();
  const [mode, setMode] = useState<ViewMode>('all');
  const [refreshing, setRefreshing] = useState(false);

  const indices = data?.indices ?? [];
  const stocks = data?.stocks ?? [];
  const items = mode === 'indices' ? indices : mode === 'stocks' ? stocks : [...indices, ...stocks];

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await refreshNow();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <section className="india-ticker-bar" aria-label="Indian national market live ticker">
      <div className="india-ticker-inner">
        <div className="india-ticker-head">
          <div className="india-ticker-title">
            <span className={`live-pill ${connected ? 'on' : ''}`}>
              <span className="live-dot" aria-hidden />
              {connected ? 'LIVE INDIA' : 'INDIA MARKET'}
            </span>
            {data?.fetched_at && (
              <small className="muted">
                {relativeTime(data.fetched_at)}
                {data.delay_seconds === 0
                  ? ' · Real-time'
                  : data.delay_seconds
                    ? ` · ~${Math.round(data.delay_seconds / 60)}m delay`
                    : ''}
              </small>
            )}
          </div>
          <div className="india-ticker-controls">
            <div className="segmented" role="group" aria-label="Filter Indian ticker items">
              <button
                type="button"
                className={mode === 'all' ? 'active' : ''}
                onClick={() => setMode('all')}
              >
                All
              </button>
              <button
                type="button"
                className={mode === 'indices' ? 'active' : ''}
                onClick={() => setMode('indices')}
              >
                Indices
              </button>
              <button
                type="button"
                className={mode === 'stocks' ? 'active' : ''}
                onClick={() => setMode('stocks')}
              >
                Stocks
              </button>
            </div>
            <button
              type="button"
              className="secondary small"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
              title="Refresh Indian national indices and benchmark stocks"
            >
              {refreshing ? 'Syncing…' : 'Sync'}
            </button>
          </div>
        </div>

        {loading && items.length === 0 ? (
          <div className="india-ticker-status muted">Loading Indian national indices &amp; stocks…</div>
        ) : error && items.length === 0 ? (
          <div className="india-ticker-status muted">
            {error}{' '}
            <button type="button" className="text-button" onClick={() => void handleRefresh()}>
              Retry
            </button>
          </div>
        ) : (
          <div className="india-ticker-strip">
            {items.map((item) => {
              const cls = changeClass(item.change_pct);
              const content = (
                <>
                  <div className="ticker-item-top">
                    <span className="ticker-symbol">{item.symbol}</span>
                    <span className="ticker-exch">{item.exchange}</span>
                  </div>
                  <div className="ticker-item-bottom">
                    <strong className="ticker-price">{formatQuotePrice(item)}</strong>
                    <span className={`ticker-delta ${cls}`}>
                      {item.change != null ? `${formatPointChange(item.change)} ` : ''}
                      ({signedPercent(item.change_pct)})
                    </span>
                  </div>
                </>
              );

              return item.kind === 'stock' ? (
                <Link
                  key={item.ticker}
                  to={`/fundamental/${encodeURIComponent(item.symbol)}`}
                  className={`ticker-card ${item.kind}${item.is_stale ? ' stale' : ''}`}
                  title={`${item.symbol} (${item.exchange}) — view fundamentals`}
                >
                  {content}
                </Link>
              ) : (
                <Link
                  key={item.ticker}
                  to={`/charts/${encodeURIComponent(item.ticker)}`}
                  className={`ticker-card ${item.kind}${item.is_stale ? ' stale' : ''}`}
                  title={
                    item.day_low != null && item.day_high != null
                      ? `${item.symbol} Day Range: ${number(item.day_low, 2)} – ${number(item.day_high, 2)} — open live candlestick chart`
                      : `${item.symbol} — open live candlestick chart`
                  }
                >
                  {content}
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
