import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuotes } from '../hooks/useLiveQuotes';
import { apiGet } from '../lib/api';
import { compactNumber, money, number as formatNumber, relativeTime, signedPercent } from '../lib/format';
import {
  computeBollingerBands,
  computeEma,
  computeIntradayVwap,
  computeMacd,
  computeRsi,
  computeSma,
  mergeLiveQuoteIntoCandles,
  type OhlcvCandle,
} from '../lib/indicators';
import type { Quote } from '../lib/types';
import TradingViewChart, { toTradingViewSymbol, type TradingViewExchange } from './TradingViewChart';
import TradingViewLightweightChart, { type TradingViewLightweightHandle } from './TradingViewLightweightChart';
import { fetchTradingViewCandles } from '../lib/tradingViewCandles';

export type ChartRange = '1d' | '5d' | '1mo' | '3mo' | '6mo' | '1y';
export type ChartInterval = '1m' | '5m' | '15m' | '30m' | '1h' | '1d';
export type ChartType = 'candles' | 'area';
export type ChartEngine = 'tradingview' | 'tv-widget' | 'ohlcv';

export interface PriceReferenceLine {
  label: string;
  price: number;
  color?: string;
  dashed?: boolean;
}

export interface PriceChartProps {
  symbol: string;
  title?: string;
  height?: number;
  defaultRange?: ChartRange;
  defaultInterval?: ChartInterval;
  defaultChartType?: ChartType;
  defaultEngine?: ChartEngine;
  directTradingView?: boolean;
  liveStream?: boolean;
  externalQuote?: Quote | null;
  liveConnected?: boolean;
  referenceLines?: PriceReferenceLine[];
}

const RANGES: Array<{ key: ChartRange; label: string; defaultInterval: ChartInterval; intervals: ChartInterval[] }> = [
  { key: '1d', label: '1D', defaultInterval: '5m', intervals: ['1m', '5m', '15m', '30m'] },
  { key: '5d', label: '5D', defaultInterval: '15m', intervals: ['5m', '15m', '30m', '1h'] },
  { key: '1mo', label: '1M', defaultInterval: '1h', intervals: ['15m', '30m', '1h', '1d'] },
  { key: '3mo', label: '3M', defaultInterval: '1d', intervals: ['1h', '1d'] },
  { key: '6mo', label: '6M', defaultInterval: '1d', intervals: ['1d'] },
  { key: '1y', label: '1Y', defaultInterval: '1d', intervals: ['1d'] },
];

function formatCrosshairTime(iso: string, intraday: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  if (intraday) {
    return date.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return date.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function formatChartPrice(value: number | null | undefined, isIndex: boolean): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return isIndex ? formatNumber(value, 2) : money(value);
}

export default function PriceChart({
  symbol,
  title,
  height = 400,
  defaultRange = '1d',
  defaultInterval,
  defaultChartType = 'candles',
  defaultEngine = 'tradingview',
  directTradingView = false,
  liveStream = true,
  externalQuote = null,
  liveConnected,
  referenceLines = [],
}: PriceChartProps) {
  const initialMode: 'api' | 'widget' = defaultEngine === 'tv-widget' ? 'widget' : 'api';
  const [mode, setMode] = useState<'api' | 'widget'>(initialMode);
  const [tvExchange, setTvExchange] = useState<TradingViewExchange>('BSE');
  const [range, setRange] = useState<ChartRange>(defaultRange);
  const [interval, setIntervalState] = useState<ChartInterval>(
    defaultInterval ?? RANGES.find((r) => r.key === defaultRange)?.defaultInterval ?? '5m',
  );
  const [chartType, setChartType] = useState<ChartType>(defaultChartType);
  const [liveEnabled, setLiveEnabled] = useState(liveStream);
  const [showVolume, setShowVolume] = useState(true);
  const [showVwap, setShowVwap] = useState(true);
  const [showEma9, setShowEma9] = useState(false);
  const [showSma20, setShowSma20] = useState(true);
  const [showEma50, setShowEma50] = useState(false);
  const [showEma200, setShowEma200] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showRsi, setShowRsi] = useState(false);
  const [showMacd, setShowMacd] = useState(false);

  const [rawCandles, setRawCandles] = useState<OhlcvCandle[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState<Record<string, unknown> | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chartHandleRef = useRef<TradingViewLightweightHandle | null>(null);

  const isIndex = symbol.trim().startsWith('^');
  const rangeConfig = useMemo(() => RANGES.find((r) => r.key === range) ?? RANGES[0], [range]);
  const isIntraday = interval !== '1d';

  const { quotes: sseQuotes, connected: localSseConnected, lastAt: sseLastAt } = useLiveQuotes(
    symbol && mode === 'api' ? [symbol] : [],
    mode === 'api' && liveEnabled && !externalQuote,
    1500,
  );

  const activeQuote = externalQuote ?? sseQuotes[symbol.toUpperCase()] ?? sseQuotes[symbol] ?? null;
  const effectiveConnected = externalQuote ? Boolean(liveConnected) : localSseConnected;

  const loadCandles = useCallback(
    async (opts: { force?: boolean; silent?: boolean } = {}) => {
      if (!symbol || mode !== 'api') return;
      if (opts.silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const qs = new URLSearchParams({ interval, range });
        if (opts.force) qs.set('force', 'true');
        const payload = directTradingView
          ? await fetchTradingViewCandles(symbol, interval, range)
          : await apiGet<{ candles?: Array<Record<string, unknown>> } & Record<string, unknown>>(
              `/market/quotes/${encodeURIComponent(symbol)}/candles?${qs.toString()}`,
            );
        const clean: OhlcvCandle[] = [];
        for (const item of payload.candles ?? []) {
          const o = Number(item.o);
          const h = Number(item.h);
          const l = Number(item.l);
          const c = Number(item.c);
          if ([o, h, l, c].every(Number.isFinite) && Math.min(o, h, l, c) > 0) {
            const vNum = item.v == null ? null : Number(item.v);
            clean.push({
              t: String(item.t ?? ''),
              o,
              h,
              l,
              c,
              v: vNum != null && Number.isFinite(vNum) ? vNum : null,
            });
          }
        }
        setRawCandles(clean);
        setMeta(payload);
      } catch (e) {
        if (!opts.silent) {
          setError(e instanceof Error ? e.message : 'Failed to load candles');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [symbol, interval, range, mode, directTradingView],
  );

  useEffect(() => {
    if (mode === 'api') {
      void loadCandles();
    }
  }, [mode, loadCandles]);

  // Low-latency background candle refresh while live mode is active.
  useEffect(() => {
    if (mode !== 'api' || !liveEnabled || !symbol) return;
    const pollMs = interval === '1m' ? 5_000 : interval === '5m' || interval === '15m' ? 10_000 : 30_000;
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void loadCandles({ force: isIntraday, silent: true });
      }
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [mode, liveEnabled, symbol, interval, isIntraday, loadCandles]);

  const candles = useMemo(
    () => (liveEnabled ? mergeLiveQuoteIntoCandles(rawCandles, activeQuote) : rawCandles),
    [rawCandles, activeQuote, liveEnabled],
  );

  const ema9 = useMemo(() => (showEma9 ? computeEma(candles, 9) : []), [candles, showEma9]);
  const sma20 = useMemo(() => (showSma20 ? computeSma(candles, 20) : []), [candles, showSma20]);
  const ema50 = useMemo(() => (showEma50 ? computeEma(candles, 50) : []), [candles, showEma50]);
  const ema200 = useMemo(() => (showEma200 ? computeEma(candles, 200) : []), [candles, showEma200]);
  const bb = useMemo(
    () => (showBollinger ? computeBollingerBands(candles, 20, 2) : { upper: [], basis: [], lower: [] }),
    [candles, showBollinger],
  );
  const rsi = useMemo(() => (showRsi ? computeRsi(candles, 14) : []), [candles, showRsi]);
  const macd = useMemo(
    () => (showMacd ? computeMacd(candles, 12, 26, 9) : { macd: [], signal: [], histogram: [] }),
    [candles, showMacd],
  );
  const vwap = useMemo(
    () => (showVwap && isIntraday ? computeIntradayVwap(candles) : []),
    [candles, showVwap, isIntraday],
  );

  function handleRangeChange(nextRange: ChartRange) {
    setRange(nextRange);
    const cfg = RANGES.find((item) => item.key === nextRange);
    if (cfg && !cfg.intervals.includes(interval)) {
      setIntervalState(cfg.defaultInterval);
    }
  }

  const activeIdx =
    hoverIdx != null && hoverIdx >= 0 && hoverIdx < candles.length ? hoverIdx : candles.length - 1;
  const activeCandle = candles[activeIdx] ?? null;
  const candleUp = activeCandle ? activeCandle.c >= activeCandle.o : true;
  const barChangePct =
    activeCandle && activeCandle.o > 0 ? ((activeCandle.c - activeCandle.o) / activeCandle.o) * 100 : null;

  const tvFullUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(toTradingViewSymbol(symbol, tvExchange))}`;
  const delaySec = meta?.delay_seconds != null ? Number(meta.delay_seconds) : null;

  return (
    <section className="chart-card">
      <div className="chart-toolbar">
        <div className="chart-title-block">
          <div className="chart-title-row">
            <h3>{title ?? `${symbol} Live Chart`}</h3>
            <span className={`live-pill ${mode === 'widget' || (liveEnabled && effectiveConnected) ? 'on' : ''}`}>
              <span className="live-dot" aria-hidden />
              {mode === 'widget'
                ? 'TRADINGVIEW WIDGET'
                : liveEnabled
                  ? effectiveConnected
                    ? 'TRADINGVIEW LIVE'
                    : 'LIVE SYNC'
                  : 'PAUSED'}
            </span>
          </div>
          <p className="muted small">
            {mode === 'widget' ? (
              <>
                TradingView Embedded Widget ({toTradingViewSymbol(symbol, tvExchange)}) · IST ·{' '}
                Switch to TradingView API for zero-delay canvas rendering &amp; trade/ORB lines
              </>
            ) : (
              <>
                TradingView Lightweight Charts · {meta?.provider ? String(meta.provider) : 'TradingView Chart API'}
                {delaySec === 0
                  ? ' · real-time'
                  : delaySec && delaySec > 0
                    ? ` · ~${Math.round(delaySec / 60)}m exchange delay`
                    : ''}
                {sseLastAt
                  ? ` · tick ${relativeTime(sseLastAt)}`
                  : activeQuote?.as_of
                    ? ` · tick ${relativeTime(activeQuote.as_of)}`
                    : meta?.as_of
                      ? ` · synced ${relativeTime(String(meta.as_of))}`
                      : ''}
              </>
            )}
          </p>
        </div>

        <div className="chart-controls">
          <div className="segmented" role="group" aria-label="Chart engine">
            <button
              type="button"
              className={mode === 'api' ? 'active' : ''}
              onClick={() => setMode('api')}
            >
              TradingView API
            </button>
            <button
              type="button"
              className={mode === 'widget' ? 'active' : ''}
              onClick={() => setMode('widget')}
            >
              TV Pro Widget
            </button>
          </div>

          {mode === 'widget' ? (
            <>
              {!isIndex && (
                <div className="segmented" role="group" aria-label="TradingView exchange">
                  <button
                    type="button"
                    className={tvExchange === 'BSE' ? 'active' : ''}
                    onClick={() => setTvExchange('BSE')}
                    title="BSE embeds reliably in TradingView's widget"
                  >
                    BSE
                  </button>
                  <button
                    type="button"
                    className={tvExchange === 'NSE' ? 'active' : ''}
                    onClick={() => setTvExchange('NSE')}
                    title="Some NSE tickers restrict third-party iframe embeds"
                  >
                    NSE
                  </button>
                </div>
              )}
              <div className="segmented" role="group" aria-label="TradingView interval">
                {(['1m', '5m', '15m', '1h', '1d'] as const).map((iv) => (
                  <button
                    key={`tv-${iv}`}
                    type="button"
                    className={interval === iv ? 'active' : ''}
                    onClick={() => setIntervalState(iv)}
                  >
                    {iv}
                  </button>
                ))}
              </div>
              <a className="button secondary small" href={tvFullUrl} target="_blank" rel="noreferrer">
                TradingView ↗
              </a>
            </>
          ) : (
            <>
              <div className="segmented" role="group" aria-label="Chart style">
                <button
                  type="button"
                  className={chartType === 'candles' ? 'active' : ''}
                  onClick={() => setChartType('candles')}
                >
                  Candles
                </button>
                <button
                  type="button"
                  className={chartType === 'area' ? 'active' : ''}
                  onClick={() => setChartType('area')}
                >
                  Line
                </button>
              </div>

              <div className="segmented" role="group" aria-label="Chart range">
                {RANGES.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={range === item.key ? 'active' : ''}
                    onClick={() => handleRangeChange(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="segmented" role="group" aria-label="Candle interval">
                {rangeConfig.intervals.map((iv) => (
                  <button
                    key={iv}
                    type="button"
                    className={interval === iv ? 'active' : ''}
                    onClick={() => setIntervalState(iv)}
                  >
                    {iv}
                  </button>
                ))}
              </div>

              <div className="chart-action-btns">
                <button
                  type="button"
                  className={`secondary small ${liveEnabled ? 'btn-live-active' : ''}`}
                  onClick={() => setLiveEnabled((v) => !v)}
                  title="Toggle live quote ticking and instant chart updates"
                >
                  {liveEnabled ? 'Live On' : 'Live Off'}
                </button>
                <button
                  type="button"
                  className="secondary small"
                  disabled={refreshing || loading}
                  onClick={() => void loadCandles({ force: true, silent: rawCandles.length > 0 })}
                  title="Force refresh candles"
                >
                  {refreshing ? 'Syncing…' : '↻'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {mode === 'widget' ? (
        <div className="chart-wrap">
          <TradingViewChart
            symbol={symbol}
            exchange={tvExchange}
            interval={interval}
            height={Math.max(400, height)}
          />
        </div>
      ) : (
        <>
          <div className="chart-subbar">
            <div className="chart-overlays">
              <button
                type="button"
                className={`overlay-chip ${showVolume ? 'on' : ''}`}
                onClick={() => setShowVolume((v) => !v)}
              >
                Vol
              </button>
              {isIntraday && (
                <button
                  type="button"
                  className={`overlay-chip vwap ${showVwap ? 'on' : ''}`}
                  onClick={() => setShowVwap((v) => !v)}
                >
                  VWAP
                </button>
              )}
              <button
                type="button"
                className={`overlay-chip ema9 ${showEma9 ? 'on' : ''}`}
                onClick={() => setShowEma9((v) => !v)}
              >
                EMA 9
              </button>
              <button
                type="button"
                className={`overlay-chip sma20 ${showSma20 ? 'on' : ''}`}
                onClick={() => setShowSma20((v) => !v)}
              >
                SMA 20
              </button>
              <button
                type="button"
                className={`overlay-chip ema50 ${showEma50 ? 'on' : ''}`}
                onClick={() => setShowEma50((v) => !v)}
              >
                EMA 50
              </button>
              <button
                type="button"
                className={`overlay-chip ema200 ${showEma200 ? 'on' : ''}`}
                onClick={() => setShowEma200((v) => !v)}
              >
                EMA 200
              </button>
              <button
                type="button"
                className={`overlay-chip bb ${showBollinger ? 'on' : ''}`}
                onClick={() => setShowBollinger((v) => !v)}
              >
                BB (20,2)
              </button>
              <button
                type="button"
                className={`overlay-chip rsi ${showRsi ? 'on' : ''}`}
                onClick={() => setShowRsi((v) => !v)}
              >
                RSI (14)
              </button>
              <button
                type="button"
                className={`overlay-chip macd ${showMacd ? 'on' : ''}`}
                onClick={() => setShowMacd((v) => !v)}
              >
                MACD
              </button>
            </div>

            <div className="chart-zoom-controls">
              <button
                type="button"
                className="secondary small"
                onClick={() => chartHandleRef.current?.zoomIn()}
                title="Zoom in"
              >
                +
              </button>
              <button
                type="button"
                className="secondary small"
                onClick={() => chartHandleRef.current?.zoomOut()}
                title="Zoom out"
              >
                −
              </button>
              <button
                type="button"
                className="secondary small"
                onClick={() => chartHandleRef.current?.resetView()}
              >
                Reset
              </button>
              <button
                type="button"
                className="secondary small"
                onClick={() => chartHandleRef.current?.downloadScreenshot()}
                title="Download TradingView chart PNG snapshot"
              >
                📷 Snapshot
              </button>
            </div>
          </div>

          {activeCandle && (
            <div className="ohlc-hud">
              <span className="ohlc-time">{formatCrosshairTime(activeCandle.t, isIntraday)}</span>
              <span>
                O <strong>{formatChartPrice(activeCandle.o, isIndex)}</strong>
              </span>
              <span>
                H <strong>{formatChartPrice(activeCandle.h, isIndex)}</strong>
              </span>
              <span>
                L <strong>{formatChartPrice(activeCandle.l, isIndex)}</strong>
              </span>
              <span>
                C{' '}
                <strong className={candleUp ? 'positive' : 'negative'}>
                  {formatChartPrice(activeCandle.c, isIndex)}
                </strong>
              </span>
              {barChangePct != null && (
                <span className={candleUp ? 'positive' : 'negative'}>{signedPercent(barChangePct)}</span>
              )}
              {activeCandle.v != null && (
                <span>
                  Vol <strong>{compactNumber(activeCandle.v)}</strong>
                </span>
              )}
              {showVwap && isIntraday && vwap[activeIdx] != null && (
                <span className="hud-vwap">VWAP {formatChartPrice(vwap[activeIdx], isIndex)}</span>
              )}
              {showEma9 && ema9[activeIdx] != null && (
                <span className="hud-ema9">EMA9 {formatChartPrice(ema9[activeIdx], isIndex)}</span>
              )}
              {showSma20 && sma20[activeIdx] != null && (
                <span className="hud-sma20">SMA20 {formatChartPrice(sma20[activeIdx], isIndex)}</span>
              )}
              {showEma50 && ema50[activeIdx] != null && (
                <span className="hud-ema50">EMA50 {formatChartPrice(ema50[activeIdx], isIndex)}</span>
              )}
              {showEma200 && ema200[activeIdx] != null && (
                <span className="hud-ema200">EMA200 {formatChartPrice(ema200[activeIdx], isIndex)}</span>
              )}
              {showBollinger && bb.upper[activeIdx] != null && bb.lower[activeIdx] != null && (
                <span className="hud-bb">
                  BB {formatChartPrice(bb.lower[activeIdx], isIndex)}–{formatChartPrice(bb.upper[activeIdx], isIndex)}
                </span>
              )}
              {showRsi && rsi[activeIdx] != null && (
                <span className="hud-rsi">RSI14 {Number(rsi[activeIdx]).toFixed(1)}</span>
              )}
              {showMacd && macd.macd[activeIdx] != null && (
                <span className="hud-macd">
                  MACD {Number(macd.macd[activeIdx]).toFixed(2)}
                  {macd.signal[activeIdx] != null ? ` / Sig ${Number(macd.signal[activeIdx]).toFixed(2)}` : ''}
                </span>
              )}
            </div>
          )}

          {error && <p className="error">{error}</p>}
          {loading && rawCandles.length === 0 && <p className="muted">Loading {interval} candles…</p>}
          {!loading && !error && candles.length === 0 && (
            <p className="muted">No candles available for {symbol} on {range}/{interval}.</p>
          )}

          {candles.length > 0 && (
            <div className="chart-wrap">
              <TradingViewLightweightChart
                ref={chartHandleRef}
                symbol={symbol}
                candles={candles}
                chartType={chartType}
                height={height}
                isIntraday={isIntraday}
                isIndex={isIndex}
                showVolume={showVolume}
                showVwap={showVwap}
                showEma9={showEma9}
                showSma20={showSma20}
                showEma50={showEma50}
                showEma200={showEma200}
                showBollinger={showBollinger}
                showRsi={showRsi}
                showMacd={showMacd}
                vwap={vwap}
                ema9={ema9}
                sma20={sma20}
                ema50={ema50}
                ema200={ema200}
                bb={bb}
                rsi={rsi}
                macd={macd}
                referenceLines={referenceLines}
                onHoverIndex={setHoverIdx}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
