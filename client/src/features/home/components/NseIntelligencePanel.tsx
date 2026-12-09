import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api';
import { changeClass, money, number, relativeTime, signedPercent } from '../../../lib/format';

interface MoverRow {
  symbol: string;
  ltp: number | null;
  change_pct: number | null;
  value?: number | null;
}

interface SectorIndexRow {
  index: string;
  last: number;
  change_pct: number;
}

interface NseIntelligencePayload {
  fii_dii: Array<Record<string, unknown>>;
  gainers: MoverRow[];
  losers: MoverRow[];
  most_active: MoverRow[];
  sector_indices: SectorIndexRow[];
  breadth?: { advances?: number | null; declines?: number | null; unchanged?: number | null };
  sources?: string[];
  fetched_at?: string;
}

type PulseView = 'all' | 'gainers' | 'losers' | 'active' | 'sectors' | 'fii';

function MoverGridCard({ title, rows, tone }: { title: string; rows: MoverRow[]; tone: 'positive' | 'negative' | 'neutral' }) {
  return (
    <div className="home-market-subcard">
      <div className="home-market-subhead">
        <h3>{title}</h3>
        <span className={`home-market-dot ${tone}`} aria-hidden />
      </div>
      {rows.length === 0 ? (
        <p className="muted small">No session data available yet.</p>
      ) : (
        <div className="home-grid-list" role="table" aria-label={title}>
          <div className="home-grid-list-head" role="row">
            <span role="columnheader">Symbol</span>
            <span role="columnheader" className="num">LTP</span>
            <span role="columnheader" className="num">Change</span>
          </div>
          {rows.slice(0, 5).map((row) => (
            <Link
              key={row.symbol}
              to={`/charts/${encodeURIComponent(row.symbol)}`}
              className="home-grid-list-row"
              role="row"
            >
              <strong role="cell">{row.symbol}</strong>
              <span role="cell" className="num mono">{row.ltp != null ? money(row.ltp) : '—'}</span>
              <span role="cell" className={`num mono ${changeClass(row.change_pct)}`}>
                {row.change_pct != null ? signedPercent(row.change_pct, 2) : '—'}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function NseIntelligencePanel() {
  const [data, setData] = useState<NseIntelligencePayload | null>(null);
  const [view, setView] = useState<PulseView>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const payload = await api.get<NseIntelligencePayload>(
        `/market/nse-intelligence${refresh ? '?refresh=true' : ''}`,
      );
      setData(payload);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'NSE market pulse is temporarily unavailable.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const breadth = data?.breadth;
  const gainers = data?.gainers ?? [];
  const losers = data?.losers ?? [];
  const mostActive = data?.most_active ?? [];
  const sectors = data?.sector_indices ?? [];
  const fiiRows = data?.fii_dii ?? [];

  const showAll = view === 'all';
  const showMovers = showAll || view === 'gainers' || view === 'losers' || view === 'active';
  const showMacro = showAll || view === 'sectors' || view === 'fii';

  return (
    <section className="home-panel home-market-section" aria-labelledby="home-nse-intel-title">
      <div className="home-panel-head">
        <div className="home-panel-title-row">
          <span className="home-panel-mark" aria-hidden />
          <h2 id="home-nse-intel-title" className="home-panel-title">
            NSE Market Pulse
          </h2>
          {data?.sources && data.sources.length > 0 && (
            <span className="home-mini-badge">{data.sources.join(' · ')}</span>
          )}
        </div>
        <div className="home-panel-actions">
          {breadth?.advances != null && breadth?.declines != null && (
            <span className="home-breadth-pill mono" title="NSE advance / decline breadth today">
              <span className="positive">▲ {breadth.advances}</span>
              <span className="muted">/</span>
              <span className="negative">▼ {breadth.declines}</span>
            </span>
          )}
          {data?.fetched_at && <span className="home-sync-note">{relativeTime(data.fetched_at)}</span>}
          <button
            type="button"
            className="home-icon-button"
            onClick={() => void load(true)}
            disabled={refreshing}
            title="Refresh NSE market pulse"
            aria-label="Refresh NSE market pulse"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 11a8 8 0 0 0-14.9-4M4 5v4h4M4 13a8 8 0 0 0 14.9 4M20 19v-4h-4" />
            </svg>
          </button>
        </div>
      </div>

      <div className="home-market-toolbar">
        <div className="tab-row" role="group" aria-label="Filter daily market listings">
          {(
            [
              ['all', 'All Today'],
              ['gainers', 'Top Gainers'],
              ['losers', 'Top Losers'],
              ['active', 'Most Active'],
              ['sectors', 'Sectors'],
              ['fii', 'FII / DII'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={view === key ? 'active small' : 'small'}
              onClick={() => setView(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <div className="home-market-lists-grid">
          {[0, 1, 2].map((card) => (
            <div className="home-market-subcard" key={card}>
              <span className="skeleton home-skeleton-line w-45" />
              <span className="skeleton home-skeleton-line w-90" />
              <span className="skeleton home-skeleton-line w-70" />
              <span className="skeleton home-skeleton-line w-90" />
            </div>
          ))}
        </div>
      ) : !data ? (
        <div className="home-empty compact">
          <strong>NSE Market Pulse unavailable</strong>
          <p>{error || 'The NSE intelligence feed timed out or could not be reached.'}</p>
          <button type="button" className="secondary small" onClick={() => void load(true)}>
            Retry
          </button>
        </div>
      ) : (
        <div className="home-market-body">
          {showMovers && (
            <div className={`home-market-lists-grid${showAll ? '' : ' single'}`}>
              {(showAll || view === 'gainers') && (
                <MoverGridCard title="Top Gainers · Today" rows={gainers} tone="positive" />
              )}
              {(showAll || view === 'losers') && (
                <MoverGridCard title="Top Losers · Today" rows={losers} tone="negative" />
              )}
              {(showAll || view === 'active') && (
                <MoverGridCard title="Most Active · Today" rows={mostActive} tone="neutral" />
              )}
            </div>
          )}

          {showMacro && (
            <div className={`home-market-macro-grid${showAll ? '' : ' single'}`}>
              {(showAll || view === 'sectors') && (
                <div className="home-market-subcard">
                  <div className="home-market-subhead">
                    <h3>Sector Performance · Today</h3>
                    <span className="home-mini-badge">NSE Sectors</span>
                  </div>
                  {sectors.length === 0 ? (
                    <p className="muted small">Sectoral indices unavailable right now.</p>
                  ) : (
                    <div className="home-sector-grid">
                      {sectors.slice(0, 6).map((idx) => (
                        <div className="home-sector-tile" key={idx.index}>
                          <span className="home-sector-name" title={idx.index}>{idx.index}</span>
                          <strong className="mono">{number(idx.last, 2)}</strong>
                          <span className={`mono ${changeClass(idx.change_pct)}`}>
                            {signedPercent(idx.change_pct, 2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {(showAll || view === 'fii') && (
                <div className="home-market-subcard">
                  <div className="home-market-subhead">
                    <h3>Institutional Flow · FII / DII</h3>
                    <span className="home-mini-badge">₹ Cr</span>
                  </div>
                  {fiiRows.length === 0 ? (
                    <p className="muted small">FII / DII institutional flow data unavailable right now.</p>
                  ) : (
                    <div className="home-fii-grid" role="table" aria-label="FII and DII daily flow">
                      <div className="home-fii-row head" role="row">
                        <span role="columnheader">Desk · Date</span>
                        <span role="columnheader" className="num">Buy</span>
                        <span role="columnheader" className="num">Sell</span>
                        <span role="columnheader" className="num">Net</span>
                      </div>
                      {fiiRows.slice(0, 4).map((row, i) => {
                        const cat = String(row.category ?? row.Category ?? 'Institution');
                        const dt = String(row.date ?? row.Date ?? '—');
                        const buy = Number(row.buyValue ?? row['Buy Value'] ?? 0);
                        const sell = Number(row.sellValue ?? row['Sell Value'] ?? 0);
                        const net = Number(row.netValue ?? row['Net Value'] ?? buy - sell);
                        return (
                          <div className="home-fii-row" role="row" key={`${cat}-${i}`}>
                            <div role="cell" className="home-fii-cat">
                              <strong>{cat}</strong>
                              <small className="mono">{dt}</small>
                            </div>
                            <span role="cell" className="num mono">{Number.isFinite(buy) ? number(buy, 1) : '—'}</span>
                            <span role="cell" className="num mono">{Number.isFinite(sell) ? number(sell, 1) : '—'}</span>
                            <span role="cell" className={`num mono ${changeClass(net)}`}>
                              {Number.isFinite(net) ? `${net > 0 ? '+' : ''}${number(net, 1)}` : '—'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
