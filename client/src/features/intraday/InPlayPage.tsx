import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PriceChart, { type PriceReferenceLine } from '../../components/PriceChart';
import StatGrid from '../../components/StatGrid';
import StockSearchInput from '../../components/StockSearchInput';
import { api } from '../../lib/api';
import { changeClass, compactNumber, formatDateTime, money, safeUrl, signedPercent } from '../../lib/format';
import type {
  DirectionalBias,
  StockInPlayResponse,
  StockInPlayStatus,
  WatchlistInPlayScanResponse,
} from '../../lib/types';

function statusClass(status: StockInPlayStatus): string {
  if (status === 'HIGH_CONVICTION') return 'positive';
  if (status === 'WATCHLIST') return 'warning';
  return 'neutral';
}

function biasClass(bias: DirectionalBias): string {
  if (bias === 'BULLISH') return 'positive';
  if (bias === 'BEARISH') return 'negative';
  if (bias === 'VOLATILE_TWO_WAY') return 'warning';
  return 'neutral';
}

function formatStatusLabel(value: string): string {
  return value.replace(/_/g, ' ');
}

export default function InPlayPage() {
  const { symbol: routeSymbol } = useParams();
  const navigate = useNavigate();

  const [input, setInput] = useState(routeSymbol?.toUpperCase() ?? 'HDFCBANK');
  const [refresh, setRefresh] = useState(false);
  const [sectorOverride, setSectorOverride] = useState('');
  const [newsOverride, setNewsOverride] = useState('');
  const [marketOverride, setMarketOverride] = useState('');
  const [macroOverride, setMacroOverride] = useState('');

  const [result, setResult] = useState<StockInPlayResponse | null>(null);
  const [scanResults, setScanResults] = useState<StockInPlayResponse[]>([]);
  const [scanErrors, setScanErrors] = useState<Array<{ symbol: string; error: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const analyzeSymbol = useCallback(
    async (
      sym: string,
      opts: { force?: boolean; custom?: boolean } = {},
    ) => {
      const clean = sym.trim().toUpperCase();
      if (!clean) return;
      setLoading(true);
      setError('');
      setCopied(false);
      try {
        const body: Record<string, unknown> = {
          refresh: opts.force ?? refresh,
        };
        if (opts.custom !== false) {
          if (sectorOverride.trim()) body.sector = sectorOverride.trim();
          if (newsOverride.trim()) body.news_feed = newsOverride.trim();
          if (marketOverride.trim()) body.market_data = marketOverride.trim();
          if (macroOverride.trim()) body.macro_context = macroOverride.trim();
        }
        const payload = await api.post<StockInPlayResponse>(
          `/intraday/stock-in-play/${encodeURIComponent(clean)}`,
          body,
        );
        setResult(payload);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Stock in Play analysis failed');
      } finally {
        setLoading(false);
      }
    },
    [refresh, sectorOverride, newsOverride, marketOverride, macroOverride],
  );

  useEffect(() => {
    const target = routeSymbol?.trim().toUpperCase();
    if (target) {
      setInput(target);
      void analyzeSymbol(target, { custom: false });
    }
  }, [routeSymbol]); // eslint-disable-line react-hooks/exhaustive-deps

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const target = input.trim().toUpperCase();
    if (!target) {
      setError('Enter an NSE/BSE ticker symbol.');
      return;
    }
    const hasOverrides = Boolean(
      sectorOverride.trim() || newsOverride.trim() || marketOverride.trim() || macroOverride.trim(),
    );
    if (!hasOverrides && routeSymbol?.toUpperCase() !== target) {
      navigate(`/in-play/${encodeURIComponent(target)}`);
      return;
    }
    void analyzeSymbol(target);
  }

  async function runWatchlistScan() {
    setScanning(true);
    setError('');
    try {
      const payload = await api.post<WatchlistInPlayScanResponse>('/intraday/watchlist-scan', {
        refresh,
      });
      const rows = payload.results ?? [];
      setScanResults(rows);
      setScanErrors(payload.errors ?? []);
      if (rows.length > 0) {
        setResult(rows[0]);
        setInput(rows[0].verdict.ticker);
      } else if ((payload.errors ?? []).length === 0) {
        setError('Your watchlist is empty. Add stocks on the Watchlist page or analyze a single ticker above.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Watchlist scan failed');
    } finally {
      setScanning(false);
    }
  }

  async function copyStrictJson() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(result.verdict, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const verdict = result?.verdict;
  const metrics = result?.metrics;
  const rvolText = metrics?.rvol != null ? `${metrics.rvol.toFixed(2)}x` : '—';

  const chartReferenceLines = useMemo<PriceReferenceLine[]>(() => {
    if (!metrics) return [];
    const lines: PriceReferenceLine[] = [];
    if (metrics.previous_close != null) {
      lines.push({ label: `Prev Close ${money(metrics.previous_close)}`, price: metrics.previous_close, color: '#64748b' });
    }
    if (metrics.opening_range_high != null) {
      lines.push({ label: `ORB High ${money(metrics.opening_range_high)}`, price: metrics.opening_range_high, color: '#059669' });
    }
    if (metrics.opening_range_low != null) {
      lines.push({ label: `ORB Low ${money(metrics.opening_range_low)}`, price: metrics.opening_range_low, color: '#dc2626' });
    }
    if (metrics.vwap != null) {
      lines.push({ label: `VWAP ${money(metrics.vwap)}`, price: metrics.vwap, color: '#2563eb' });
    }
    return lines;
  }, [metrics]);

  return (
    <div className="stack">
      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Institutional Intraday Desk</p>
            <h1>Stock in Play Catalyst Screener</h1>
            <p className="muted">
              Evaluates overnight news, corporate filings, RVOL (&gt; 2.0x), intraday gap/range expansion, and macro
              cues to surface actionable intraday setups.
            </p>
          </div>
          <div className="result-actions">
            <button
              type="button"
              className="secondary"
              disabled={scanning || loading}
              onClick={() => void runWatchlistScan()}
            >
              {scanning ? 'Scanning watchlist…' : 'Scan watchlist'}
            </button>
          </div>
        </div>

        <form className="research-form" onSubmit={onSubmit}>
          <label>
            Stock symbol
            <StockSearchInput
              value={input}
              onChange={setInput}
              onSelect={(item) => {
                setInput(item.symbol);
                navigate(`/in-play/${encodeURIComponent(item.symbol)}`);
              }}
              placeholder="Search NSE/BSE stock (e.g. HDFCBANK, TCS, RELIANCE)"
              required
            />
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} />
            Force fresh data
          </label>
          <button disabled={loading || scanning}>
            {loading ? 'Evaluating…' : 'Analyze Stock in Play'}
          </button>
        </form>

        <details className="inplay-overrides">
          <summary>Optional: supply custom overnight filings, pre-market data, or macro cues</summary>
          <div className="form-grid">
            <label>
              Sector override
              <input
                type="text"
                value={sectorOverride}
                onChange={(e) => setSectorOverride(e.target.value)}
                placeholder="Auto-detected if blank (e.g. Banking & Finance)"
              />
            </label>
            <label>
              Macro &amp; global cues
              <input
                type="text"
                value={macroOverride}
                onChange={(e) => setMacroOverride(e.target.value)}
                placeholder="Optional: e.g. RBI hold, Brent +2%, USD/INR 84.5"
              />
            </label>
            <label className="inplay-span">
              Overnight news / exchange filings
              <textarea
                rows={2}
                value={newsOverride}
                onChange={(e) => setNewsOverride(e.target.value)}
                placeholder="Leave blank to use live Google News RSS headlines, or paste filing/earnings text…"
              />
            </label>
            <label className="inplay-span">
              Pre-market / recent price &amp; volume notes
              <textarea
                rows={2}
                value={marketOverride}
                onChange={(e) => setMarketOverride(e.target.value)}
                placeholder="Optional: e.g. Pre-market gap +3.2%, block deal 1.4M shares…"
              />
            </label>
          </div>
        </details>

        {error && <p className="error">{error}</p>}
      </section>

      {scanResults.length > 0 && (
        <section className="card">
          <div className="section-head">
            <div>
              <h2>Watchlist Intraday Ranking</h2>
              <p className="muted">Sorted by conviction tier, relative volume (RVOL), and intraday move.</p>
            </div>
            <span className="badge-count static">{scanResults.length} scanned</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Ticker</th>
                  <th>Status</th>
                  <th>Catalyst</th>
                  <th>Bias</th>
                  <th>Price &amp; Day</th>
                  <th>Gap %</th>
                  <th>RVOL</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {scanResults.map((row) => {
                  const v = row.verdict;
                  const m = row.metrics;
                  const active = result?.verdict.ticker === v.ticker;
                  return (
                    <tr key={v.ticker} className={active ? 'inplay-selected-row' : ''}>
                      <td>
                        <strong>{v.ticker}</strong>
                        <small className="block muted">{row.sector}</small>
                      </td>
                      <td>
                        <span className={`inplay-pill ${statusClass(v.in_play_status)}`}>
                          {v.in_play_status}
                        </span>
                      </td>
                      <td>{v.catalyst_type}</td>
                      <td>
                        <span className={`inplay-pill ${biasClass(v.directional_bias)}`}>
                          {v.directional_bias}
                        </span>
                      </td>
                      <td>
                        <strong>{money(m.price)}</strong>{' '}
                        <span className={`small ${changeClass(m.change_pct)}`}>{signedPercent(m.change_pct)}</span>
                      </td>
                      <td className={changeClass(m.gap_pct)}>{signedPercent(m.gap_pct)}</td>
                      <td>
                        <strong className={m.rvol_abnormal ? 'positive' : ''}>
                          {m.rvol != null ? `${m.rvol.toFixed(2)}x` : '—'}
                        </strong>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="secondary small"
                          onClick={() => {
                            setResult(row);
                            setInput(v.ticker);
                          }}
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {scanErrors.length > 0 && (
            <p className="warn-inline">
              Skipped {scanErrors.map((item) => `${item.symbol} (${item.error})`).join('; ')}
            </p>
          )}
        </section>
      )}

      {loading && !result && (
        <section className="card">
          <p className="muted">Evaluating overnight catalysts, RVOL, and intraday levels for {input}…</p>
        </section>
      )}

      {result && verdict && metrics && (
        <>
          <section className="card result-header">
            <div>
              <p className="eyebrow">
                {result.sector} · {metrics.market_state ?? 'MARKET'}
              </p>
              <h1>
                {result.company_name ? `${result.company_name} ` : ''}
                <span className="muted">{verdict.ticker}</span>
              </h1>
              <div className="inplay-badges">
                <span className={`inplay-pill lg ${statusClass(verdict.in_play_status)}`}>
                  {verdict.in_play_status}
                </span>
                <span className="inplay-pill neutral">CATALYST: {verdict.catalyst_type}</span>
                <span className={`inplay-pill ${biasClass(verdict.directional_bias)}`}>
                  BIAS: {formatStatusLabel(verdict.directional_bias)}
                </span>
              </div>
              <p className="muted small">
                Provider: {result.meta?.provider ?? 'unknown'}
                {result.meta?.model ? ` (${result.meta.model})` : ''}
                {result.meta?.latency_ms != null ? ` · ${result.meta.latency_ms} ms` : ''}
                {result.meta?.generated_at_utc ? ` · ${formatDateTime(result.meta.generated_at_utc)}` : ''}
              </p>
            </div>
            <div className="result-actions">
              <Link className="button secondary" to={`/charts/${encodeURIComponent(verdict.ticker)}`}>
                Full Candlestick Desk
              </Link>
              <button type="button" className="secondary" onClick={() => void copyStrictJson()}>
                {copied ? 'Copied JSON' : 'Copy strict JSON'}
              </button>
            </div>
          </section>

          <StatGrid
            items={[
              {
                label: 'Last Price',
                value: money(metrics.price),
                hint: signedPercent(metrics.change_pct),
                className: changeClass(metrics.change_pct),
              },
              {
                label: 'Relative Volume (RVOL)',
                value: rvolText,
                hint: metrics.rvol_abnormal ? 'Abnormal RVOL (>= 2.0x)' : 'Normal (< 2.0x threshold)',
                className: metrics.rvol_abnormal ? 'positive' : 'neutral',
              },
              {
                label: 'Gap % (Open vs Prev)',
                value: signedPercent(metrics.gap_pct),
                hint: `Open ${money(metrics.day_open)}`,
                className: changeClass(metrics.gap_pct),
              },
              {
                label: 'Day Range %',
                value: metrics.day_range_pct != null ? `${metrics.day_range_pct.toFixed(2)}%` : '—',
                hint: `${money(metrics.day_low)} – ${money(metrics.day_high)}`,
              },
              {
                label: 'Opening Range (15m ORB)',
                value:
                  metrics.opening_range_low != null && metrics.opening_range_high != null
                    ? `${money(metrics.opening_range_low)} – ${money(metrics.opening_range_high)}`
                    : '—',
              },
              {
                label: 'Intraday VWAP',
                value: money(metrics.vwap),
              },
              {
                label: 'Volume / 20D Avg',
                value: `${compactNumber(metrics.volume)} / ${compactNumber(metrics.avg_volume_20d)}`,
              },
              {
                label: 'RSI-14',
                value: metrics.rsi14 != null ? metrics.rsi14.toFixed(1) : '—',
              },
            ]}
          />

          <PriceChart
            key={verdict.ticker}
            symbol={verdict.ticker}
            title={`${verdict.ticker} Intraday Candles & Key Levels`}
            height={380}
            defaultRange="1d"
            defaultInterval="5m"
            defaultEngine="tradingview"
            referenceLines={chartReferenceLines}
          />

          <div className="inplay-grid">
            <section className="card">
              <p className="eyebrow">Catalyst Summary</p>
              <h3>Why institutional desks care today</h3>
              <p>{verdict.catalyst_summary}</p>
            </section>
            <section className="card">
              <p className="eyebrow">Key Risk or Trap</p>
              <h3>Priced-in &amp; liquidity checks</h3>
              <p>{verdict.key_risk_or_trap}</p>
            </section>
            <section className="card">
              <p className="eyebrow">Intraday Execution Note</p>
              <h3>Open confirmation to watch</h3>
              <p>{verdict.intraday_execution_note}</p>
            </section>
          </div>

          <section className="card">
            <div className="section-head">
              <div>
                <h2>Strict JSON Output</h2>
                <p className="muted">Exact structured payload emitted by the Intraday Stock in Play analyst.</p>
              </div>
              <button type="button" className="secondary small" onClick={() => void copyStrictJson()}>
                {copied ? 'Copied' : 'Copy JSON'}
              </button>
            </div>
            <pre className="json-pre">{JSON.stringify(verdict, null, 2)}</pre>
          </section>

          <div className="two-col">
            <section className="card">
              <h2>Overnight News &amp; Filings Evidence</h2>
              {result.headlines.length === 0 ? (
                <p className="muted">No recent stock-specific RSS headlines returned ({result.news_status ?? 'none'}).</p>
              ) : (
                <ul className="event-list">
                  {result.headlines.slice(0, 8).map((item, idx) => {
                    const url = safeUrl(item.url);
                    return (
                      <li key={`${item.title}-${idx}`}>
                        <span className={`severity ${item.sentiment === 'negative' ? 'critical' : item.sentiment === 'positive' ? 'info' : 'warning'}`} />
                        <div>
                          <strong>{item.title}</strong>
                          <p className="muted small">
                            {item.publisher ?? 'News'}
                            {item.published_at ? ` · ${formatDateTime(item.published_at)}` : ''}
                            {url && (
                              <>
                                {' · '}
                                <a href={url} target="_blank" rel="noreferrer">
                                  Read ↗
                                </a>
                              </>
                            )}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="card">
              <h2>Macro &amp; Index Context</h2>
              <div className="inplay-macro-indices">
                {(result.macro_snapshot?.indices ?? []).map((idx) => (
                  <div key={idx.symbol} className="inplay-macro-chip">
                    <span>{idx.symbol}</span>
                    <strong>{idx.price != null ? idx.price.toLocaleString('en-IN') : '—'}</strong>
                    <small className={changeClass(idx.change_pct)}>{signedPercent(idx.change_pct)}</small>
                  </div>
                ))}
              </div>
              <ul className="event-list">
                {(result.macro_snapshot?.headlines ?? []).map((item, idx) => (
                  <li key={`${item.title}-${idx}`}>
                    <span className="severity info" />
                    <div>
                      <strong>{item.title}</strong>
                      <small className="block muted">
                        {item.section ?? 'Macro'} · {item.publisher ?? 'RSS'}
                      </small>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
