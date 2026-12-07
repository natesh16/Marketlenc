import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { money } from '../../lib/format';

export interface VisualizerOverlaySeries {
  key: string;
  label: string;
  color: string;
  dashed?: boolean;
  data: Array<{ t: string; v: number }>;
}

export interface VisualizerSubpaneData {
  rsi?: { key: string; label: string; data: Array<{ t: string; v: number }> };
  macd?: {
    macd: Array<{ t: string; v: number }>;
    signal: Array<{ t: string; v: number }>;
    histogram: Array<{ t: string; v: number }>;
  };
}

export interface VisualizerMarker {
  time: string;
  position: 'aboveBar' | 'belowBar';
  color: string;
  shape: 'arrowUp' | 'arrowDown';
  text: string;
}

export interface VisualizerTrade {
  side: 'LONG' | 'SHORT';
  qty: number;
  signal_time?: string;
  signal_price?: number;
  entry_time: string;
  entry_price: number;
  exit_time: string;
  exit_price: number;
  stop_loss?: number | null;
  target?: number | null;
  net_pnl: number;
  return_pct: number;
  exit_reason: string;
  holding_bars?: number;
}

interface StrategyChartVisualizerProps {
  symbol: string;
  candles: Array<{ t: string; o: number; h: number; l: number; c: number; v?: number | null }>;
  overlaySeries: VisualizerOverlaySeries[];
  subpaneSeries?: VisualizerSubpaneData;
  markers: VisualizerMarker[];
  focusedTrade?: VisualizerTrade | null;
  stopLossPrice?: number | null;
  targetPrice?: number | null;
  entryPrice?: number | null;
  height?: number;
}

function toTs(iso: string): UTCTimestamp | null {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? (Math.floor(ms / 1000) as UTCTimestamp) : null;
}

export default function StrategyChartVisualizer({
  symbol,
  candles,
  overlaySeries,
  subpaneSeries,
  markers,
  focusedTrade,
  stopLossPrice,
  targetPrice,
  entryPrice,
  height = 440,
}: StrategyChartVisualizerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(new Set());
  const [fullscreen, setFullscreen] = useState(false);

  const hasRsi = Boolean(subpaneSeries?.rsi && subpaneSeries.rsi.data.length > 0 && !hiddenKeys.has('rsi'));
  const hasMacd = Boolean(subpaneSeries?.macd && subpaneSeries.macd.macd.length > 0 && !hiddenKeys.has('macd'));
  const totalHeight = (fullscreen ? 620 : height) + (hasRsi ? 110 : 0) + (hasMacd ? 120 : 0);

  const candlePoints = useMemo(() => {
    const byTs = new Map<number, { time: UTCTimestamp; open: number; high: number; low: number; close: number; volume: number }>();
    for (const c of candles) {
      const ts = toTs(c.t);
      if (ts == null) continue;
      byTs.set(ts, {
        time: ts,
        open: c.o,
        high: c.h,
        low: c.l,
        close: c.c,
        volume: Number(c.v ?? 0),
      });
    }
    return [...byTs.values()].sort((a, b) => a.time - b.time);
  }, [candles]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !candlePoints.length) return;

    const chart = createChart(host, {
      width: Math.max(280, host.clientWidth),
      height: totalHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#0D151D' },
        textColor: '#94A3B8',
        fontFamily: "'Inter', system-ui, sans-serif",
        fontSize: 11,
        panes: { separatorColor: 'rgba(255, 255, 255, 0.08)', separatorHoverColor: '#16C784', enableResize: true },
      },
      grid: { vertLines: { color: 'rgba(255, 255, 255, 0.05)' }, horzLines: { color: 'rgba(255, 255, 255, 0.05)' } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#4C9AFF', labelBackgroundColor: '#0D151D' },
        horzLine: { color: '#4C9AFF', labelBackgroundColor: '#0D151D' },
      },
      rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.10)', scaleMargins: { top: 0.08, bottom: 0.2 } },
      timeScale: { borderColor: 'rgba(255, 255, 255, 0.10)', timeVisible: true, secondsVisible: false, rightOffset: 4 },
      localization: {
        locale: 'en-IN',
        priceFormatter: (p: number) => `₹${p.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#16C784',
      downColor: '#EA3943',
      borderUpColor: '#16C784',
      borderDownColor: '#EA3943',
      wickUpColor: '#16C784',
      wickDownColor: '#EA3943',
    });
    candleSeries.setData(candlePoints.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));

    const volSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'vol',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volSeries.setData(
      candlePoints.map((pt) => ({
        time: pt.time,
        value: pt.volume,
        color: pt.close >= pt.open ? 'rgba(22, 199, 132, 0.32)' : 'rgba(234, 57, 67, 0.32)',
      })),
    );

    // Configured overlay lines ONLY
    for (const ov of overlaySeries) {
      if (hiddenKeys.has(ov.key)) continue;
      const line = chart.addSeries(LineSeries, {
        color: ov.color,
        lineWidth: 2,
        lineStyle: ov.dashed ? LineStyle.Dashed : LineStyle.Solid,
        priceLineVisible: false,
        lastValueVisible: true,
        title: ov.label,
      });
      const pts = new Map<number, number>();
      for (const p of ov.data) {
        const ts = toTs(p.t);
        if (ts != null) pts.set(ts, p.v);
      }
      line.setData(
        [...pts.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([t, v]) => ({ time: t as UTCTimestamp, value: v })),
      );
    }

    // Buy / Sell / Stop-Loss / Target markers
    const candleTsSet = new Set(candlePoints.map((c) => Number(c.time)));
    const parsedMarkers: SeriesMarker<Time>[] = [];
    for (const m of markers) {
      const ts = toTs(m.time);
      if (ts == null) continue;
      // Snap to nearest candle timestamp if exact match isn't present
      let targetTs = Number(ts);
      if (!candleTsSet.has(targetTs) && candlePoints.length > 0) {
        let best = Number(candlePoints[0].time);
        let bestDist = Math.abs(best - targetTs);
        for (const c of candlePoints) {
          const d = Math.abs(Number(c.time) - targetTs);
          if (d < bestDist) {
            bestDist = d;
            best = Number(c.time);
          }
        }
        targetTs = best;
      }
      parsedMarkers.push({
        time: targetTs as UTCTimestamp,
        position: m.position,
        color: m.color,
        shape: m.shape,
        text: m.text,
      });
    }
    parsedMarkers.sort((a, b) => Number(a.time) - Number(b.time));
    createSeriesMarkers(candleSeries, parsedMarkers);

    // Entry-to-exit connection line when inspecting a specific trade
    if (focusedTrade) {
      const t1 = toTs(focusedTrade.entry_time);
      const t2 = toTs(focusedTrade.exit_time);
      if (t1 != null && t2 != null && t1 !== t2) {
        const conn = chart.addSeries(LineSeries, {
          color: focusedTrade.net_pnl >= 0 ? '#34d399' : '#f87171',
          lineWidth: 2,
          lineStyle: LineStyle.Dotted,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        const pair = [
          { time: t1, value: focusedTrade.entry_price },
          { time: t2, value: focusedTrade.exit_price },
        ].sort((a, b) => a.time - b.time);
        conn.setData(pair);
      }
    }

    // RSI / MACD panes ONLY when configured
    chart.panes()[0]?.setStretchFactor(hasRsi || hasMacd ? 3.2 : 1);
    if (hasRsi && subpaneSeries?.rsi) {
      const rsiPane = chart.addPane();
      rsiPane.setStretchFactor(1);
      const rsiLine = rsiPane.addSeries(LineSeries, {
        color: '#a78bfa',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
        title: subpaneSeries.rsi.label,
      });
      rsiLine.createPriceLine({ price: 70, color: '#EA3943', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'OB' });
      rsiLine.createPriceLine({ price: 30, color: '#16C784', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'OS' });
      const rMap = new Map<number, number>();
      for (const p of subpaneSeries.rsi.data) {
        const ts = toTs(p.t);
        if (ts != null) rMap.set(ts, p.v);
      }
      rsiLine.setData([...rMap.entries()].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ time: t as UTCTimestamp, value: v })));
    }

    if (hasMacd && subpaneSeries?.macd) {
      const macdPane = chart.addPane();
      macdPane.setStretchFactor(1.1);
      const hist = macdPane.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false });
      const mLine = macdPane.addSeries(LineSeries, { color: '#60a5fa', lineWidth: 2, priceLineVisible: false, title: 'MACD' });
      const sLine = macdPane.addSeries(LineSeries, { color: '#fb923c', lineWidth: 1, priceLineVisible: false, title: 'Signal' });

      const mapPts = (arr: Array<{ t: string; v: number }>) => {
        const m = new Map<number, number>();
        for (const p of arr) {
          const ts = toTs(p.t);
          if (ts != null) m.set(ts, p.v);
        }
        return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ time: t as UTCTimestamp, value: v }));
      };
      mLine.setData(mapPts(subpaneSeries.macd.macd));
      sLine.setData(mapPts(subpaneSeries.macd.signal));
      hist.setData(
        mapPts(subpaneSeries.macd.histogram).map((pt) => ({
          ...pt,
          color: pt.value >= 0 ? 'rgba(22, 199, 132, 0.6)' : 'rgba(234, 57, 67, 0.6)',
        })),
      );
    }

    chartRef.current = chart;
    mainSeriesRef.current = candleSeries;
    chart.timeScale().fitContent();

    const resize = () => {
      if (!host) return;
      const w = Math.floor(host.clientWidth);
      if (w > 180) chart.applyOptions({ width: w });
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(host);

    return () => {
      ro?.disconnect();
      priceLinesRef.current = [];
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
    };
  }, [candlePoints, overlaySeries, subpaneSeries, markers, focusedTrade, hiddenKeys, hasRsi, hasMacd, totalHeight]);

  // Price lines for Entry / Stop-Loss / Target + automatic zoom to focusedTrade
  useEffect(() => {
    const series = mainSeriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;

    for (const line of priceLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // Recreated series.
      }
    }
    priceLinesRef.current = [];

    const addLine = (price: number | null | undefined, color: string, title: string) => {
      if (price == null || !Number.isFinite(price)) return;
      priceLinesRef.current.push(
        series.createPriceLine({
          price,
          color,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title,
        }),
      );
    };

    const ePrice = focusedTrade?.entry_price ?? entryPrice;
    const sPrice = focusedTrade?.stop_loss ?? stopLossPrice;
    const tPrice = focusedTrade?.target ?? targetPrice;
    addLine(ePrice, '#4C9AFF', 'ENTRY');
    addLine(sPrice, '#EA3943', 'STOP LOSS');
    addLine(tPrice, '#16C784', 'TARGET');

    if (focusedTrade && candlePoints.length > 0) {
      const tEntry = toTs(focusedTrade.entry_time);
      const tExit = toTs(focusedTrade.exit_time);
      if (tEntry != null && tExit != null) {
        const pad = 12 * (candlePoints.length > 1 ? Number(candlePoints[1].time) - Number(candlePoints[0].time) : 300);
        const from = Math.min(Number(tEntry), Number(tExit)) - pad;
        const to = Math.max(Number(tEntry), Number(tExit)) + pad;
        try {
          chart.timeScale().setVisibleRange({
            from: from as UTCTimestamp,
            to: to as UTCTimestamp,
          });
        } catch {
          chart.timeScale().fitContent();
        }
      }
    }
  }, [focusedTrade, entryPrice, stopLossPrice, targetPrice, candlePoints]);

  function toggleVisibility(key: string) {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div className={`algo-visualizer-wrap ${fullscreen ? 'fullscreen' : ''}`}>
      <div className="algo-viz-toolbar">
        <div className="chart-overlays">
          <strong style={{ fontSize: 12, color: '#e2e8f0' }}>{symbol}</strong>
          {overlaySeries.map((ov) => (
            <button
              key={ov.key}
              type="button"
              className={`overlay-chip ${hiddenKeys.has(ov.key) ? '' : 'on'}`}
              style={{ borderColor: ov.color }}
              onClick={() => toggleVisibility(ov.key)}
            >
              {ov.label}
            </button>
          ))}
          {subpaneSeries?.rsi && (
            <button
              type="button"
              className={`overlay-chip rsi ${hiddenKeys.has('rsi') ? '' : 'on'}`}
              onClick={() => toggleVisibility('rsi')}
            >
              {subpaneSeries.rsi.label}
            </button>
          )}
          {subpaneSeries?.macd && (
            <button
              type="button"
              className={`overlay-chip macd ${hiddenKeys.has('macd') ? '' : 'on'}`}
              onClick={() => toggleVisibility('macd')}
            >
              MACD
            </button>
          )}
        </div>
        <div className="chart-zoom-controls">
          <button type="button" className="secondary small" onClick={() => chartRef.current?.timeScale().fitContent()}>
            Fit All
          </button>
          <button type="button" className="secondary small" onClick={() => setFullscreen((f) => !f)}>
            {fullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
        </div>
      </div>

      {focusedTrade && (
        <div className="algo-trade-banner">
          <span>
            Focused Trade: <strong>{focusedTrade.side} x{focusedTrade.qty}</strong> · Entry{' '}
            <strong>{money(focusedTrade.entry_price)}</strong> → Exit <strong>{money(focusedTrade.exit_price)}</strong>
          </span>
          <span className={focusedTrade.net_pnl >= 0 ? 'positive' : 'negative'}>
            Realized P&amp;L: <strong className={focusedTrade.net_pnl >= 0 ? 'positive' : 'negative'}>{money(focusedTrade.net_pnl)}</strong> ({focusedTrade.exit_reason})
          </span>
        </div>
      )}

      {candlePoints.length === 0 ? (
        <p className="muted" style={{ padding: 16 }}>
          Click &quot;Preview Signals on Chart&quot; or &quot;Run Backtest&quot; to render TradingView strategy visualization.
        </p>
      ) : (
        <div className="algo-tv-box" style={{ height: totalHeight }}>
          <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
        </div>
      )}
    </div>
  );
}
