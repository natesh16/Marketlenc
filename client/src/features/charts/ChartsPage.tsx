import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PriceChart, { type PriceReferenceLine } from '../../components/PriceChart';
import StatGrid from '../../components/StatGrid';
import StockSearchInput from '../../components/StockSearchInput';
import type { TradingViewExchange } from '../../components/TradingViewChart';
import {
  TradingViewFinancialsWidget,
  TradingViewIndiaScreenerWidget,
  TradingViewProfileWidget,
  TradingViewSymbolInfoWidget,
  TradingViewTechnicalAnalysisWidget,
} from '../../components/TradingViewToolWidgets';
import { useLiveQuotes } from '../../hooks/useLiveQuotes';
import { api } from '../../lib/api';
import { changeClass, compactNumber, money, number as formatNumber, relativeTime, signedPercent } from '../../lib/format';
import type { WatchlistItem } from '../../lib/types';

const INDEX_SHORTCUTS = [
  { label: 'NIFTY 50', symbol: '^NSEI' },
  { label: 'SENSEX', symbol: '^BSESN' },
  { label: 'NIFTY BANK', symbol: '^NSEBANK' },
  { label: 'NIFTY IT', symbol: '^CNXIT' },
  { label: 'INDIA VIX', symbol: '^INDIAVIX' },
];

const BENCHMARK_SHORTCUTS = ['RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'SBIN', 'ITC'];

function formatDisplayPrice(val: number | null | undefined, isIndex: boolean): string {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return isIndex ? formatNumber(val, 2) : money(val);
}

export default function ChartsPage() {
  const { symbol: routeSymbol } = useParams();
  const navigate = useNavigate();

  const activeSymbol = (routeSymbol ? decodeURIComponent(routeSymbol) : '^NSEI').trim().toUpperCase();
  const isIndex = activeSymbol.startsWith('^');

  const [searchValue, setSearchValue] = useState(isIndex ? '' : activeSymbol);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [tvToolTab, setTvToolTab] = useState<'technicals' | 'financials' | 'screener'>('technicals');
  const [tvToolExchange, setTvToolExchange] = useState<TradingViewExchange>('BSE');

  // Risk/Reward & Position Size Calculator state
  const [side, setSide] = useState<'LONG' | 'SHORT'>('LONG');
  const [capital, setCapital] = useState('100000');
  const [riskPct, setRiskPct] = useState('1');
  const [entryInput, setEntryInput] = useState('');
  const [stopInput, setStopInput] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [plotLevels, setPlotLevels] = useState(true);

  const { quotes, connected, lastAt } = useLiveQuotes([activeSymbol], true, 1500);
  const quote = quotes[activeSymbol] ?? null;

  useEffect(() => {
    setSearchValue(isIndex ? '' : activeSymbol);
    setEntryInput('');
    setStopInput('');
    setTargetInput('');
  }, [activeSymbol, isIndex]);

  useEffect(() => {
    let alive = true;
    api
      .get<{ items: WatchlistItem[] }>('/watchlist')
      .then((res) => {
        if (alive) setWatchlist(res.items ?? []);
      })
      .catch(() => {
        // Non-critical if user has no watchlist yet.
      });
    return () => {
      alive = false;
    };
  }, []);

  function selectSymbol(sym: string) {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    navigate(`/charts/${encodeURIComponent(clean)}`);
  }

  function fillFromLtp() {
    const ltp = Number(quote?.price);
    if (!Number.isFinite(ltp) || ltp <= 0) return;
    const stopMult = side === 'LONG' ? 0.985 : 1.015;
    const targetMult = side === 'LONG' ? 1.03 : 0.97;
    setEntryInput(ltp.toFixed(2));
    setStopInput((ltp * stopMult).toFixed(2));
    setTargetInput((ltp * targetMult).toFixed(2));
  }

  const plan = useMemo(() => {
    const cap = Number(capital);
    const rPct = Number(riskPct);
    const entry = Number(entryInput);
    const stop = Number(stopInput);
    const target = Number(targetInput);
    if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(stop) || stop <= 0) {
      return null;
    }
    const riskPerShare = side === 'LONG' ? entry - stop : stop - entry;
    const rewardPerShare = Number.isFinite(target) && target > 0
      ? (side === 'LONG' ? target - entry : entry - target)
      : null;
    if (riskPerShare <= 0) {
      return { invalidReason: side === 'LONG' ? 'Stop loss must be below entry for a Long trade.' : 'Stop loss must be above entry for a Short trade.' };
    }
    const maxRiskRs = Number.isFinite(cap) && cap > 0 && Number.isFinite(rPct) && rPct > 0
      ? (cap * rPct) / 100
      : null;
    const qty = maxRiskRs != null ? Math.floor(maxRiskRs / riskPerShare) : null;
    const positionValue = qty != null ? qty * entry : null;
    const rrRatio = rewardPerShare != null && rewardPerShare > 0 ? rewardPerShare / riskPerShare : null;
    const expectedProfit = qty != null && rewardPerShare != null && rewardPerShare > 0 ? qty * rewardPerShare : null;
    const stopPct = (riskPerShare / entry) * 100;

    return {
      invalidReason: null,
      entry,
      stop,
      target: Number.isFinite(target) && target > 0 ? target : null,
      riskPerShare,
      rewardPerShare,
      rrRatio,
      qty,
      positionValue,
      maxRiskRs,
      expectedProfit,
      stopPct,
    };
  }, [side, capital, riskPct, entryInput, stopInput, targetInput]);

  const referenceLines = useMemo<PriceReferenceLine[]>(() => {
    const lines: PriceReferenceLine[] = [];
    if (quote?.previous_close != null && Number.isFinite(Number(quote.previous_close))) {
      lines.push({
        label: `Prev Close ${formatDisplayPrice(quote.previous_close, isIndex)}`,
        price: Number(quote.previous_close),
        color: '#64748b',
      });
    }
    if (plotLevels && plan && !plan.invalidReason && plan.entry != null && plan.stop != null) {
      lines.push({ label: `Entry ${formatDisplayPrice(plan.entry, isIndex)}`, price: plan.entry, color: '#2563eb' });
      lines.push({ label: `Stop ${formatDisplayPrice(plan.stop, isIndex)}`, price: plan.stop, color: '#dc2626' });
      if (plan.target != null) {
        lines.push({ label: `Target ${formatDisplayPrice(plan.target, isIndex)}`, price: plan.target, color: '#059669' });
      }
    }
    return lines;
  }, [quote?.previous_close, isIndex, plotLevels, plan]);

  const indexLabel = INDEX_SHORTCUTS.find((i) => i.symbol === activeSymbol)?.label;

  return (
    <div className="stack">
      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Live Candlestick Desk</p>
            <h1>
              {indexLabel ? `${indexLabel} ` : ''}
              <span className="symbol-chip">{activeSymbol}</span>{' '}
              {quote?.price != null && (
                <span className={changeClass(quote.change_pct)}>
                  {formatDisplayPrice(quote.price, isIndex)}{' '}
                  <small>{signedPercent(quote.change_pct)}</small>
                </span>
              )}
            </h1>
            <p className="muted small">
              {connected ? 'SSE live stream active' : 'Auto-polling'}
              {lastAt ? ` · updated ${relativeTime(lastAt)}` : ''}
              {quote?.market_state ? ` · ${quote.market_state}` : ''}
            </p>
          </div>
          <div className="result-actions">
            {!isIndex && (
              <>
                <Link className="button secondary small" to={`/in-play/${encodeURIComponent(activeSymbol)}`}>
                  In Play
                </Link>
                <Link className="button secondary small" to={`/fundamental/${encodeURIComponent(activeSymbol)}`}>
                  Fundamentals
                </Link>
                <Link className="button small" to={`/research/${encodeURIComponent(activeSymbol)}`}>
                  AI Research
                </Link>
              </>
            )}
          </div>
        </div>

        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (searchValue.trim()) selectSymbol(searchValue);
          }}
        >
          <StockSearchInput
            value={searchValue}
            onChange={setSearchValue}
            onSelect={(item) => selectSymbol(item.symbol)}
            placeholder="Switch stock chart (e.g. RELIANCE, TCS, HDFCBANK)"
            ariaLabel="Chart symbol search"
            watchlistSymbols={watchlist.map((item) => item.symbol)}
          />
          <button type="submit" disabled={!searchValue.trim()}>
            Load chart
          </button>
        </form>

        <div className="chart-shortcuts">
          <span className="muted small">Indices:</span>
          {INDEX_SHORTCUTS.map((idx) => (
            <button
              key={idx.symbol}
              type="button"
              className={`chip ${activeSymbol === idx.symbol ? 'active' : ''}`}
              onClick={() => selectSymbol(idx.symbol)}
            >
              {idx.label}
            </button>
          ))}
          <span className="muted small">Watchlist / Benchmarks:</span>
          {(watchlist.length > 0 ? watchlist.map((w) => w.symbol) : BENCHMARK_SHORTCUTS).map((sym) => (
            <button
              key={sym}
              type="button"
              className={`chip ${activeSymbol === sym ? 'active' : ''}`}
              onClick={() => selectSymbol(sym)}
            >
              {sym}
            </button>
          ))}
        </div>
      </section>

      <StatGrid
        items={[
          {
            label: 'Last Price',
            value: formatDisplayPrice(quote?.price, isIndex),
            hint: signedPercent(quote?.change_pct),
            className: changeClass(quote?.change_pct),
          },
          {
            label: 'Day Range',
            value:
              quote?.day_low != null && quote?.day_high != null
                ? `${formatDisplayPrice(quote.day_low, isIndex)} – ${formatDisplayPrice(quote.day_high, isIndex)}`
                : '—',
            hint: quote?.day_open != null ? `Open ${formatDisplayPrice(quote.day_open, isIndex)}` : undefined,
          },
          {
            label: 'Prev Close',
            value: formatDisplayPrice(quote?.previous_close, isIndex),
          },
          {
            label: 'Volume',
            value: compactNumber(quote?.volume),
            hint: quote?.avg_volume_20d ? `20D Avg ${compactNumber(quote.avg_volume_20d)}` : undefined,
          },
          {
            label: 'RSI-14',
            value: quote?.rsi14 != null ? Number(quote.rsi14).toFixed(1) : '—',
          },
          {
            label: 'MA20 / MA50',
            value: `${formatDisplayPrice(quote?.ma20, isIndex)} / ${formatDisplayPrice(quote?.ma50, isIndex)}`,
          },
        ]}
      />

      <PriceChart
        key={activeSymbol}
        symbol={activeSymbol}
        title={`${indexLabel ?? activeSymbol} Live Candlestick Chart`}
        height={460}
        defaultRange="1d"
        defaultInterval="5m"
        defaultEngine="tradingview"
        externalQuote={quote}
        liveConnected={connected}
        referenceLines={referenceLines}
      />

      {!isIndex && (
        <section className="card">
          <div className="section-head">
            <div>
              <p className="eyebrow">Trading Practice Toolkit</p>
              <h2>Position Size &amp; Risk-Reward Planner</h2>
              <p className="muted">
                Deterministic pre-trade sizing calculator. Plot Entry, Stop Loss, and Target directly on the candles above.
              </p>
            </div>
            <div className="chart-action-btns">
              <div className="segmented" role="group" aria-label="Trade direction">
                <button
                  type="button"
                  className={side === 'LONG' ? 'active' : ''}
                  onClick={() => setSide('LONG')}
                >
                  Long
                </button>
                <button
                  type="button"
                  className={side === 'SHORT' ? 'active' : ''}
                  onClick={() => setSide('SHORT')}
                >
                  Short
                </button>
              </div>
              <button
                type="button"
                className="secondary small"
                disabled={quote?.price == null}
                onClick={fillFromLtp}
              >
                Use LTP
              </button>
              <label className="checkbox small" title="Plots Entry, Stop, and Target lines directly on the TradingView API chart">
                <input type="checkbox" checked={plotLevels} onChange={(e) => setPlotLevels(e.target.checked)} />
                Plot on TradingView chart
              </label>
            </div>
          </div>

          <div className="planner-grid">
            <label>
              Account Capital (₹)
              <input
                type="number"
                min="0"
                step="1000"
                value={capital}
                onChange={(e) => setCapital(e.target.value)}
              />
            </label>
            <label>
              Risk per Trade (%)
              <input
                type="number"
                min="0.1"
                max="10"
                step="0.25"
                value={riskPct}
                onChange={(e) => setRiskPct(e.target.value)}
              />
            </label>
            <label>
              Entry Price (₹)
              <input
                type="number"
                min="0"
                step="0.05"
                value={entryInput}
                onChange={(e) => setEntryInput(e.target.value)}
                placeholder={quote?.price != null ? String(quote.price) : 'e.g. 1250'}
              />
            </label>
            <label>
              Stop Loss (₹)
              <input
                type="number"
                min="0"
                step="0.05"
                value={stopInput}
                onChange={(e) => setStopInput(e.target.value)}
                placeholder="e.g. 1230"
              />
            </label>
            <label>
              Target Price (₹)
              <input
                type="number"
                min="0"
                step="0.05"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder="e.g. 1295"
              />
            </label>
          </div>

          {plan?.invalidReason && <p className="warn-inline">{plan.invalidReason}</p>}

          {plan && !plan.invalidReason && (
            <div className="planner-results">
              <div className="planner-metric">
                <small>Risk : Reward</small>
                <strong
                  className={
                    plan.rrRatio == null
                      ? ''
                      : plan.rrRatio >= 2
                        ? 'positive'
                        : plan.rrRatio >= 1
                          ? 'warning'
                          : 'negative'
                  }
                >
                  {plan.rrRatio != null ? `1 : ${plan.rrRatio.toFixed(2)}` : 'Set target'}
                </strong>
              </div>
              <div className="planner-metric">
                <small>Position Size</small>
                <strong>{plan.qty != null ? `${plan.qty} shares` : '—'}</strong>
              </div>
              <div className="planner-metric">
                <small>Capital Required</small>
                <strong>{plan.positionValue != null ? money(plan.positionValue) : '—'}</strong>
              </div>
              <div className="planner-metric">
                <small>Stop Distance</small>
                <strong className="negative">
                  {money(plan.riskPerShare)} ({plan.stopPct?.toFixed(2)}%)
                </strong>
              </div>
              <div className="planner-metric">
                <small>Max Risk</small>
                <strong className="negative">{plan.maxRiskRs != null ? money(plan.maxRiskRs) : '—'}</strong>
              </div>
              <div className="planner-metric">
                <small>Expected Profit</small>
                <strong className={plan.expectedProfit == null ? 'neutral' : plan.expectedProfit >= 0 ? 'positive' : 'negative'}>
                  {plan.expectedProfit != null ? money(plan.expectedProfit) : '—'}
                </strong>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">TradingView Tool Suite</p>
            <h2>Technicals, Financials &amp; India Market Screener</h2>
            <p className="muted">
              Official TradingView Technical Analysis gauges, Symbol Info, Financials, Company Profile, and NSE/BSE Screener.
            </p>
          </div>
          <div className="chart-action-btns">
            {!isIndex && (
              <div className="segmented" role="group" aria-label="TradingView widget exchange">
                <button
                  type="button"
                  className={tvToolExchange === 'BSE' ? 'active' : ''}
                  onClick={() => setTvToolExchange('BSE')}
                >
                  BSE
                </button>
                <button
                  type="button"
                  className={tvToolExchange === 'NSE' ? 'active' : ''}
                  onClick={() => setTvToolExchange('NSE')}
                >
                  NSE
                </button>
              </div>
            )}
            <div className="segmented" role="group" aria-label="TradingView tool views">
              <button
                type="button"
                className={tvToolTab === 'technicals' ? 'active' : ''}
                onClick={() => setTvToolTab('technicals')}
              >
                Technical Gauge
              </button>
              <button
                type="button"
                className={tvToolTab === 'financials' ? 'active' : ''}
                onClick={() => setTvToolTab('financials')}
              >
                Financials &amp; Profile
              </button>
              <button
                type="button"
                className={tvToolTab === 'screener' ? 'active' : ''}
                onClick={() => setTvToolTab('screener')}
              >
                India Screener
              </button>
            </div>
          </div>
        </div>

        {tvToolTab === 'technicals' && (
          <div className="tv-tools-grid">
            <div className="tv-tool-panel">
              <TradingViewSymbolInfoWidget symbol={activeSymbol} exchange={tvToolExchange} height={200} />
              <TradingViewProfileWidget symbol={activeSymbol} exchange={tvToolExchange} height={280} />
            </div>
            <div className="tv-tool-panel">
              <TradingViewTechnicalAnalysisWidget symbol={activeSymbol} exchange={tvToolExchange} interval="5m" height={490} />
            </div>
          </div>
        )}

        {tvToolTab === 'financials' && (
          <div className="tv-tools-grid">
            <div className="tv-tool-panel">
              <TradingViewFinancialsWidget symbol={activeSymbol} exchange={tvToolExchange} height={500} />
            </div>
            <div className="tv-tool-panel">
              <TradingViewProfileWidget symbol={activeSymbol} exchange={tvToolExchange} height={500} />
            </div>
          </div>
        )}

        {tvToolTab === 'screener' && (
          <div className="chart-wrap">
            <TradingViewIndiaScreenerWidget height={520} />
          </div>
        )}
      </section>
    </div>
  );
}
