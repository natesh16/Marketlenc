import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuotes } from '../hooks/useLiveQuotes';
import { apiGet } from '../lib/api';
import { compactNumber, money, number as formatNumber, relativeTime, signedPercent } from '../lib/format';
import {
  computeEma,
  computeIntradayVwap,
  computeSma,
  mergeLiveQuoteIntoCandles,
  type OhlcvCandle,
} from '../lib/indicators';
import type { Quote } from '../lib/types';
import TradingViewChart, { toTradingViewSymbol, type TradingViewExchange } from './TradingViewChart';

export type ChartRange = '1d' | '5d' | '1mo' | '3mo' | '6mo' | '1y';
export type ChartInterval = '1m' | '5m' | '15m' | '30m' | '1h' | '1d';
export type ChartType = 'candles' | 'area';
export type ChartEngine = 'tradingview' | 'ohlcv';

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

const DEFAULT_VISIBLE_BARS = 90;
const MIN_VISIBLE_BARS = 14;

function formatAxisTime(iso: string, intraday: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  if (intraday) {
    return date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function formatCrosshairTime(iso: string, intraday: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  if (intraday) {
    return date.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
}

function formatChartPrice(value: number | null | undefined, isIndex: boolean): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return isIndex ? formatNumber(value, 2) : money(value);
}

function buildLinePath(
  values: Array<number | null>,
  startIdx: number,
  endIdx: number,
  xForSlot: (slot: number) => number,
  yForPrice: (price: number) => number,
): string {
  let d = '';
  let penDown = false;
  for (let i = startIdx; i < endIdx; i++) {
    const val = values[i];
    if (val == null || !Number.isFinite(val)) {
      penDown = false;
      continue;
    }
    const x = xForSlot(i - startIdx);
    const y = yForPrice(val);
    d += `${penDown ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)} `;
    penDown = true;
  }
  return d;
}

export default function PriceChart({
  symbol,
  title,
  height = 380,
  defaultRange = '1d',
  defaultInterval,
  defaultChartType = 'candles',
  defaultEngine = 'tradingview',
  liveStream = true,
  externalQuote = null,
  liveConnected,
  referenceLines = [],
}: PriceChartProps) {
  const [engine, setEngine] = useState<ChartEngine>(defaultEngine);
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

  const [rawCandles, setRawCandles] = useState<OhlcvCandle[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState<Record<string, unknown> | null>(null);

  const [viewEnd, setViewEnd] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(DEFAULT_VISIBLE_BARS);
  const [hoverSlot, setHoverSlot] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);

  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(720);
  const dragRef = useRef<{ active: boolean; startX: number; startEnd: number } | null>(null);

  const isIndex = symbol.trim().startsWith('^');
  const rangeConfig = useMemo(() => RANGES.find((r) => r.key === range) ?? RANGES[0], [range]);
  const isIntraday = interval !== '1d';

  const { quotes: sseQuotes, connected: localSseConnected, lastAt: sseLastAt } = useLiveQuotes(
    symbol && engine === 'ohlcv' ? [symbol] : [],
    engine === 'ohlcv' && liveEnabled && !externalQuote,
    5000,
  );

  const activeQuote = externalQuote ?? sseQuotes[symbol.toUpperCase()] ?? sseQuotes[symbol] ?? null;
  const effectiveConnected = externalQuote ? Boolean(liveConnected) : localSseConnected;

  const loadCandles = useCallback(
    async (opts: { force?: boolean; silent?: boolean } = {}) => {
      if (!symbol || engine !== 'ohlcv') return;
      if (opts.silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const qs = new URLSearchParams({ interval, range });
        if (opts.force) qs.set('force', 'true');
        const payload = await apiGet<{ candles?: Array<Record<string, unknown>> } & Record<string, unknown>>(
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
        if (!opts.silent) {
          setViewEnd(null);
          setVisibleCount(DEFAULT_VISIBLE_BARS);
        }
      } catch (e) {
        if (!opts.silent) {
          setError(e instanceof Error ? e.message : 'Failed to load candles');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [symbol, interval, range, engine],
  );

  useEffect(() => {
    if (engine === 'ohlcv') {
      void loadCandles();
    }
  }, [engine, loadCandles]);

  // Periodic forced candle refresh while live mode is enabled on MarketLens OHLCV mode.
  useEffect(() => {
    if (engine !== 'ohlcv' || !liveEnabled || !symbol) return;
    const pollMs = interval === '1m' ? 15_000 : interval === '5m' || interval === '15m' ? 30_000 : 60_000;
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void loadCandles({ force: isIntraday, silent: true });
      }
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [engine, liveEnabled, symbol, interval, isIntraday, loadCandles]);

  const candles = useMemo(
    () => (liveEnabled ? mergeLiveQuoteIntoCandles(rawCandles, activeQuote) : rawCandles),
    [rawCandles, activeQuote, liveEnabled],
  );

  const ema9 = useMemo(() => (showEma9 ? computeEma(candles, 9) : []), [candles, showEma9]);
  const sma20 = useMemo(() => (showSma20 ? computeSma(candles, 20) : []), [candles, showSma20]);
  const ema50 = useMemo(() => (showEma50 ? computeEma(candles, 50) : []), [candles, showEma50]);
  const vwap = useMemo(
    () => (showVwap && isIntraday ? computeIntradayVwap(candles) : []),
    [candles, showVwap, isIntraday],
  );

  useEffect(() => {
    if (engine !== 'ohlcv') return;
    const el = svgHostRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.floor(el.clientWidth);
      if (next > 180) setWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, [engine]);

  const total = candles.length;
  const clampedCount = Math.max(Math.min(MIN_VISIBLE_BARS, total), Math.min(visibleCount, total));
  const endIdx = viewEnd == null ? total : Math.max(clampedCount, Math.min(total, viewEnd));
  const startIdx = Math.max(0, endIdx - clampedCount);
  const visibleCandles = useMemo(() => candles.slice(startIdx, endIdx), [candles, startIdx, endIdx]);

  useEffect(() => {
    if (engine !== 'ohlcv') return;
    const el = svgHostRef.current;
    if (!el || total <= MIN_VISIBLE_BARS) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < 1) return;
      event.preventDefault();
      const factor = event.deltaY > 0 ? 1.15 : 0.87;
      setVisibleCount((prev) => {
        const current = Math.min(total, Math.max(MIN_VISIBLE_BARS, prev));
        const next = Math.round(current * factor);
        return Math.max(MIN_VISIBLE_BARS, Math.min(total, next));
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [engine, total]);

  function handleRangeChange(nextRange: ChartRange) {
    setRange(nextRange);
    const cfg = RANGES.find((item) => item.key === nextRange);
    if (cfg && !cfg.intervals.includes(interval)) {
      setIntervalState(cfg.defaultInterval);
    }
  }

  function zoomBy(factor: number) {
    if (total <= MIN_VISIBLE_BARS) return;
    setVisibleCount((prev) => {
      const current = Math.min(total, Math.max(MIN_VISIBLE_BARS, prev));
      return Math.max(MIN_VISIBLE_BARS, Math.min(total, Math.round(current * factor)));
    });
  }

  function resetZoom() {
    setViewEnd(null);
    setVisibleCount(DEFAULT_VISIBLE_BARS);
  }

  // Geometry constants
  const padLeft = 10;
  const padRight = 76;
  const padTop = 14;
  const padBottom = 26;
  const plotW = Math.max(120, width - padLeft - padRight);
  const innerH = Math.max(160, height - padTop - padBottom);
  const hasVolumeData = showVolume && visibleCandles.some((bar) => bar.v != null && bar.v > 0);
  const volH = hasVolumeData ? Math.round(innerH * 0.22) : 0;
  const volGap = hasVolumeData ? 10 : 0;
  const priceH = Math.max(100, innerH - volH - volGap);
  const priceBottom = padTop + priceH;
  const volTop = priceBottom + volGap;
  const volBottom = padTop + innerH;

  const slotCount = Math.max(1, visibleCandles.length);
  const slotWidth = plotW / slotCount;
  const bodyWidth = Math.max(3, Math.min(20, slotWidth * 0.62));

  const xForSlot = (slot: number) => padLeft + (slot + 0.5) * slotWidth;

  const { minPrice, maxPrice, maxVol } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    let vMax = 0;
    for (let i = 0; i < visibleCandles.length; i++) {
      const bar = visibleCandles[i];
      if (bar.l < lo) lo = bar.l;
      if (bar.h > hi) hi = bar.h;
      if (bar.v != null && bar.v > vMax) vMax = bar.v;

      const absIdx = startIdx + i;
      for (const series of [ema9, sma20, ema50, vwap]) {
        const val = series[absIdx];
        if (val != null && Number.isFinite(val)) {
          if (val < lo) lo = val;
          if (val > hi) hi = val;
        }
      }
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      return { minPrice: 0, maxPrice: 100, maxVol: 1 };
    }
    const band = Math.max(hi - lo, hi * 0.005, 0.5);
    for (const ref of referenceLines) {
      if (Number.isFinite(ref.price) && ref.price >= lo - band * 1.2 && ref.price <= hi + band * 1.2) {
        if (ref.price < lo) lo = ref.price;
        if (ref.price > hi) hi = ref.price;
      }
    }
    const pad = Math.max((hi - lo) * 0.08, hi * 0.0025, 0.25);
    return {
      minPrice: lo - pad,
      maxPrice: hi + pad,
      maxVol: Math.max(1, vMax),
    };
  }, [visibleCandles, startIdx, ema9, sma20, ema50, vwap, referenceLines]);

  const yForPrice = (price: number) => {
    const span = maxPrice - minPrice || 1;
    return padTop + ((maxPrice - price) / span) * priceH;
  };

  const priceForY = (y: number) => {
    const clamped = Math.max(padTop, Math.min(priceBottom, y));
    return maxPrice - ((clamped - padTop) / priceH) * (maxPrice - minPrice);
  };

  const yTicks = useMemo(() => {
    const count = 5;
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      out.push(minPrice + ((maxPrice - minPrice) * i) / (count - 1));
    }
    return out;
  }, [minPrice, maxPrice]);

  const xTickIndices = useMemo(() => {
    if (!visibleCandles.length) return [];
    const maxLabels = Math.max(3, Math.floor(plotW / 95));
    const step = Math.max(1, Math.ceil(visibleCandles.length / maxLabels));
    const indices: number[] = [];
    for (let i = 0; i < visibleCandles.length; i += step) {
      indices.push(i);
    }
    return indices;
  }, [visibleCandles.length, plotW]);

  const activeSlot = hoverSlot != null && hoverSlot >= 0 && hoverSlot < visibleCandles.length
    ? hoverSlot
    : visibleCandles.length - 1;
  const activeCandle = visibleCandles[activeSlot] ?? null;
  const activeAbsIdx = startIdx + activeSlot;
  const latestCandle = candles[candles.length - 1] ?? null;
  const candleUp = activeCandle ? activeCandle.c >= activeCandle.o : true;
  const barChangePct = activeCandle && activeCandle.o > 0
    ? ((activeCandle.c - activeCandle.o) / activeCandle.o) * 100
    : null;

  const areaLinePath = useMemo(() => {
    if (chartType !== 'area' || !visibleCandles.length) return '';
    return visibleCandles
      .map((bar, idx) => `${idx === 0 ? 'M' : 'L'}${xForSlot(idx).toFixed(1)} ${yForPrice(bar.c).toFixed(1)}`)
      .join(' ');
  }, [chartType, visibleCandles, slotWidth, minPrice, maxPrice, priceH]); // eslint-disable-line react-hooks/exhaustive-deps

  const areaFillPath = useMemo(() => {
    if (chartType !== 'area' || !visibleCandles.length || !areaLinePath) return '';
    const firstX = xForSlot(0).toFixed(1);
    const lastX = xForSlot(visibleCandles.length - 1).toFixed(1);
    return `${areaLinePath} L${lastX} ${priceBottom.toFixed(1)} L${firstX} ${priceBottom.toFixed(1)} Z`;
  }, [chartType, visibleCandles.length, areaLinePath, slotWidth, priceBottom]); // eslint-disable-line react-hooks/exhaustive-deps

  function onPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (total <= visibleCandles.length) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      active: true,
      startX: event.clientX,
      startEnd: endIdx,
    };
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = event.clientX - rect.left;
    const relY = event.clientY - rect.top;

    if (dragRef.current?.active) {
      const dx = event.clientX - dragRef.current.startX;
      const barShift = Math.round(dx / Math.max(2, slotWidth));
      const nextEnd = Math.max(clampedCount, Math.min(total, dragRef.current.startEnd - barShift));
      setViewEnd(nextEnd >= total ? null : nextEnd);
      return;
    }

    if (relX >= padLeft && relX <= padLeft + plotW && relY >= padTop && relY <= volBottom) {
      const slot = Math.max(0, Math.min(visibleCandles.length - 1, Math.floor((relX - padLeft) / slotWidth)));
      setHoverSlot(slot);
      setHoverY(relY <= priceBottom ? relY : null);
    } else {
      setHoverSlot(null);
      setHoverY(null);
    }
  }

  function onPointerUp(event: React.PointerEvent<SVGSVGElement>) {
    if (dragRef.current?.active) {
      dragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  }

  const latestIsUp = latestCandle ? latestCandle.c >= latestCandle.o : true;
  const lastPriceY = latestCandle ? yForPrice(latestCandle.c) : null;
  const tvFullUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(toTradingViewSymbol(symbol, tvExchange))}`;

  return (
    <section className="chart-card">
      <div className="chart-toolbar">
        <div className="chart-title-block">
          <div className="chart-title-row">
            <h3>{title ?? `${symbol} Live Chart`}</h3>
            <span className={`live-pill ${engine === 'tradingview' || (liveEnabled && effectiveConnected) ? 'on' : ''}`}>
              <span className="live-dot" aria-hidden />
              {engine === 'tradingview'
                ? 'TRADINGVIEW LIVE'
                : liveEnabled
                  ? effectiveConnected
                    ? 'LIVE STREAM'
                    : 'AUTO SYNC'
                  : 'PAUSED'}
            </span>
          </div>
          <p className="muted small">
            {engine === 'tradingview' ? (
              <>
                TradingView Advanced Chart ({toTradingViewSymbol(symbol, tvExchange)}) · IST ·{' '}
                {!isIndex && tvExchange === 'BSE'
                  ? 'BSE feed embeds live (switch to NSE or MarketLens OHLCV for ORB/trade lines)'
                  : 'Switch to MarketLens OHLCV for deterministic ORB, VWAP & trade-plan lines'}
              </>
            ) : (
              <>
                {meta?.provider ? String(meta.provider) : 'Yahoo Finance via yfinance'}
                {meta?.delay_seconds ? ` · ~${Math.round(Number(meta.delay_seconds) / 60)}m delay` : ''}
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
              className={engine === 'tradingview' ? 'active' : ''}
              onClick={() => setEngine('tradingview')}
            >
              TradingView
            </button>
            <button
              type="button"
              className={engine === 'ohlcv' ? 'active' : ''}
              onClick={() => setEngine('ohlcv')}
            >
              MarketLens
            </button>
          </div>

          {engine === 'tradingview' ? (
            <>
              {!isIndex && (
                <div className="segmented" role="group" aria-label="TradingView exchange">
                  <button
                    type="button"
                    className={tvExchange === 'BSE' ? 'active' : ''}
                    onClick={() => setTvExchange('BSE')}
                    title="BSE embeds reliably in TradingView's free live widget"
                  >
                    BSE
                  </button>
                  <button
                    type="button"
                    className={tvExchange === 'NSE' ? 'active' : ''}
                    onClick={() => setTvExchange('NSE')}
                    title="Some NSE tickers restrict third-party embeds; use Open in TradingView if blocked"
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
                  title="Toggle live quote ticking and periodic candle refresh"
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

      {engine === 'tradingview' ? (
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
            </div>

            <div className="chart-zoom-controls">
              <button type="button" className="secondary small" onClick={() => zoomBy(0.75)} title="Zoom in">
                +
              </button>
              <button type="button" className="secondary small" onClick={() => zoomBy(1.33)} title="Zoom out">
                −
              </button>
              {(viewEnd != null || visibleCount !== DEFAULT_VISIBLE_BARS) && (
                <button type="button" className="secondary small" onClick={resetZoom}>
                  Reset
                </button>
              )}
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
                <span className={candleUp ? 'positive' : 'negative'}>
                  {signedPercent(barChangePct)}
                </span>
              )}
              {activeCandle.v != null && (
                <span>
                  Vol <strong>{compactNumber(activeCandle.v)}</strong>
                </span>
              )}
              {showVwap && isIntraday && vwap[activeAbsIdx] != null && (
                <span className="hud-vwap">VWAP {formatChartPrice(vwap[activeAbsIdx], isIndex)}</span>
              )}
              {showEma9 && ema9[activeAbsIdx] != null && (
                <span className="hud-ema9">EMA9 {formatChartPrice(ema9[activeAbsIdx], isIndex)}</span>
              )}
              {showSma20 && sma20[activeAbsIdx] != null && (
                <span className="hud-sma20">SMA20 {formatChartPrice(sma20[activeAbsIdx], isIndex)}</span>
              )}
              {showEma50 && ema50[activeAbsIdx] != null && (
                <span className="hud-ema50">EMA50 {formatChartPrice(ema50[activeAbsIdx], isIndex)}</span>
              )}
            </div>
          )}

          {error && <p className="error">{error}</p>}
          {loading && rawCandles.length === 0 && <p className="muted">Loading {interval} candles…</p>}
          {!loading && !error && visibleCandles.length === 0 && (
            <p className="muted">No candles available for {symbol} on {range}/{interval}.</p>
          )}

          {visibleCandles.length > 0 && (
            <div className="chart-wrap candle-svg-host" ref={svgHostRef}>
              <svg
                width={width}
                height={height}
                viewBox={`0 0 ${width} ${height}`}
                className="candle-svg"
                role="img"
                aria-label={`${symbol} ${chartType} chart (${interval}, ${range})`}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerLeave={() => {
                  setHoverSlot(null);
                  setHoverY(null);
                  dragRef.current = null;
                }}
                onDoubleClick={resetZoom}
              >
                <defs>
                  <linearGradient id={`areaGrad-${symbol.replace(/[^a-zA-Z0-9]/g, '')}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563eb" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {yTicks.map((tick, idx) => {
                  const y = yForPrice(tick);
                  return (
                    <g key={`y-${idx}`}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={padLeft + plotW}
                        y2={y}
                        stroke="#e6ecf5"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padLeft + plotW + 6}
                        y={y + 3.5}
                        fontSize="10.5"
                        fill="#64748b"
                        fontFamily="inherit"
                      >
                        {formatChartPrice(tick, isIndex)}
                      </text>
                    </g>
                  );
                })}

                {xTickIndices.map((slot) => {
                  const x = xForSlot(slot);
                  return (
                    <g key={`x-${slot}`}>
                      <line
                        x1={x}
                        y1={padTop}
                        x2={x}
                        y2={volBottom}
                        stroke="#f1f5f9"
                      />
                      <text
                        x={x}
                        y={height - 7}
                        textAnchor="middle"
                        fontSize="10.5"
                        fill="#64748b"
                        fontFamily="inherit"
                      >
                        {formatAxisTime(visibleCandles[slot].t, isIntraday)}
                      </text>
                    </g>
                  );
                })}

                {hasVolumeData && (
                  <line
                    x1={padLeft}
                    y1={priceBottom + 4}
                    x2={padLeft + plotW}
                    y2={priceBottom + 4}
                    stroke="#e2e8f0"
                  />
                )}

                {referenceLines.map((ref) => {
                  if (!Number.isFinite(ref.price) || ref.price < minPrice || ref.price > maxPrice) return null;
                  const y = yForPrice(ref.price);
                  const color = ref.color ?? '#64748b';
                  return (
                    <g key={`ref-${ref.label}`}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={padLeft + plotW}
                        y2={y}
                        stroke={color}
                        strokeWidth={1.2}
                        strokeDasharray={ref.dashed === false ? undefined : '4 3'}
                      />
                      <rect
                        x={padLeft + 4}
                        y={y - 14}
                        width={Math.min(130, ref.label.length * 6.3 + 12)}
                        height={14}
                        rx={3}
                        fill={color}
                        fillOpacity={0.14}
                      />
                      <text x={padLeft + 8} y={y - 4} fontSize="9.5" fontWeight="700" fill={color}>
                        {ref.label}
                      </text>
                    </g>
                  );
                })}

                {hasVolumeData &&
                  visibleCandles.map((bar, idx) => {
                    if (bar.v == null || bar.v <= 0) return null;
                    const up = bar.c >= bar.o;
                    const h = Math.max(1.5, (bar.v / maxVol) * volH);
                    const x = xForSlot(idx) - bodyWidth / 2;
                    return (
                      <rect
                        key={`v-${idx}`}
                        x={x}
                        y={volBottom - h}
                        width={bodyWidth}
                        height={h}
                        fill={up ? '#10b981' : '#ef4444'}
                        fillOpacity={0.32}
                        rx={1}
                      />
                    );
                  })}

                {chartType === 'area' ? (
                  <>
                    {areaFillPath && (
                      <path
                        d={areaFillPath}
                        fill={`url(#areaGrad-${symbol.replace(/[^a-zA-Z0-9]/g, '')})`}
                      />
                    )}
                    {areaLinePath && (
                      <path d={areaLinePath} fill="none" stroke="#2563eb" strokeWidth={2} />
                    )}
                  </>
                ) : (
                  visibleCandles.map((bar, idx) => {
                    const up = bar.c >= bar.o;
                    const color = up ? '#059669' : '#dc2626';
                    const fill = up ? '#10b981' : '#ef4444';
                    const cx = xForSlot(idx);
                    const yHigh = yForPrice(bar.h);
                    const yLow = yForPrice(bar.l);
                    const yOpen = yForPrice(bar.o);
                    const yClose = yForPrice(bar.c);
                    const top = Math.min(yOpen, yClose);
                    const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
                    return (
                      <g key={`c-${idx}`}>
                        <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth={1.25} />
                        <rect
                          x={cx - bodyWidth / 2}
                          y={top}
                          width={bodyWidth}
                          height={bodyH}
                          fill={fill}
                          stroke={color}
                          strokeWidth={0.8}
                          rx={1}
                        />
                      </g>
                    );
                  })
                )}

                {showVwap && isIntraday && (
                  <path
                    d={buildLinePath(vwap, startIdx, endIdx, xForSlot, yForPrice)}
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth={1.5}
                    strokeDasharray="5 3"
                  />
                )}
                {showEma9 && (
                  <path
                    d={buildLinePath(ema9, startIdx, endIdx, xForSlot, yForPrice)}
                    fill="none"
                    stroke="#7c3aed"
                    strokeWidth={1.4}
                  />
                )}
                {showSma20 && (
                  <path
                    d={buildLinePath(sma20, startIdx, endIdx, xForSlot, yForPrice)}
                    fill="none"
                    stroke="#d97706"
                    strokeWidth={1.5}
                  />
                )}
                {showEma50 && (
                  <path
                    d={buildLinePath(ema50, startIdx, endIdx, xForSlot, yForPrice)}
                    fill="none"
                    stroke="#0891b2"
                    strokeWidth={1.4}
                  />
                )}

                {lastPriceY != null && latestCandle && (
                  <g>
                    <line
                      x1={padLeft}
                      y1={lastPriceY}
                      x2={padLeft + plotW}
                      y2={lastPriceY}
                      stroke={latestIsUp ? '#059669' : '#dc2626'}
                      strokeWidth={1}
                      strokeDasharray="2 3"
                    />
                    <rect
                      x={padLeft + plotW + 2}
                      y={lastPriceY - 9}
                      width={padRight - 4}
                      height={18}
                      rx={4}
                      fill={latestIsUp ? '#059669' : '#dc2626'}
                    />
                    <text
                      x={padLeft + plotW + 6}
                      y={lastPriceY + 3.5}
                      fontSize="10"
                      fontWeight="700"
                      fill="#ffffff"
                    >
                      {formatChartPrice(latestCandle.c, isIndex)}
                    </text>
                  </g>
                )}

                {hoverSlot != null && visibleCandles[hoverSlot] && (
                  <g pointerEvents="none">
                    <line
                      x1={xForSlot(hoverSlot)}
                      y1={padTop}
                      x2={xForSlot(hoverSlot)}
                      y2={volBottom}
                      stroke="#94a3b8"
                      strokeDasharray="3 3"
                    />
                    {hoverY != null && (
                      <>
                        <line
                          x1={padLeft}
                          y1={hoverY}
                          x2={padLeft + plotW}
                          y2={hoverY}
                          stroke="#94a3b8"
                          strokeDasharray="3 3"
                        />
                        <rect
                          x={padLeft + plotW + 2}
                          y={hoverY - 9}
                          width={padRight - 4}
                          height={18}
                          rx={4}
                          fill="#0f172a"
                        />
                        <text
                          x={padLeft + plotW + 6}
                          y={hoverY + 3.5}
                          fontSize="10"
                          fontWeight="600"
                          fill="#ffffff"
                        >
                          {formatChartPrice(priceForY(hoverY), isIndex)}
                        </text>
                      </>
                    )}
                  </g>
                )}
              </svg>
            </div>
          )}
        </>
      )}
    </section>
  );
}
