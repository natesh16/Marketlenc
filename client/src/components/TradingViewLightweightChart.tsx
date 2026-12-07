import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Logical,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { OhlcvCandle } from '../lib/indicators';

export interface LightweightReferenceLine {
  label: string;
  price: number;
  color?: string;
  dashed?: boolean;
}

export type DrawingTool = 'cursor' | 'trendline' | 'ray' | 'hline' | 'vline' | 'fib' | 'measure';

interface AnchorPoint {
  logical: number;
  price: number;
}

interface DrawingItem {
  id: string;
  tool: Exclude<DrawingTool, 'cursor'>;
  a: AnchorPoint;
  b?: AnchorPoint;
}

export interface TradingViewLightweightHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  downloadScreenshot: (filename?: string) => void;
}

interface TradingViewLightweightChartProps {
  symbol: string;
  candles: OhlcvCandle[];
  chartType: 'candles' | 'area';
  height: number;
  isIntraday: boolean;
  isIndex: boolean;
  showVolume: boolean;
  showVwap: boolean;
  showEma9: boolean;
  showSma20: boolean;
  showEma50: boolean;
  showEma200: boolean;
  showBollinger: boolean;
  showRsi: boolean;
  showMacd: boolean;
  vwap: Array<number | null>;
  ema9: Array<number | null>;
  sma20: Array<number | null>;
  ema50: Array<number | null>;
  ema200: Array<number | null>;
  bb: { upper: Array<number | null>; basis: Array<number | null>; lower: Array<number | null> };
  rsi: Array<number | null>;
  macd: { macd: Array<number | null>; signal: Array<number | null>; histogram: Array<number | null> };
  referenceLines?: LightweightReferenceLine[];
  onHoverIndex?: (index: number | null) => void;
}

interface IndexedPoint {
  time: UTCTimestamp;
  idx: number;
  candle: OhlcvCandle;
}

const FIB_LEVELS = [
  { ratio: 0, label: '0%', color: '#64748b' },
  { ratio: 0.236, label: '23.6%', color: '#0891b2' },
  { ratio: 0.382, label: '38.2%', color: '#2563eb' },
  { ratio: 0.5, label: '50%', color: '#7c3aed' },
  { ratio: 0.618, label: '61.8%', color: '#d97706' },
  { ratio: 0.786, label: '78.6%', color: '#dc2626' },
  { ratio: 1, label: '100%', color: '#64748b' },
];

const DRAWING_TOOLS: Array<{ id: DrawingTool; label: string; glyph: string; title: string }> = [
  { id: 'cursor', label: 'Crosshair', glyph: '✛', title: 'Crosshair / Pan & Zoom' },
  { id: 'trendline', label: 'Trend', glyph: '╱', title: 'Trend Line (click 2 points)' },
  { id: 'ray', label: 'Ray', glyph: '↗', title: 'Trend Ray (click 2 points)' },
  { id: 'hline', label: 'H-Line', glyph: '―', title: 'Horizontal Price Line (click once)' },
  { id: 'vline', label: 'V-Line', glyph: '│', title: 'Vertical Time Line (click once)' },
  { id: 'fib', label: 'Fib', glyph: '☰', title: 'Fib Retracement (click swing A to B)' },
  { id: 'measure', label: 'Measure', glyph: '⊞', title: 'Price & % Range Ruler (click A to B)' },
];

function toUtcTimestamp(iso: string): UTCTimestamp | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000) as UTCTimestamp;
}

function formatIstCrosshair(time: Time, isIntraday: boolean): string {
  if (typeof time !== 'number') return String(time);
  const d = new Date(time * 1000);
  if (isIntraday) {
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function formatIstTickMark(time: Time, tickMarkType: TickMarkType): string {
  if (typeof time !== 'number') return String(time);
  const d = new Date(time * 1000);
  if (tickMarkType === TickMarkType.Year) {
    return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', year: 'numeric' });
  }
  if (tickMarkType === TickMarkType.Month) {
    return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: 'short', year: '2-digit' });
  }
  if (tickMarkType === TickMarkType.DayOfMonth) {
    return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
  }
  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function buildLinePoints(points: IndexedPoint[], values: Array<number | null>) {
  const out: Array<{ time: UTCTimestamp; value: number }> = [];
  for (const pt of points) {
    const val = values[pt.idx];
    if (val != null && Number.isFinite(val)) {
      out.push({ time: pt.time, value: Number(val.toFixed(2)) });
    }
  }
  return out;
}

function formatPriceTag(price: number, isIndex: boolean): string {
  return isIndex ? price.toFixed(2) : `₹${price.toFixed(2)}`;
}

const TradingViewLightweightChart = forwardRef<TradingViewLightweightHandle, TradingViewLightweightChartProps>(
  function TradingViewLightweightChart(
    {
      symbol,
      candles,
      chartType,
      height,
      isIntraday,
      isIndex,
      showVolume,
      showVwap,
      showEma9,
      showSma20,
      showEma50,
      showEma200,
      showBollinger,
      showRsi,
      showMacd,
      vwap,
      ema9,
      sma20,
      ema50,
      ema200,
      bb,
      rsi,
      macd,
      referenceLines = [],
      onHoverIndex,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
    const vwapSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const ema9SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const sma20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const ema200SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const bbUpperRef = useRef<ISeriesApi<'Line'> | null>(null);
    const bbBasisRef = useRef<ISeriesApi<'Line'> | null>(null);
    const bbLowerRef = useRef<ISeriesApi<'Line'> | null>(null);
    const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
    const macdLineRef = useRef<ISeriesApi<'Line'> | null>(null);
    const macdSignalRef = useRef<ISeriesApi<'Line'> | null>(null);
    const macdHistRef = useRef<ISeriesApi<'Histogram'> | null>(null);
    const priceLinesRef = useRef<IPriceLine[]>([]);
    const timeToIndexRef = useRef<Map<number, number>>(new Map());
    const lastDataShapeRef = useRef<string>('');
    const onHoverRef = useRef(onHoverIndex);
    onHoverRef.current = onHoverIndex;

    const [activeTool, setActiveTool] = useState<DrawingTool>('cursor');
    const [magnet, setMagnet] = useState(true);
    const [drawings, setDrawings] = useState<DrawingItem[]>([]);
    const [draftAnchor, setDraftAnchor] = useState<AnchorPoint | null>(null);
    const [cursorAnchor, setCursorAnchor] = useState<AnchorPoint | null>(null);
    const [, setDrawRevision] = useState(0);

    const indexedPoints = useMemo<IndexedPoint[]>(() => {
      const byTime = new Map<number, IndexedPoint>();
      for (let i = 0; i < candles.length; i++) {
        const ts = toUtcTimestamp(candles[i].t);
        if (ts == null) continue;
        byTime.set(ts, { time: ts, idx: i, candle: candles[i] });
      }
      return [...byTime.values()].sort((a, b) => a.time - b.time);
    }, [candles]);

    const totalHeight = height + (showRsi ? 115 : 0) + (showMacd ? 125 : 0);

    useImperativeHandle(
      ref,
      () => ({
        zoomIn() {
          const ts = chartRef.current?.timeScale();
          const range = ts?.getVisibleLogicalRange();
          if (!ts || !range) return;
          const span = range.to - range.from;
          if (span <= 8) return;
          ts.setVisibleLogicalRange({ from: range.from + span * 0.15, to: range.to });
        },
        zoomOut() {
          const ts = chartRef.current?.timeScale();
          const range = ts?.getVisibleLogicalRange();
          if (!ts || !range) return;
          const span = range.to - range.from;
          ts.setVisibleLogicalRange({ from: range.from - span * 0.2, to: range.to });
        },
        resetView() {
          chartRef.current?.timeScale().fitContent();
        },
        downloadScreenshot(filename?: string) {
          const canvas = chartRef.current?.takeScreenshot(true, false);
          if (!canvas) return;
          const link = document.createElement('a');
          link.download = filename ?? `${symbol.replace(/[^a-zA-Z0-9_-]/g, '')}-tradingview.png`;
          link.href = canvas.toDataURL('image/png');
          link.click();
        },
      }),
      [symbol],
    );

    const snapAnchor = useCallback(
      (logical: number, rawPrice: number): AnchorPoint => {
        if (!magnet || !indexedPoints.length) return { logical, price: rawPrice };
        const idx = Math.max(0, Math.min(indexedPoints.length - 1, Math.round(logical)));
        const bar = indexedPoints[idx]?.candle;
        if (!bar) return { logical, price: rawPrice };
        const candidates = [bar.o, bar.h, bar.l, bar.c];
        let best = rawPrice;
        let bestDiff = Infinity;
        for (const c of candidates) {
          const d = Math.abs(c - rawPrice);
          if (d < bestDiff) {
            bestDiff = d;
            best = c;
          }
        }
        const threshold = Math.max(bar.h - bar.l, bar.c * 0.008);
        return {
          logical: idx,
          price: bestDiff <= threshold ? best : rawPrice,
        };
      },
      [magnet, indexedPoints],
    );

    // Clear drawings when symbol changes.
    useEffect(() => {
      setDrawings([]);
      setDraftAnchor(null);
      setActiveTool('cursor');
    }, [symbol]);

    // Initialize chart instance, main pane, optional RSI/MACD panes, and series.
    useEffect(() => {
      const host = containerRef.current;
      if (!host) return;

      const chart = createChart(host, {
        width: Math.max(240, host.clientWidth),
        height: totalHeight,
        layout: {
          background: { type: ColorType.Solid, color: '#0D151D' },
          textColor: '#94A3B8',
          fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
          fontSize: 11,
          panes: {
            separatorColor: 'rgba(255, 255, 255, 0.08)',
            separatorHoverColor: '#16C784',
            enableResize: true,
          },
        },
        grid: {
          vertLines: { color: 'rgba(255, 255, 255, 0.05)' },
          horzLines: { color: 'rgba(255, 255, 255, 0.05)' },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: { color: '#4C9AFF', width: 1, style: LineStyle.Dashed, labelBackgroundColor: '#0D151D' },
          horzLine: { color: '#4C9AFF', width: 1, style: LineStyle.Dashed, labelBackgroundColor: '#0D151D' },
        },
        rightPriceScale: {
          borderColor: 'rgba(255, 255, 255, 0.10)',
          scaleMargins: { top: 0.08, bottom: 0.2 },
        },
        timeScale: {
          borderColor: 'rgba(255, 255, 255, 0.10)',
          timeVisible: isIntraday,
          secondsVisible: false,
          rightOffset: 6,
          barSpacing: 8,
          minBarSpacing: 2,
          tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) => formatIstTickMark(time, tickMarkType),
        },
        localization: {
          locale: 'en-IN',
          timeFormatter: (time: Time) => formatIstCrosshair(time, isIntraday),
          priceFormatter: (price: number) =>
            isIndex
              ? price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
              : `₹${price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        },
        handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
        handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
      });

      const mainSeries =
        chartType === 'area'
          ? chart.addSeries(AreaSeries, {
              lineColor: '#16c784',
              topColor: 'rgba(22, 199, 132, 0.30)',
              bottomColor: 'rgba(22, 199, 132, 0.02)',
              lineWidth: 2,
              priceLineVisible: true,
              lastValueVisible: true,
            })
          : chart.addSeries(CandlestickSeries, {
              upColor: '#16c784',
              downColor: '#ea3943',
              borderUpColor: '#16c784',
              borderDownColor: '#ea3943',
              wickUpColor: '#16c784',
              wickDownColor: '#ea3943',
              priceLineVisible: true,
              lastValueVisible: true,
            });

      const volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
        lastValueVisible: false,
        priceLineVisible: false,
      });
      chart.priceScale('volume').applyOptions({
        scaleMargins: { top: 0.8, bottom: 0 },
      });

      const vwapSeries = chart.addSeries(LineSeries, {
        color: '#4c9aff',
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      const ema9Series = chart.addSeries(LineSeries, {
        color: '#22d3ee',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      const sma20Series = chart.addSeries(LineSeries, {
        color: '#f5b942',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      const ema50Series = chart.addSeries(LineSeries, {
        color: '#9b8afb',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      const ema200Series = chart.addSeries(LineSeries, {
        color: '#f472b6',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      const bbUpper = chart.addSeries(LineSeries, {
        color: 'rgba(76, 154, 255, 0.7)',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      const bbBasis = chart.addSeries(LineSeries, {
        color: 'rgba(76, 154, 255, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      const bbLower = chart.addSeries(LineSeries, {
        color: 'rgba(76, 154, 255, 0.7)',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });

      let rsiSeries: ISeriesApi<'Line'> | null = null;
      let macdLine: ISeriesApi<'Line'> | null = null;
      let macdSignal: ISeriesApi<'Line'> | null = null;
      let macdHist: ISeriesApi<'Histogram'> | null = null;

      chart.panes()[0]?.setStretchFactor(showRsi || showMacd ? 3.2 : 1);

      if (showRsi) {
        const rsiPane = chart.addPane();
        rsiPane.setStretchFactor(1);
        rsiSeries = rsiPane.addSeries(LineSeries, {
          color: '#9b8afb',
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
        });
        rsiSeries.createPriceLine({
          price: 70,
          color: '#ef4444',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'OB 70',
        });
        rsiSeries.createPriceLine({
          price: 30,
          color: '#10b981',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'OS 30',
        });
      }

      if (showMacd) {
        const macdPane = chart.addPane();
        macdPane.setStretchFactor(1.1);
        macdHist = macdPane.addSeries(HistogramSeries, {
          priceLineVisible: false,
          lastValueVisible: false,
        });
        macdLine = macdPane.addSeries(LineSeries, {
          color: '#4c9aff',
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
        });
        macdSignal = macdPane.addSeries(LineSeries, {
          color: '#f5b942',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: true,
        });
      }

      chartRef.current = chart;
      mainSeriesRef.current = mainSeries;
      volumeSeriesRef.current = volumeSeries;
      vwapSeriesRef.current = vwapSeries;
      ema9SeriesRef.current = ema9Series;
      sma20SeriesRef.current = sma20Series;
      ema50SeriesRef.current = ema50Series;
      ema200SeriesRef.current = ema200Series;
      bbUpperRef.current = bbUpper;
      bbBasisRef.current = bbBasis;
      bbLowerRef.current = bbLower;
      rsiSeriesRef.current = rsiSeries;
      macdLineRef.current = macdLine;
      macdSignalRef.current = macdSignal;
      macdHistRef.current = macdHist;
      lastDataShapeRef.current = '';

      chart.subscribeCrosshairMove((param) => {
        if (!param.time || typeof param.time !== 'number') {
          onHoverRef.current?.(null);
          return;
        }
        const idx = timeToIndexRef.current.get(param.time);
        onHoverRef.current?.(idx ?? null);
      });

      const onRangeChange = () => setDrawRevision((r) => (r + 1) % 100000);
      chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);

      const updateSize = () => {
        if (!host) return;
        const w = Math.floor(host.clientWidth);
        if (w > 180) {
          chart.applyOptions({ width: w });
          setDrawRevision((r) => (r + 1) % 100000);
        }
      };
      let ro: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(updateSize);
        ro.observe(host);
      }
      window.addEventListener('resize', updateSize);

      return () => {
        window.removeEventListener('resize', updateSize);
        ro?.disconnect();
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
        priceLinesRef.current = [];
        chart.remove();
        chartRef.current = null;
        mainSeriesRef.current = null;
      };
    }, [symbol, chartType, totalHeight, isIntraday, isIndex, showRsi, showMacd]);

    // Sync candle & indicator series data with incremental zero-lag live updates on the active bar.
    useEffect(() => {
      const mainSeries = mainSeriesRef.current;
      const volumeSeries = volumeSeriesRef.current;
      const chart = chartRef.current;
      if (!mainSeries || !volumeSeries || !chart) return;

      const map = new Map<number, number>();
      for (const pt of indexedPoints) map.set(pt.time, pt.idx);
      timeToIndexRef.current = map;

      if (!indexedPoints.length) {
        mainSeries.setData([]);
        volumeSeries.setData([]);
        lastDataShapeRef.current = '';
        return;
      }

      const firstTime = indexedPoints[0].time;
      const shapeKey = `${symbol}:${chartType}:${showRsi}:${showMacd}:${indexedPoints.length}:${firstTime}`;
      const isIncrementalTick = lastDataShapeRef.current === shapeKey && indexedPoints.length > 0;

      if (isIncrementalTick) {
        const last = indexedPoints[indexedPoints.length - 1];
        if (chartType === 'area') {
          (mainSeries as ISeriesApi<'Area'>).update({ time: last.time, value: last.candle.c });
        } else {
          (mainSeries as ISeriesApi<'Candlestick'>).update({
            time: last.time,
            open: last.candle.o,
            high: last.candle.h,
            low: last.candle.l,
            close: last.candle.c,
          });
        }
        if (showVolume && last.candle.v != null) {
          volumeSeries.update({
            time: last.time,
            value: last.candle.v,
            color: last.candle.c >= last.candle.o ? 'rgba(22, 199, 132, 0.38)' : 'rgba(234, 57, 67, 0.38)',
          });
        }
      } else {
        if (chartType === 'area') {
          (mainSeries as ISeriesApi<'Area'>).setData(
            indexedPoints.map((pt) => ({ time: pt.time, value: pt.candle.c })),
          );
        } else {
          (mainSeries as ISeriesApi<'Candlestick'>).setData(
            indexedPoints.map((pt) => ({
              time: pt.time,
              open: pt.candle.o,
              high: pt.candle.h,
              low: pt.candle.l,
              close: pt.candle.c,
            })),
          );
        }

        if (showVolume) {
          volumeSeries.setData(
            indexedPoints
              .filter((pt) => pt.candle.v != null && pt.candle.v >= 0)
              .map((pt) => ({
                time: pt.time,
                value: pt.candle.v as number,
                color: pt.candle.c >= pt.candle.o ? 'rgba(22, 199, 132, 0.38)' : 'rgba(234, 57, 67, 0.38)',
              })),
          );
        } else {
          volumeSeries.setData([]);
        }

        const shouldFit =
          lastDataShapeRef.current === '' || !lastDataShapeRef.current.startsWith(`${symbol}:${chartType}:`);
        lastDataShapeRef.current = shapeKey;
        if (shouldFit) {
          chart.timeScale().fitContent();
        }
      }

      chart.priceScale('right').applyOptions({
        scaleMargins: showVolume ? { top: 0.08, bottom: 0.2 } : { top: 0.08, bottom: 0.06 },
      });

      vwapSeriesRef.current?.setData(showVwap && isIntraday ? buildLinePoints(indexedPoints, vwap) : []);
      ema9SeriesRef.current?.setData(showEma9 ? buildLinePoints(indexedPoints, ema9) : []);
      sma20SeriesRef.current?.setData(showSma20 ? buildLinePoints(indexedPoints, sma20) : []);
      ema50SeriesRef.current?.setData(showEma50 ? buildLinePoints(indexedPoints, ema50) : []);
      ema200SeriesRef.current?.setData(showEma200 ? buildLinePoints(indexedPoints, ema200) : []);
      bbUpperRef.current?.setData(showBollinger ? buildLinePoints(indexedPoints, bb.upper) : []);
      bbBasisRef.current?.setData(showBollinger ? buildLinePoints(indexedPoints, bb.basis) : []);
      bbLowerRef.current?.setData(showBollinger ? buildLinePoints(indexedPoints, bb.lower) : []);

      if (showRsi && rsiSeriesRef.current) {
        rsiSeriesRef.current.setData(buildLinePoints(indexedPoints, rsi));
      }
      if (showMacd && macdLineRef.current && macdSignalRef.current && macdHistRef.current) {
        macdLineRef.current.setData(buildLinePoints(indexedPoints, macd.macd));
        macdSignalRef.current.setData(buildLinePoints(indexedPoints, macd.signal));
        const histPoints: Array<{ time: UTCTimestamp; value: number; color: string }> = [];
        for (const pt of indexedPoints) {
          const val = macd.histogram[pt.idx];
          if (val != null && Number.isFinite(val)) {
            histPoints.push({
              time: pt.time,
              value: Number(val.toFixed(3)),
              color: val >= 0 ? 'rgba(22, 199, 132, 0.55)' : 'rgba(234, 57, 67, 0.55)',
            });
          }
        }
        macdHistRef.current.setData(histPoints);
      }
      setDrawRevision((r) => (r + 1) % 100000);
    }, [
      indexedPoints,
      symbol,
      chartType,
      showVolume,
      showVwap,
      isIntraday,
      showEma9,
      showSma20,
      showEma50,
      showEma200,
      showBollinger,
      showRsi,
      showMacd,
      vwap,
      ema9,
      sma20,
      ema50,
      ema200,
      bb,
      rsi,
      macd,
    ]);

    // Sync reference lines (Prev Close, ORB High/Low, Entry/Stop/Target).
    useEffect(() => {
      const mainSeries = mainSeriesRef.current;
      if (!mainSeries) return;
      for (const existing of priceLinesRef.current) {
        try {
          mainSeries.removePriceLine(existing);
        } catch {
          // Series already recreated.
        }
      }
      priceLinesRef.current = [];
      for (const refLine of referenceLines) {
        if (!Number.isFinite(refLine.price)) continue;
        const created = mainSeries.createPriceLine({
          price: refLine.price,
          color: refLine.color ?? '#64748b',
          lineWidth: 1,
          lineStyle: refLine.dashed === false ? LineStyle.Solid : LineStyle.Dashed,
          axisLabelVisible: true,
          title: refLine.label,
        });
        priceLinesRef.current.push(created);
      }
    }, [referenceLines, chartType, symbol, totalHeight]);

    // Interactive drawing click & move handlers on the main price pane.
    function pointerToAnchor(clientX: number, clientY: number): AnchorPoint | null {
      const host = containerRef.current;
      const chart = chartRef.current;
      const series = mainSeriesRef.current;
      if (!host || !chart || !series) return null;
      const rect = host.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const logical = chart.timeScale().coordinateToLogical(x);
      const rawPrice = series.coordinateToPrice(y);
      if (logical == null || rawPrice == null || !Number.isFinite(Number(rawPrice))) return null;
      return snapAnchor(Number(logical), Number(rawPrice));
    }

    function handleOverlayClick(e: React.MouseEvent<SVGSVGElement>) {
      if (activeTool === 'cursor') return;
      const anchor = pointerToAnchor(e.clientX, e.clientY);
      if (!anchor) return;

      if (activeTool === 'hline' || activeTool === 'vline') {
        setDrawings((prev) => [
          ...prev,
          { id: `${Date.now()}-${Math.random()}`, tool: activeTool, a: anchor },
        ]);
        setDraftAnchor(null);
        setActiveTool('cursor');
        return;
      }

      if (!draftAnchor) {
        setDraftAnchor(anchor);
        setCursorAnchor(anchor);
      } else {
        setDrawings((prev) => [
          ...prev,
          { id: `${Date.now()}-${Math.random()}`, tool: activeTool, a: draftAnchor, b: anchor },
        ]);
        setDraftAnchor(null);
        setCursorAnchor(null);
        setActiveTool('cursor');
      }
    }

    function handleOverlayMove(e: React.MouseEvent<SVGSVGElement>) {
      if (activeTool === 'cursor' || !draftAnchor) return;
      const anchor = pointerToAnchor(e.clientX, e.clientY);
      if (anchor) setCursorAnchor(anchor);
    }

    // Project stored (logical, price) anchors into current pixel coordinates.
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    const plotWidth = chart?.timeScale().width() ?? 0;
    const paneHeight = chart?.panes()[0]?.getHTMLElement()?.clientHeight ?? height;

    const project = (pt: AnchorPoint): { x: number; y: number } | null => {
      if (!chart || !series) return null;
      const x = chart.timeScale().logicalToCoordinate(pt.logical as Logical);
      const y = series.priceToCoordinate(pt.price);
      if (x == null || y == null) return null;
      return { x: Number(x), y: Number(y) };
    };

    const previewDrawing: DrawingItem | null =
      activeTool !== 'cursor' && draftAnchor && cursorAnchor && activeTool !== 'hline' && activeTool !== 'vline'
        ? { id: 'preview', tool: activeTool, a: draftAnchor, b: cursorAnchor }
        : null;

    const allDrawings = previewDrawing ? [...drawings, previewDrawing] : drawings;

    return (
      <div className="tv-workspace">
        <aside className="tv-tool-rail" aria-label="TradingView drawing tools">
          {DRAWING_TOOLS.map((tool) => (
            <button
              key={tool.id}
              type="button"
              className={`tv-tool-btn ${activeTool === tool.id ? 'active' : ''}`}
              title={tool.title}
              aria-label={tool.title}
              onClick={() => {
                setActiveTool(tool.id);
                setDraftAnchor(null);
              }}
            >
              <span aria-hidden>{tool.glyph}</span>
            </button>
          ))}
          <span className="tv-tool-sep" />
          <button
            type="button"
            className={`tv-tool-btn ${magnet ? 'active' : ''}`}
            title="Magnet mode (snap drawings to OHLC)"
            aria-label="Toggle magnet mode"
            onClick={() => setMagnet((m) => !m)}
          >
            🧲
          </button>
          <button
            type="button"
            className="tv-tool-btn"
            title="Undo last drawing"
            aria-label="Undo last drawing"
            disabled={drawings.length === 0}
            onClick={() => setDrawings((prev) => prev.slice(0, -1))}
          >
            ↶
          </button>
          <button
            type="button"
            className="tv-tool-btn"
            title="Clear all drawings"
            aria-label="Clear all drawings"
            disabled={drawings.length === 0 && !draftAnchor}
            onClick={() => {
              setDrawings([]);
              setDraftAnchor(null);
            }}
          >
            🗑
          </button>
        </aside>

        <div className="tv-lightweight-shell" style={{ height: totalHeight, position: 'relative' }}>
          <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

          <svg
            width={Math.max(0, plotWidth)}
            height={Math.max(0, paneHeight)}
            className={`tv-drawing-overlay ${activeTool !== 'cursor' ? 'drawing-active' : ''}`}
            onClick={handleOverlayClick}
            onMouseMove={handleOverlayMove}
            onContextMenu={(e) => {
              if (activeTool !== 'cursor' || draftAnchor) {
                e.preventDefault();
                setActiveTool('cursor');
                setDraftAnchor(null);
              }
            }}
          >
            {allDrawings.map((item) => {
              const p1 = project(item.a);
              if (!p1) return null;
              const isPreview = item.id === 'preview';

              if (item.tool === 'hline') {
                return (
                  <g key={item.id}>
                    <line x1={0} y1={p1.y} x2={plotWidth} y2={p1.y} stroke="#2563eb" strokeWidth={1.5} strokeDasharray="5 3" />
                    <rect x={8} y={p1.y - 16} width={78} height={15} rx={3} fill="#2563eb" />
                    <text x={13} y={p1.y - 5} fontSize="10" fontWeight="700" fill="#ffffff">
                      {formatPriceTag(item.a.price, isIndex)}
                    </text>
                  </g>
                );
              }

              if (item.tool === 'vline') {
                return (
                  <g key={item.id}>
                    <line x1={p1.x} y1={0} x2={p1.x} y2={paneHeight} stroke="#7c3aed" strokeWidth={1.4} strokeDasharray="4 3" />
                  </g>
                );
              }

              if (!item.b) return null;
              const p2 = project(item.b);
              if (!p2) return null;

              if (item.tool === 'trendline') {
                return (
                  <g key={item.id} opacity={isPreview ? 0.75 : 1}>
                    <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#2563eb" strokeWidth={2} />
                    <circle cx={p1.x} cy={p1.y} r={3.5} fill="#2563eb" />
                    <circle cx={p2.x} cy={p2.y} r={3.5} fill="#2563eb" />
                  </g>
                );
              }

              if (item.tool === 'ray') {
                const dx = p2.x - p1.x;
                const dy = p2.y - p1.y;
                const scale = Math.abs(dx) > 1 ? Math.max(1, (plotWidth - p1.x) / dx) : 1;
                const rx = dx >= 0 ? p1.x + dx * scale : 0;
                const ry = dx >= 0 ? p1.y + dy * scale : p1.y - dy * (p1.x / Math.max(1, -dx));
                return (
                  <g key={item.id} opacity={isPreview ? 0.75 : 1}>
                    <line x1={p1.x} y1={p1.y} x2={rx} y2={ry} stroke="#0891b2" strokeWidth={2} />
                    <circle cx={p1.x} cy={p1.y} r={3.5} fill="#0891b2" />
                    <circle cx={p2.x} cy={p2.y} r={3.5} fill="#0891b2" />
                  </g>
                );
              }

              if (item.tool === 'fib') {
                const xMin = Math.min(p1.x, p2.x);
                const xMax = Math.max(p1.x, p2.x, xMin + 120);
                const pDiff = item.b.price - item.a.price;
                return (
                  <g key={item.id} opacity={isPreview ? 0.8 : 1}>
                    <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth={1} />
                    {FIB_LEVELS.map((lvl) => {
                      const price = item.b!.price - pDiff * lvl.ratio;
                      const y = series?.priceToCoordinate(price);
                      if (y == null) return null;
                      return (
                        <g key={lvl.label}>
                          <line x1={xMin} y1={Number(y)} x2={xMax} y2={Number(y)} stroke={lvl.color} strokeWidth={1.2} />
                          <text x={xMin + 4} y={Number(y) - 3} fontSize="9.5" fontWeight="700" fill={lvl.color}>
                            {lvl.label} ({formatPriceTag(price, isIndex)})
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              }

              if (item.tool === 'measure') {
                const x = Math.min(p1.x, p2.x);
                const y = Math.min(p1.y, p2.y);
                const w = Math.max(4, Math.abs(p2.x - p1.x));
                const h = Math.max(4, Math.abs(p2.y - p1.y));
                const dPrice = item.b.price - item.a.price;
                const dPct = item.a.price > 0 ? (dPrice / item.a.price) * 100 : 0;
                const bars = Math.abs(Math.round(item.b.logical - item.a.logical));
                const up = dPrice >= 0;
                const accent = up ? '#16c784' : '#ea3943';
                const label = `${up ? '+' : ''}${dPrice.toFixed(2)} (${up ? '+' : ''}${dPct.toFixed(2)}%) · ${bars} bars`;
                return (
                  <g key={item.id}>
                    <rect
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      fill={up ? 'rgba(22, 199, 132, 0.14)' : 'rgba(234, 57, 67, 0.14)'}
                      stroke={accent}
                      strokeWidth={1.2}
                    />
                    <rect x={x} y={Math.max(4, y - 20)} width={Math.max(150, label.length * 6.1)} height={18} rx={4} fill={accent} />
                    <text x={x + 6} y={Math.max(16, y - 7)} fontSize="10" fontWeight="700" fill="#ffffff">
                      {label}
                    </text>
                  </g>
                );
              }

              return null;
            })}
          </svg>

          {activeTool !== 'cursor' && (
            <div className="tv-draw-hint">
              {activeTool === 'hline' || activeTool === 'vline'
                ? `Click chart to place ${activeTool === 'hline' ? 'Horizontal Line' : 'Vertical Line'} (Right-click to cancel)`
                : draftAnchor
                  ? 'Click second point to finish (Right-click to cancel)'
                  : `Click first point for ${DRAWING_TOOLS.find((t) => t.id === activeTool)?.label}`}
            </div>
          )}
        </div>
      </div>
    );
  },
);

export default TradingViewLightweightChart;
