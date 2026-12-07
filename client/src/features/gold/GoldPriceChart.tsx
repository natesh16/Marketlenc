import { useEffect, useRef } from 'react';
import { CandlestickSeries, ColorType, createChart, LineSeries, type UTCTimestamp } from 'lightweight-charts';

export interface GoldCandle { t: string; o: number; h: number; l: number; c: number; v?: number | null }

export default function GoldPriceChart({ candles, symbol, height = 390, support, resistance }: { candles: GoldCandle[]; symbol: string; height?: number; support?: number | null; resistance?: number | null }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = host.current;
    if (!node || candles.length === 0) return;
    const chart = createChart(node, {
      width: node.clientWidth, height,
      layout: { background: { type: ColorType.Solid, color: 'rgba(8,13,18,0)' }, textColor: '#a5b4c7', attributionLogo: false },
      grid: { vertLines: { color: 'rgba(255,255,255,.045)' }, horzLines: { color: 'rgba(255,255,255,.045)' } },
      rightPriceScale: { borderColor: 'rgba(255,255,255,.1)' }, timeScale: { borderColor: 'rgba(255,255,255,.1)', timeVisible: true, secondsVisible: false },
      crosshair: { vertLine: { color: 'rgba(76,154,255,.4)' }, horzLine: { color: 'rgba(76,154,255,.4)' } },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#16c784', downColor: '#ea3943', borderUpColor: '#16c784', borderDownColor: '#ea3943', wickUpColor: '#16c784', wickDownColor: '#ea3943',
    });
    const data = candles.flatMap((bar) => {
      const time = Math.floor(Date.parse(bar.t) / 1000);
      return Number.isFinite(time) ? [{ time: time as UTCTimestamp, open: bar.o, high: bar.h, low: bar.l, close: bar.c }] : [];
    }).sort((a,b) => Number(a.time)-Number(b.time));
    series.setData(data);
    for (const [period, color] of [[20,'#f5b942'],[50,'#4c9aff'],[200,'#9b8afb']] as Array<[number,string]>) {
      const alpha=2/(period+1); let ema: number | null=null;
      const points=data.flatMap((bar)=>{ ema=ema==null?bar.close:bar.close*alpha+ema*(1-alpha); return data.indexOf(bar)>=period-1?[{time:bar.time,value:ema}]:[]; });
      if (points.length) { const line=chart.addSeries(LineSeries,{color,lineWidth:1,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false}); line.setData(points); }
    }
    if (support != null) series.createPriceLine({ price:support, color:'#16c784', lineStyle:2, lineWidth:1, title:'Support' });
    if (resistance != null) series.createPriceLine({ price:resistance, color:'#ea3943', lineStyle:2, lineWidth:1, title:'Resistance' });
    chart.timeScale().fitContent();
    const observer = new ResizeObserver((entries) => { if (entries[0]) chart.applyOptions({ width: entries[0].contentRect.width }); });
    observer.observe(node);
    return () => { observer.disconnect(); chart.remove(); };
  }, [candles, height, symbol, support, resistance]);
  if (!candles.length) return <div className="gold-chart-empty">No provider candles available for this instrument and timeframe.</div>;
  return <div ref={host} className="gold-price-chart" role="img" aria-label={`${symbol} historical candlestick chart`} />;
}
