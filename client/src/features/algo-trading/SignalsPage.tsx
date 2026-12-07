import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { changeClass, formatTime, money, number, signedPercent } from '../../lib/format';

interface SmaSignalRow {
  rank: number;
  ticker: string;
  company: string;
  crossover_type: 'BULLISH' | 'BEARISH';
  crossover_date: string;
  close: number;
  crossover_price: number;
  sma_short: number;
  sma_long: number;
  spread_pct: number;
  day_change_pct: number;
  since_crossover_pct: number;
  bars_ago: number;
}

interface SmaScannerResponse {
  short_sma: number;
  long_sma: number;
  lookback_days: number;
  max_stocks: number;
  stocks_scanned: number;
  failed_symbols: number;
  bullish_count: number;
  bearish_count: number;
  total_signals: number;
  signals: SmaSignalRow[];
  scanned_at: string;
  provider?: string;
  disclaimer?: string;
}

export default function SignalsPage() {
  const [shortSma, setShortSma] = useState(6);
  const [longSma, setLongSma] = useState(30);
  const [lookbackDays, setLookbackDays] = useState(10);
  const [maxStocks, setMaxStocks] = useState(100);
  const [filterType, setFilterType] = useState<'ALL' | 'BULLISH' | 'BEARISH'>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SmaScannerResponse | null>(null);

  const runScan = useCallback(
    async (params: { shortSma: number; longSma: number; lookbackDays: number; maxStocks: number }) => {
      if (params.shortSma < 1 || params.shortSma >= params.longSma) {
        setError('Short SMA must be at least 1 and strictly less than Long SMA.');
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await api.post<SmaScannerResponse>('/algo-trading/signals/sma-scanner', params);
        setResult(res);
      } catch (err) {
        const message = err instanceof Error ? err.message.trim() : '';
        setError(
          message && message !== '[object Object]'
            ? message
            : 'Failed to scan Nifty 100 SMA crossovers.',
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void runScan({ shortSma: 6, longSma: 30, lookbackDays: 10, maxStocks: 100 });
  }, [runScan]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runScan({ shortSma, longSma, lookbackDays, maxStocks });
  };

  const applyPreset = (s: number, l: number) => {
    setShortSma(s);
    setLongSma(l);
    void runScan({ shortSma: s, longSma: l, lookbackDays, maxStocks });
  };

  const filteredSignals = useMemo(() => {
    const rows = result?.signals ?? [];
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (filterType !== 'ALL' && row.crossover_type !== filterType) return false;
      if (q && !row.ticker.toLowerCase().includes(q) && !row.company.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [result, filterType, search]);

  return (
    <div className="stack">
      <section className="algo-hero">
        <div>
          <p className="eyebrow">Technical Signal Scanner · NSE Nifty 100</p>
          <h1>Nifty 100 SMA Crossover Scanner</h1>
          <p>
            Scan Nifty 100 equities on daily closing bars to surface fresh bullish and bearish
            moving-average crossovers within your selected lookback window.
          </p>
        </div>
        <div className="algo-hero-badges">
          <span className="algo-mode-badge safe">
            SMA {result?.short_sma ?? shortSma} × SMA {result?.long_sma ?? longSma}
          </span>
          <div className="row-actions">
            <button
              type="button"
              className="secondary small-btn"
              disabled={loading}
              onClick={() => applyPreset(6, 30)}
            >
              6 / 30 Default
            </button>
            <button
              type="button"
              className="secondary small-btn"
              disabled={loading}
              onClick={() => applyPreset(9, 21)}
            >
              9 / 21 Momentum
            </button>
            <button
              type="button"
              className="secondary small-btn"
              disabled={loading}
              onClick={() => applyPreset(20, 50)}
            >
              20 / 50 Swing
            </button>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="section-head">
          <div>
            <h2>Strategy Controls</h2>
            <p className="muted small">
              Configure short and long simple moving averages, lookback window, and constituent coverage.
            </p>
          </div>
          {result?.scanned_at && (
            <span className="muted small">Last scan: {formatTime(result.scanned_at)}</span>
          )}
        </div>

        <form className="planner-grid" onSubmit={onSubmit}>
          <label>
            Short SMA
            <input
              type="number"
              min={1}
              max={100}
              value={shortSma}
              onChange={(e) => setShortSma(Math.max(1, Number(e.target.value) || 6))}
            />
          </label>
          <label>
            Long SMA
            <input
              type="number"
              min={2}
              max={200}
              value={longSma}
              onChange={(e) => setLongSma(Math.max(2, Number(e.target.value) || 30))}
            />
          </label>
          <label>
            Lookback Days
            <input
              type="number"
              min={1}
              max={90}
              value={lookbackDays}
              onChange={(e) => setLookbackDays(Math.max(1, Math.min(90, Number(e.target.value) || 10)))}
            />
          </label>
          <label>
            Max Stocks
            <input
              type="number"
              min={1}
              max={100}
              value={maxStocks}
              onChange={(e) => setMaxStocks(Math.max(1, Math.min(100, Number(e.target.value) || 100)))}
            />
          </label>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button type="submit" disabled={loading} style={{ width: '100%' }}>
              {loading ? 'Scanning Nifty 100…' : 'Generate Signals'}
            </button>
          </div>
        </form>

        {error && <p className="error" style={{ marginTop: 12 }}>{error}</p>}
      </section>

      <div className="algo-kpi-grid">
        <div className="planner-metric">
          <small>Stocks Scanned</small>
          <strong>{result ? result.stocks_scanned : '—'}</strong>
          <span className="muted small">of {result?.max_stocks ?? maxStocks} NSE constituents</span>
        </div>
        <div className="planner-metric glass-green">
          <small>Bullish Signals</small>
          <strong className="positive">{result ? result.bullish_count : '—'}</strong>
          <span className="muted small">Short SMA crossed above Long SMA</span>
        </div>
        <div className="planner-metric glass-red">
          <small>Bearish Signals</small>
          <strong className="negative">{result ? result.bearish_count : '—'}</strong>
          <span className="muted small">Short SMA crossed below Long SMA</span>
        </div>
        <div className="planner-metric">
          <small>Total Signals</small>
          <strong>{result ? result.total_signals : '—'}</strong>
          <span className="muted small">Within {result?.lookback_days ?? lookbackDays} trading bars</span>
        </div>
      </div>

      <section className="card">
        <div className="section-head">
          <div>
            <h2>Crossover Signals ({filteredSignals.length})</h2>
            <p className="muted small">
              {result?.provider ?? 'NSE daily closing candles'} · Sorted by latest crossover date and SMA spread.
            </p>
          </div>
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <input
              type="search"
              placeholder="Filter ticker or company…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: 200 }}
            />
            {(['ALL', 'BULLISH', 'BEARISH'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                className={filterType === kind ? 'small-btn' : 'secondary small-btn'}
                onClick={() => setFilterType(kind)}
              >
                {kind}
              </button>
            ))}
          </div>
        </div>

        {loading && !result ? (
          <div className="stack">
            <div className="skeleton" />
            <div className="skeleton" />
            <div className="skeleton" />
          </div>
        ) : filteredSignals.length === 0 ? (
          <div className="empty-state">
            <h3>No crossover signals matched</h3>
            <p className="muted">
              Try increasing Lookback Days or adjusting Short / Long SMA periods and click Generate Signals.
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Ticker</th>
                  <th>Company</th>
                  <th>Crossover Type</th>
                  <th>Crossover Date</th>
                  <th className="num-col">Close</th>
                  <th className="num-col">SMA {result?.short_sma ?? shortSma}</th>
                  <th className="num-col">SMA {result?.long_sma ?? longSma}</th>
                  <th className="num-col">Day %</th>
                  <th className="num-col">Since Cross</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredSignals.map((sig) => (
                  <tr key={sig.ticker}>
                    <td className="mono">{sig.rank}</td>
                    <td>
                      <strong>{sig.ticker}</strong>
                    </td>
                    <td>{sig.company}</td>
                    <td>
                      <span
                        className={`algo-status-pill ${sig.crossover_type === 'BULLISH' ? 'bullish' : 'bearish'}`}
                      >
                        {sig.crossover_type === 'BULLISH' ? '▲ BULLISH' : '▼ BEARISH'}
                      </span>
                    </td>
                    <td className="mono">
                      {sig.crossover_date}
                      <span className="muted small"> ({sig.bars_ago}d ago)</span>
                    </td>
                    <td className="num-col mono">{money(sig.close)}</td>
                    <td className="num-col mono" style={{ color: '#00D68F' }}>
                      {number(sig.sma_short, 2)}
                    </td>
                    <td className="num-col mono" style={{ color: '#F5B942' }}>
                      {number(sig.sma_long, 2)}
                    </td>
                    <td className={`num-col mono ${changeClass(sig.day_change_pct)}`}>
                      {signedPercent(sig.day_change_pct, 2)}
                    </td>
                    <td className={`num-col mono ${changeClass(sig.since_crossover_pct)}`}>
                      {signedPercent(sig.since_crossover_pct, 2)}
                    </td>
                    <td>
                      <div className="row-actions">
                        <Link className="btn-link secondary" to={`/charts/${encodeURIComponent(sig.ticker)}`}>
                          Chart
                        </Link>
                        <Link
                          className="btn-link"
                          to={`/algo-trading/strategy-builder?symbol=${encodeURIComponent(sig.ticker)}`}
                        >
                          Strategy
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {result?.disclaimer && <p className="disclaimer">{result.disclaimer}</p>}
      </section>
    </div>
  );
}
