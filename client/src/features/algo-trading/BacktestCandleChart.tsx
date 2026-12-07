import { useEffect, useRef } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  createChart,
  createSeriesMarkers,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { BacktestRunRecord } from './types';

interface BacktestCandleChartProps {
  candles: BacktestRunRecord['candles'];
  markers: BacktestRunRecord['markers'];
  height?: number;
}

export default function BacktestCandleChart({
  candles,
  markers,
  height = 360,
}: BacktestCandleChartProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !candles.length) return;

    const chart = createChart(host, {
      width: Math.max(280, host.clientWidth),
      height,
      layout: {
        background: { type: ColorType.Solid, color: '#0D151D' },
        textColor: '#94A3B8',
        fontFamily: "'Inter', system-ui, sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.05)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.05)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#4C9AFF', labelBackgroundColor: '#0D151D' },
        horzLine: { color: '#4C9AFF', labelBackgroundColor: '#0D151D' },
      },
      rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.10)' },
      timeScale: { borderColor: 'rgba(255, 255, 255, 0.10)', timeVisible: true, secondsVisible: false },
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#16C784',
      downColor: '#EA3943',
      borderUpColor: '#16C784',
      borderDownColor: '#EA3943',
      wickUpColor: '#16C784',
      wickDownColor: '#EA3943',
    });

    const byTs = new Map<number, { time: UTCTimestamp; open: number; high: number; low: number; close: number }>();
    for (const c of candles) {
      const ms = Date.parse(c.t);
      if (!Number.isFinite(ms)) continue;
      const ts = Math.floor(ms / 1000) as UTCTimestamp;
      byTs.set(ts, { time: ts, open: c.o, high: c.h, low: c.l, close: c.c });
    }
    const sorted = [...byTs.values()].sort((a, b) => a.time - b.time);
    series.setData(sorted);

    const parsedMarkers: SeriesMarker<Time>[] = [];
    for (const m of markers) {
      const ms = Date.parse(m.time);
      if (!Number.isFinite(ms)) continue;
      const ts = Math.floor(ms / 1000) as UTCTimestamp;
      if (!byTs.has(ts)) continue;
      parsedMarkers.push({
        time: ts,
        position: m.position,
        color: m.color,
        shape: m.shape,
        text: m.text,
      });
    }
    parsedMarkers.sort((a, b) => Number(a.time) - Number(b.time));
    createSeriesMarkers(series, parsedMarkers);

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
      chart.remove();
    };
  }, [candles, markers, height]);

  if (!candles.length) {
    return <p className="muted">No historical candles returned for chart overlay.</p>;
  }

  return (
    <div className="algo-tv-box" style={{ height }}>
      <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
