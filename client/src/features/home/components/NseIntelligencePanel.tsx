import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api';
import { changeClass, money, number, signedPercent } from '../../../lib/format';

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

type PulseTab = 'gainers' | 'losers' | 'active' | 'sectors' | 'fii';

export default function NseIntelligencePanel() {
  const [data, setData] = useState<NseIntelligencePayload | null>(null);
  const [tab, setTab] = useState<PulseTab>('gainers');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const payload = await api.get<NseIntelligencePayload>(
        `/market/nse-intelligence${refresh ? '?refresh=true' : ''}`,
      );
      setData(payload);
    } catch {
      // Non-critical panel degrades silently when NSE upstream is unreachable.
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const breadth = data?.breadth;

  return (
    <section className="home-panel" aria-labelledby="home-nse-intel-title">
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
            <span className="muted small mono">
              <span className="positive">▲ {breadth.advances}</span> / <span className="negative">▼ {breadth.declines}</span>
            </span>
          )}
          <button
            type="button"
            className="home-icon-button"
            onClick={() => void load(true)}
            disabled={refreshing}
            title="Refresh NSE intelligence"
            aria-label="Refresh NSE intelligence"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 11a8 8 0 0 0-14.9-4M4 5v4h4M4 13a8 8 0 0 0 14.9 4M20 19v-4h-4" />
            </svg>
          </button>
        </div>
      </div>

      <div className="tab-row" style={{ marginBottom: 10 }}>
        {(
          [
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
            className={tab === key ? 'active small' : 'small'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && !data ? (
        <div className="home-skeleton-list">
          <div className="skeleton home-skeleton-line w-90" />
          <div className="skeleton home-skeleton-line w-70" />
        </div>
      ) : (
        <>
          {(tab === 'gainers' || tab === 'losers' || tab === 'active') && (() => {
            const rows =
              tab === 'gainers'
                ? data?.gainers ?? []
                : tab === 'losers'
                  ? data?.losers ?? []
                  : data?.most_active ?? [];
            if (rows.length === 0) {
              return <p className="muted small">NSE feed temporarily unavailable for this bucket.</p>;
            }
            return (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th className="num-col">LTP</th>
                      <th className="num-col">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 6).map((row) => (
                      <tr key={row.symbol}>
                        <td>
                          <Link to={`/charts/${encodeURIComponent(row.symbol)}`}>
                            <strong>{row.symbol}</strong>
                          </Link>
                        </td>
                        <td className="num-col mono">{row.ltp != null ? money(row.ltp) : '—'}</td>
                        <td className={`num-col mono ${changeClass(row.change_pct)}`}>
                          {row.change_pct != null ? signedPercent(row.change_pct, 2) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}

          {tab === 'sectors' && (
            (data?.sector_indices ?? []).length === 0 ? (
              <p className="muted small">Sectoral indices unavailable right now.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Index</th>
                      <th className="num-col">Level</th>
                      <th className="num-col">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.sector_indices ?? []).slice(0, 8).map((idx) => (
                      <tr key={idx.index}>
                        <td><strong>{idx.index}</strong></td>
                        <td className="num-col mono">{number(idx.last, 2)}</td>
                        <td className={`num-col mono ${changeClass(idx.change_pct)}`}>
                          {signedPercent(idx.change_pct, 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {tab === 'fii' && (
            (data?.fii_dii ?? []).length === 0 ? (
              <p className="muted small">FII / DII institutional flow data unavailable right now.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Date</th>
                      <th className="num-col">Buy ₹Cr</th>
                      <th className="num-col">Sell ₹Cr</th>
                      <th className="num-col">Net ₹Cr</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.fii_dii ?? []).slice(0, 4).map((row, i) => {
                      const cat = String(row.category ?? row.Category ?? 'Institution');
                      const dt = String(row.date ?? row.Date ?? '—');
                      const buy = Number(row.buyValue ?? row['Buy Value'] ?? 0);
                      const sell = Number(row.sellValue ?? row['Sell Value'] ?? 0);
                      const net = Number(row.netValue ?? row['Net Value'] ?? buy - sell);
                      return (
                        <tr key={`${cat}-${i}`}>
                          <td><strong>{cat}</strong></td>
                          <td className="mono">{dt}</td>
                          <td className="num-col mono">{Number.isFinite(buy) ? number(buy, 1) : '—'}</td>
                          <td className="num-col mono">{Number.isFinite(sell) ? number(sell, 1) : '—'}</td>
                          <td className={`num-col mono ${changeClass(net)}`}>
                            {Number.isFinite(net) ? `${net > 0 ? '+' : ''}${number(net, 1)}` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          )}
        </>
      )}
    </section>
  );
}
