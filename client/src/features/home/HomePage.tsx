import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useLiveQuotes } from '../../hooks/useLiveQuotes';
import { useMarketStatus } from '../../hooks/useMarket';
import { api } from '../../lib/api';
import { relativeTime } from '../../lib/format';
import type { WatchlistItem } from '../../lib/types';
import type { AlgoOverview } from '../algo-trading/types';
import BullionSummaryCard from './components/BullionSummaryCard';
import GlobalStockSearch from './components/GlobalStockSearch';
import MarketClock from './components/MarketClock';
import MarketIndicesStrip from './components/MarketIndicesStrip';
import MarketNewsPanel from './components/MarketNewsPanel';
import NseIntelligencePanel from './components/NseIntelligencePanel';
import PaperTradingSummary from './components/PaperTradingSummary';
import StrategyPerformancePanel from './components/StrategyPerformancePanel';
import WatchlistModal from './components/WatchlistModal';
import WatchlistPanel from './components/WatchlistPanel';
import './home-dashboard.css';

const STATE_LABELS: Record<string, string> = {
  OPEN: 'Market open',
  PRE_OPEN: 'Pre-open',
  CLOSED: 'Market closed',
  HOLIDAY: 'Holiday',
};

export default function HomePage() {
  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [overview, setOverview] = useState<AlgoOverview | null>(null);
  const [watchlistLoading, setWatchlistLoading] = useState(true);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [watchlistError, setWatchlistError] = useState('');
  const [overviewError, setOverviewError] = useState('');
  const [manageOpen, setManageOpen] = useState(false);
  const [panelsOpen, setPanelsOpen] = useState(true);

  const location = useLocation();
  const { status } = useMarketStatus();
  const state = status?.state ?? 'CLOSED';

  // Deep links such as /#watchlist always reveal the panel that owns the anchor.
  useEffect(() => {
    if (location.hash === '#watchlist') setPanelsOpen(true);
  }, [location.hash]);

  const load = useCallback(async () => {
    const [watchlistResult, overviewResult] = await Promise.allSettled([
      api.get<{ items: WatchlistItem[] }>('/watchlist'),
      api.get<AlgoOverview>('/algo-trading/overview'),
    ]);

    if (watchlistResult.status === 'fulfilled') {
      setItems(watchlistResult.value.items ?? []);
      setWatchlistError('');
    } else {
      const reason = watchlistResult.reason;
      setWatchlistError(reason instanceof Error ? reason.message : 'Could not load watchlist');
    }
    setWatchlistLoading(false);

    if (overviewResult.status === 'fulfilled') {
      setOverview(overviewResult.value);
      setOverviewError('');
    } else {
      const reason = overviewResult.reason;
      setOverviewError(reason instanceof Error ? reason.message : 'Could not load paper trading metrics');
    }
    setOverviewLoading(false);
  }, []);

  const { refresh, lastUpdatedAt, rateLimitedUntil } = useAutoRefresh(load, {
    intervalMs: 60_000,
    staleAfterMs: 20_000,
  });

  const symbols = useMemo(() => items.map((item) => item.symbol), [items]);
  const {
    quotes,
    connected,
    mode,
    error: liveError,
    lastAt,
    refreshNow,
  } = useLiveQuotes(symbols, symbols.length > 0, 2_000);

  const refreshAll = useCallback(() => {
    void refresh();
    void refreshNow();
  }, [refresh, refreshNow]);

  const rateLimited = Boolean(rateLimitedUntil && Date.now() < rateLimitedUntil);

  return (
    <div className="home-screen">
      <header className="home-topbar">
        <div className="home-market-meta">
          <span className="home-kicker">MarketLens terminal</span>
          <div className="home-market-state">
            <span className={`market-dot ${state.toLowerCase()}`} aria-hidden />
            <strong>{STATE_LABELS[state] ?? state}</strong>
            <small>
              {status?.market_data?.provider ?? 'Market data'}
              {status?.market_data?.delay_seconds
                ? ` · ~${Math.round(Number(status.market_data.delay_seconds) / 60)} min delay`
                : ''}
            </small>
          </div>
        </div>

        <GlobalStockSearch watchlistSymbols={symbols} />

        <MarketClock state={state} />
      </header>

      <div className="home-panels-bar">
        <button
          type="button"
          className="home-panels-toggle"
          aria-expanded={panelsOpen}
          aria-controls="home-panel-grid"
          onClick={() => setPanelsOpen((value) => !value)}
        >
          {panelsOpen ? 'Collapse panels' : 'Expand panels'}
        </button>
        <span className="home-sync-note">
          {lastUpdatedAt ? `Panels synced ${relativeTime(lastUpdatedAt)}` : 'Loading panels…'}
          {rateLimited ? ' · rate limit reached' : ''}
        </span>
        <button type="button" className="home-sync-button" onClick={refreshAll}>
          Refresh panels
        </button>
      </div>

      <div id="home-panel-grid" className={`home-overview-stack${panelsOpen ? '' : ' panels-collapsed'}`}>
        <div className="home-market-band">
          <MarketIndicesStrip />
          <BullionSummaryCard />
          <NseIntelligencePanel />
        </div>

        <div className="home-workspace-grid">
          <WatchlistPanel
            items={items}
            quotes={quotes}
            loading={watchlistLoading}
            error={watchlistError}
            connected={connected}
            mode={mode}
            lastAt={lastAt}
            liveError={liveError}
            onRefresh={refreshAll}
            onManage={() => setManageOpen(true)}
            marketState={state}
          />

          <MarketNewsPanel />

          <div className="home-col home-col-desk">
            <PaperTradingSummary
              overview={overview}
              loading={overviewLoading}
              error={overviewError}
              onRetry={refreshAll}
            />
            <StrategyPerformancePanel
              overview={overview}
              loading={overviewLoading}
              error={overviewError}
              onRetry={refreshAll}
            />
          </div>
        </div>
      </div>

      <WatchlistModal
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        items={items}
        quotes={quotes}
        onChanged={load}
      />
    </div>
  );
}
