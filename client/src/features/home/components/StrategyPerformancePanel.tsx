import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { changeClass, money } from '../../../lib/format';
import type { AlgoOverview } from '../../algo-trading/types';

interface StrategyPerformancePanelProps {
  overview: AlgoOverview | null;
  loading: boolean;
  error: string;
  onRetry?: () => void;
}

function buildSparkline(values: number[]): { points: string; color: string } {
  if (values.length < 2) return { points: '', color: '#64748B' };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values
    .map((value, index) => {
      const x = 2 + (index / (values.length - 1)) * 116;
      const y = 30 - ((value - min) / span) * 26;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return { points, color: values[values.length - 1] >= values[0] ? '#16C784' : '#EA3943' };
}

export default function StrategyPerformancePanel({ overview, loading, error, onRetry }: StrategyPerformancePanelProps) {
  const metrics = overview?.metrics;
  const combinedPnl = metrics ? Number(metrics.totalRealizedPnL) + Number(metrics.unrealizedPnL) : 0;
  const runningPaper =
    overview?.strategyBreakdown.filter((item) => item.executionMode === 'PAPER' && item.status === 'ACTIVE').length ?? 0;

  const equitySeries = useMemo(() => {
    if (!metrics) return [];
    const closed = (overview?.closedPositions ?? [])
      .filter((position) => position.closedAt)
      .slice()
      .sort((a, b) => Date.parse(a.closedAt ?? '') - Date.parse(b.closedAt ?? ''));
    if (closed.length === 0) return [];
    let equity = Number(metrics.initialVirtualCapital) || 0;
    return closed.map((position) => {
      equity += Number(position.realizedPnL ?? 0);
      return equity;
    });
  }, [overview, metrics]);

  const sparkline = useMemo(() => buildSparkline(equitySeries), [equitySeries]);

  return (
    <section className="home-panel home-strategy-panel" aria-labelledby="home-strategy-title">
      <div className="home-panel-head">
        <div className="home-panel-title-row">
          <span className="home-panel-mark" aria-hidden />
          <h2 id="home-strategy-title" className="home-panel-title">
            Strategy Performance
          </h2>
        </div>
        <span className="home-mini-badge paper">Paper</span>
      </div>

      {loading && !metrics ? (
        <div className="home-paper-body">
          <span className="skeleton home-skeleton-line w-55" />
          <div className="home-skeleton-grid">
            <span className="skeleton home-skeleton-line" />
            <span className="skeleton home-skeleton-line" />
            <span className="skeleton home-skeleton-line" />
            <span className="skeleton home-skeleton-line" />
          </div>
        </div>
      ) : !metrics ? (
        <div className="home-empty compact">
          <strong>Strategy metrics unavailable</strong>
          <p>{error || 'The paper strategy engine could not be reached.'}</p>
          {onRetry && (
            <button type="button" className="secondary small" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      ) : (
        <div className="home-strategy-body">
          <div className="home-strategy-hero">
            <div>
              <small>Combined simulated P&amp;L</small>
              <strong className={changeClass(combinedPnl)}>{money(combinedPnl)}</strong>
              <span className="home-strategy-sub">
                Realized <span className={changeClass(metrics.totalRealizedPnL)}>{money(metrics.totalRealizedPnL)}</span> · Open{' '}
                <span className={changeClass(metrics.unrealizedPnL)}>{money(metrics.unrealizedPnL)}</span>
              </span>
            </div>
            {sparkline.points ? (
              <svg className="home-sparkline" viewBox="0 0 120 34" role="img" aria-label="Paper equity progression">
                <polyline
                  fill="none"
                  stroke={sparkline.color}
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={sparkline.points}
                />
              </svg>
            ) : (
              <span className="home-sparkline-empty">No trade history</span>
            )}
          </div>

          <div className="home-strategy-grid">
            <div>
              <small>Active strategies</small>
              <strong>{metrics.activeStrategies}</strong>
              <span>{metrics.totalStrategies} total</span>
            </div>
            <div>
              <small>Running paper</small>
              <strong>{runningPaper}</strong>
              <span>{metrics.paperStrategies} paper configured</span>
            </div>
            <div>
              <small>Win rate</small>
              <strong>{Number(metrics.winRate).toFixed(1)}%</strong>
              <span>Closed paper trades</span>
            </div>
            <div>
              <small>Completed trades</small>
              <strong>{metrics.totalTrades}</strong>
              <span>{overview?.openPositions.length ?? 0} open</span>
            </div>
          </div>

          <div className="home-panel-foot">
            <span className="home-footnote">Paper strategies only · simulated performance</span>
            <Link to="/algo-trading" className="home-panel-link">
              Algo desk →
            </Link>
          </div>
        </div>
      )}

      {error && metrics && (
        <p className="home-inline-warning" role="status">
          Strategy metrics may be delayed. {error}
        </p>
      )}
    </section>
  );
}
