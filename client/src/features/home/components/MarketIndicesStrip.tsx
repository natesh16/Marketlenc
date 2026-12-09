import { Link } from 'react-router-dom';
import { useIndiaOverview } from '../../../hooks/useMarket';
import { changeClass, number, relativeTime, signedPercent } from '../../../lib/format';
import type { IndiaOverviewItem } from '../../../lib/types';

function formatPointChange(value: number | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return `${n > 0 ? '+' : ''}${n.toFixed(2)}`;
}

function IndexCard({ item }: { item: IndiaOverviewItem }) {
  const target = encodeURIComponent(item.ticker || item.symbol);
  const tone = changeClass(item.change_pct);
  const hasRange = item.day_low != null && item.day_high != null;

  return (
    <Link to={`/charts/${target}`} className="home-index-card" title={`Open ${item.symbol} chart`}>
      <div className="home-index-top">
        <strong className="home-index-name">{item.symbol}</strong>
        <span className="home-index-ex">{item.exchange || 'NSE'}</span>
      </div>
      <div className="home-index-mid">
        <strong className="home-index-price mono">{item.price != null ? number(item.price, 2) : '—'}</strong>
        <span className={`home-index-change mono ${tone}`}>
          {formatPointChange(item.change)} ({item.change_pct != null ? signedPercent(item.change_pct, 2) : '—'})
        </span>
      </div>
      <div className="home-index-range mono">
        {hasRange ? `L ${number(item.day_low, 2)} · H ${number(item.day_high, 2)}` : 'Day range pending'}
      </div>
    </Link>
  );
}

export default function MarketIndicesStrip() {
  const { data, connected, loading, error, refreshNow } = useIndiaOverview();
  const indices = (data?.indices ?? []).slice(0, 5);

  return (
    <section className="home-panel home-indices-section" aria-labelledby="home-indices-title">
      <div className="home-panel-head">
        <div className="home-panel-title-row">
          <span className="home-panel-mark" aria-hidden />
          <h2 id="home-indices-title" className="home-panel-title">
            Key Indices Today
          </h2>
          <span className={`home-live-pill ${connected ? 'on' : 'polling'}`}>
            <span className="home-live-dot" aria-hidden />
            {connected ? 'Live' : 'Synced'}
          </span>
        </div>
        <div className="home-panel-actions">
          {data?.fetched_at && <span className="home-sync-note">{relativeTime(data.fetched_at)}</span>}
          <button
            type="button"
            className="home-icon-button"
            onClick={() => void refreshNow()}
            title="Refresh benchmark indices"
            aria-label="Refresh benchmark indices"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 11a8 8 0 0 0-14.9-4M4 5v4h4M4 13a8 8 0 0 0 14.9 4M20 19v-4h-4" />
            </svg>
          </button>
        </div>
      </div>

      {loading && indices.length === 0 ? (
        <div className="home-indices-grid">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div className="home-index-card" key={idx}>
              <span className="skeleton home-skeleton-line w-55" />
              <span className="skeleton home-skeleton-line w-70 tall" />
              <span className="skeleton home-skeleton-line w-90" />
            </div>
          ))}
        </div>
      ) : indices.length === 0 ? (
        <div className="home-empty compact">
          <strong>Indices unavailable</strong>
          <p>{error || 'Indian benchmark index levels could not be loaded.'}</p>
        </div>
      ) : (
        <div className="home-indices-grid">
          {indices.map((item) => (
            <IndexCard key={item.symbol} item={item} />
          ))}
        </div>
      )}
    </section>
  );
}
