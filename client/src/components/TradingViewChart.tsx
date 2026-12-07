import { useMemo } from 'react';

export type TradingViewExchange = 'BSE' | 'NSE' | 'MCX';

export function toTradingViewSymbol(symbol: string, exchange: TradingViewExchange = 'BSE'): string {
  const clean = symbol.trim().toUpperCase();
  if (clean === '^NSEI') return 'NSE:NIFTY';
  if (clean === '^BSESN') return 'BSE:SENSEX';
  if (clean === '^NSEBANK') return 'NSE:BANKNIFTY';
  if (clean === '^CNXIT') return 'NSE:CNXIT';
  if (clean === '^INDIAVIX') return 'NSE:INDIAVIX';
  if (clean.endsWith('.BO')) return `BSE:${clean.slice(0, -3)}`;
  if (clean.endsWith('.NS')) return `${exchange}:${clean.slice(0, -3)}`;
  return `${exchange}:${clean}`;
}

export function toTradingViewInterval(interval: string): string {
  switch (interval) {
    case '1m':
      return '1';
    case '5m':
      return '5';
    case '15m':
      return '15';
    case '30m':
      return '30';
    case '1h':
      return '60';
    case '1d':
      return 'D';
    default:
      return '5';
  }
}

interface TradingViewChartProps {
  symbol: string;
  exchange?: TradingViewExchange;
  interval?: string;
  height?: number;
}

export default function TradingViewChart({
  symbol,
  exchange = 'BSE',
  interval = '5m',
  height = 460,
}: TradingViewChartProps) {
  const tvSymbol = toTradingViewSymbol(symbol, exchange);
  const tvInterval = toTradingViewInterval(interval);

  const srcDoc = useMemo(() => {
    const config = JSON.stringify({
      autosize: true,
      symbol: tvSymbol,
      interval: tvInterval,
      timezone: 'Asia/Kolkata',
      theme: 'dark',
      style: '1',
      locale: 'en',
      allow_symbol_change: true,
      hide_side_toolbar: false,
      hide_top_toolbar: false,
      hide_legend: false,
      withdateranges: true,
      details: true,
      hotlist: true,
      calendar: true,
      save_image: true,
      show_popup_button: true,
      popup_width: '1200',
      popup_height: '760',
      studies: ['STD;VWAP', 'STD;RSI', 'STD;MACD'],
      support_host: 'https://www.tradingview.com',
    });
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <base target="_blank" />
    <style>
      html, body { margin: 0; padding: 0; height: 100%; background: #0D151D; color-scheme: dark; }
      .tradingview-widget-container, .tradingview-widget-container__widget { width: 100%; height: 100%; }
    </style>
  </head>
  <body>
    <div class="tradingview-widget-container">
      <div class="tradingview-widget-container__widget"></div>
      <script type="text/javascript" src="https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js" async>${config}<\/script>
    </div>
  </body>
</html>`;
  }, [tvSymbol, tvInterval]);

  return (
    <div className="tv-chart-shell" style={{ height }}>
      <iframe
        title={`TradingView chart ${tvSymbol}`}
        srcDoc={srcDoc}
        style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
      />
    </div>
  );
}
