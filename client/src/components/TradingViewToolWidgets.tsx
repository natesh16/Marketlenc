import { useMemo } from 'react';
import { toTradingViewInterval, toTradingViewSymbol, type TradingViewExchange } from './TradingViewChart';

interface TradingViewEmbedProps {
  scriptUrl: string;
  config: Record<string, unknown>;
  height: number;
  className?: string;
}

function TradingViewEmbed({ scriptUrl, config, height, className = '' }: TradingViewEmbedProps) {
  const serialized = useMemo(() => JSON.stringify(config), [config]);
  const srcDoc = useMemo(
    () => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <base target="_blank" />
    <style>
      html, body { margin: 0; padding: 0; height: 100%; background: #131722; color-scheme: dark; }
      .tradingview-widget-container { width: 100%; height: 100%; background: #131722; }
      .tradingview-widget-container__widget { width: 100%; height: 100%; }
    </style>
  </head>
  <body>
    <div class="tradingview-widget-container">
      <div class="tradingview-widget-container__widget"></div>
      <script type="text/javascript" src="${scriptUrl}" async>${serialized}<\/script>
    </div>
  </body>
</html>`,
    [scriptUrl, serialized],
  );

  return (
    <div className={`tv-widget-box ${className}`.trim()} style={{ height }}>
      <iframe
        title="TradingView widget"
        srcDoc={srcDoc}
        style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
      />
    </div>
  );
}

interface SymbolWidgetProps {
  symbol: string;
  exchange?: TradingViewExchange | 'MCX';
  interval?: string;
  height?: number;
}

export function TradingViewSymbolInfoWidget({
  symbol,
  exchange = 'BSE',
  height = 190,
}: SymbolWidgetProps) {
  const tvSymbol = toTradingViewSymbol(symbol, exchange);
  return (
    <TradingViewEmbed
      scriptUrl="https://s3.tradingview.com/external-embedding/embed-widget-symbol-info.js"
      height={height}
      config={{
        symbol: tvSymbol,
        width: '100%',
        locale: 'en',
        colorTheme: 'dark',
        isTransparent: false,
      }}
    />
  );
}

export function TradingViewTechnicalAnalysisWidget({
  symbol,
  exchange = 'BSE',
  interval = '5m',
  height = 420,
}: SymbolWidgetProps) {
  const tvSymbol = toTradingViewSymbol(symbol, exchange);
  const tvInterval = toTradingViewInterval(interval);
  const mappedInterval =
    tvInterval === 'D' ? '1D' : tvInterval === '60' ? '1h' : `${tvInterval}m`;

  return (
    <TradingViewEmbed
      scriptUrl="https://s3.tradingview.com/external-embedding/embed-widget-technical-analysis.js"
      height={height}
      config={{
        interval: mappedInterval,
        width: '100%',
        isTransparent: false,
        height: '100%',
        symbol: tvSymbol,
        showIntervalTabs: true,
        displayMode: 'single',
        locale: 'en',
        colorTheme: 'dark',
      }}
    />
  );
}

export function TradingViewFinancialsWidget({
  symbol,
  exchange = 'BSE',
  height = 480,
}: SymbolWidgetProps) {
  const tvSymbol = toTradingViewSymbol(symbol, exchange);
  return (
    <TradingViewEmbed
      scriptUrl="https://s3.tradingview.com/external-embedding/embed-widget-financials.js"
      height={height}
      config={{
        isTransparent: false,
        largeChartUrl: '',
        displayMode: 'regular',
        width: '100%',
        height: '100%',
        colorTheme: 'dark',
        symbol: tvSymbol,
        locale: 'en',
      }}
    />
  );
}

export function TradingViewProfileWidget({
  symbol,
  exchange = 'BSE',
  height = 340,
}: SymbolWidgetProps) {
  const tvSymbol = toTradingViewSymbol(symbol, exchange);
  return (
    <TradingViewEmbed
      scriptUrl="https://s3.tradingview.com/external-embedding/embed-widget-symbol-profile.js"
      height={height}
      config={{
        width: '100%',
        height: '100%',
        isTransparent: false,
        colorTheme: 'dark',
        symbol: tvSymbol,
        locale: 'en',
      }}
    />
  );
}

export function TradingViewIndiaScreenerWidget({ height = 460 }: { height?: number }) {
  return (
    <TradingViewEmbed
      scriptUrl="https://s3.tradingview.com/external-embedding/embed-widget-screener.js"
      height={height}
      config={{
        width: '100%',
        height: '100%',
        defaultColumn: 'overview',
        defaultScreen: 'most_capitalized',
        market: 'india',
        showToolbar: true,
        colorTheme: 'dark',
        locale: 'en',
        isTransparent: false,
      }}
    />
  );
}
