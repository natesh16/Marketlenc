import { Link } from 'react-router-dom';
import { changeClass, money, signedPercent } from '../../../lib/format';
import type { AlgoOverview } from '../../algo-trading/types';

interface PaperTradingSummaryProps {
  overview: AlgoOverview | null;
  loading: boolean;
  error: string;
  onRetry?: () => void;
}

export default function PaperTradingSummary({ overview, loading, error, onRetry }: PaperTradingSummaryProps) {
  const metrics = overview?.metrics;
  const equity = metrics
    ? Number(metrics.availableVirtualCapital) + Number(metrics.usedCapital) + Number(metrics.unrealizedPnL)
    : null;
  const todayPnl = metrics?.todayPnL ?? 0;
  const openPositions = overview?.openPositions.length ?? 0;
  const completedTrades = metrics?.totalTrades ?? 0;

  return (
    <section className="home-panel home-paper-panel" aria-labelledby="home-paper-title">
      <div className="home-panel-head">
        <div className="home-panel-title-row">
          <span className="home-panel-mark" aria-hidden />
          <h2 id="home-paper-title" className="home-panel-title">
            Paper Trading
          </h2>
        </div>
        <span className="home-mini-badge paper">Simulated</span>
      </div>

      {loading && !metrics ? (
        <div className="home-paper-body">
          <span className="skeleton home-skeleton-line w-45" />
          <span className="skeleton home-skeleton-line w-70 tall" />
          <div className="home-skeleton-grid">
            <span className="skeleton home-skeleton-line" />
            <span className="skeleton home-skeleton-line" />
          </div>
        </div>
      ) : !metrics ? (
        <div className="home-empty compact">
          <strong>Paper account unavailable</strong>
          <p>{error || 'The simulated portfolio could not be loaded right now.'}</p>
          {onRetry && (
            <button type="button" className="secondary small" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      ) : (
        <div className="home-paper-body">
          <div className="home-balance">
            <small>Virtual balance</small>
            <strong>{money(equity)}</strong>
            <span className="home-balance-sub">
              Available {money(metrics.availableVirtualCapital)} · Invested {money(metrics.usedCapital)}
            </span>
          </div>

          <div className="home-paper-stats">
            <div className="home-paper-stat">
              <small>Today&apos;s P&amp;L</small>
              <strong className={changeClass(todayPnl)}>{money(todayPnl)}</strong>
              <span className={changeClass(todayPnl)}>{signedPercent(metrics.initialVirtualCapital ? (todayPnl / metrics.initialVirtualCapital) * 100 : 0)}</span>
            </div>
            <div className="home-paper-stat">
              <small>Open positions</small>
              <strong>{openPositions}</strong>
              <span className="muted">{completedTrades} closed</span>
            </div>
          </div>

          <div className="home-paper-foot">
            <span className="home-footnote">Paper account only · no live broker orders</span>
            <Link to="/algo-trading?tab=paper" className="home-panel-link">
              Open desk →
            </Link>
          </div>
        </div>
      )}

      {error && metrics && (
        <p className="home-inline-warning" role="status">
          Paper metrics may be delayed. {error}
        </p>
      )}
    </section>
  );
}
