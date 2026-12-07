import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, apiUrl } from '../../lib/api';
import { changeClass, formatDateTime, money, relativeTime } from '../../lib/format';
import { useToast } from '../../components/ToastContext';
import BacktestingPanel from './BacktestingPanel';
import PaperTradingPanel from './PaperTradingPanel';
import RiskAndBrokerPanel from './RiskAndBrokerPanel';
import StrategyBuilderPanel from './StrategyBuilderPanel';
import type {
  AlgoOverview,
  AlgoStrategy,
  BrokerStatusItem,
  StrategyTemplate,
  TradingAuditItem,
} from './types';

type AlgoTab = 'dashboard' | 'builder' | 'backtest' | 'paper' | 'risk';

export default function AlgoTradingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTabParam = searchParams.get('tab');
  const resolvedTab: AlgoTab =
    initialTabParam === 'builder' ||
      initialTabParam === 'backtest' ||
      initialTabParam === 'paper' ||
      initialTabParam === 'risk'
      ? initialTabParam
      : 'dashboard';
  const [tab, setTab] = useState<AlgoTab>(resolvedTab);

  useEffect(() => {
    const p = searchParams.get('tab');
    if (p === 'builder' || p === 'backtest' || p === 'paper' || p === 'risk') {
      setTab(p);
    } else if (!p) {
      setTab('dashboard');
    }
  }, [searchParams]);
  const [overview, setOverview] = useState<AlgoOverview | null>(null);
  const [strategies, setStrategies] = useState<AlgoStrategy[]>([]);
  const [templates, setTemplates] = useState<StrategyTemplate[]>([]);
  const [brokers, setBrokers] = useState<BrokerStatusItem[]>([]);
  const [audits, setAudits] = useState<TradingAuditItem[]>([]);
  const [backtestTarget, setBacktestTarget] = useState<AlgoStrategy | null>(null);
  const [closedTrades, setClosedTrades] = useState<Array<{ exitDate: string; netPnL: number; strategyName: string }>>([]);
  const [sseConnected, setSseConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { pushToast } = useToast();

  const loadAll = useCallback(async (refreshPrices = false) => {
    try {
      const [ov, strats, tpls, brk, logs, histTrades] = await Promise.all([
        api.get<AlgoOverview>(`/algo-trading/overview${refreshPrices ? '?refresh=true' : ''}`),
        api.get<{ strategies: AlgoStrategy[] }>('/algo-trading/strategies'),
        api.get<{ templates: StrategyTemplate[] }>('/algo-trading/templates'),
        api.get<{ brokers: BrokerStatusItem[] }>('/algo-trading/brokers'),
        api.get<{ logs: TradingAuditItem[] }>('/algo-trading/audit-logs'),
        api.get<{ trades: Array<{ exitDate: string; netPnL: number; strategyName: string }> }>('/algo-trading/history/trades?limit=40').catch(() => ({ trades: [] })),
      ]);
      setOverview(ov);
      setStrategies(strats.strategies ?? []);
      setTemplates(tpls.templates ?? []);
      setBrokers(brk.brokers ?? []);
      setAudits(logs.logs ?? []);
      setClosedTrades(histTrades.trades ?? []);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load algorithmic trading workspace');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  useEffect(() => {
    const source = new EventSource(apiUrl('/algo-trading/stream'));
    source.onopen = () => setSseConnected(true);
    source.onerror = () => setSseConnected(false);

    source.addEventListener('overview', (evt: MessageEvent) => {
      try {
        const next = JSON.parse(evt.data) as AlgoOverview;
        setOverview(next);
      } catch {
        // Ignore malformed SSE payloads.
      }
    });

    source.addEventListener('algo_event', (evt: MessageEvent) => {
      try {
        const ev = JSON.parse(evt.data) as {
          category?: string;
          action?: string;
          severity?: 'info' | 'warning' | 'critical';
          message?: string;
        };
        pushToast({
          badge: ev.category ?? 'ALGO',
          title: ev.action ?? 'Strategy Event',
          body: ev.message ?? '',
          tone: ev.severity === 'critical' ? 'error' : ev.severity === 'warning' ? 'warning' : 'info',
        });
        void loadAll(false);
      } catch {
        // Ignore malformed SSE event.
      }
    });

    return () => {
      source.close();
    };
  }, [loadAll, pushToast]);

  const m = overview?.metrics;

  const equitySeries = useMemo(() => {
    const startCap = m?.initialVirtualCapital ?? 100_000;
    if (closedTrades.length === 0) return [];
    let running = startCap;
    const chronological = [...closedTrades].sort(
      (a, b) => Date.parse(a.exitDate) - Date.parse(b.exitDate),
    );
    return chronological.map((tr) => {
      running += Number(tr.netPnL ?? 0);
      return {
        date: tr.exitDate.slice(0, 10),
        equity: Number(running.toFixed(2)),
      };
    });
  }, [closedTrades, m?.initialVirtualCapital]);

  return (
    <div className="stack">
      <section className="algo-hero">
        <div>
          <p className="eyebrow" style={{ color: '#93c5fd' }}>Quantitative Workstation · Paper-First Architecture</p>
          <h1>Algorithmic Trading Desk</h1>
          <p style={{ color: '#cbd5e1', maxWidth: 680 }}>
            Build deterministic indicator strategies, run zero-lookahead historical backtests, execute simulated paper trades, and enforce independent portfolio risk &amp; kill-switch limits.
          </p>
        </div>
        <div className="algo-hero-badges">
          <span className={`live-pill ${sseConnected ? 'on' : ''}`}>
            <span className="live-dot" aria-hidden />
            {sseConnected ? 'ALGO SSE LIVE' : 'CONNECTING'}
          </span>
          <span className={`algo-mode-badge ${overview?.riskConfig.killSwitchEnabled ? 'kill' : 'safe'}`}>
            {overview?.riskConfig.killSwitchEnabled
              ? 'KILL SWITCH ACTIVE'
              : 'LIVE EXECUTION DISABLED (PAPER MODE)'}
          </span>
        </div>
      </section>

      <div className="tab-row">
        {(
          [
            ['dashboard', 'Algo Dashboard'],
            ['builder', `Strategy Builder & Library (${strategies.length})`],
            ['backtest', 'Backtesting & Optimizer'],
            ['paper', 'Paper Trading Terminal'],
            ['risk', 'Risk, Kill Switch & Brokers'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={tab === key ? 'active' : ''}
            onClick={() => {
              setTab(key);
              setSearchParams(key === 'dashboard' ? {} : { tab: key });
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}
      {loading && !overview && <p className="muted">Loading algorithmic trading engine…</p>}

      {tab === 'dashboard' && overview && m && (
        <div className="stack">
          <div className="algo-kpi-grid">
            <div className="planner-metric">
              <small>Active Strategies</small>
              <strong>{m.activeStrategies}</strong>
              <span className="muted small">{m.pausedStrategies} paused · {m.totalStrategies} total</span>
            </div>
            <div className="planner-metric">
              <small>Total Signals</small>
              <strong>{overview.executions.length}</strong>
              <span className="muted small">{m.paperStrategies} paper active</span>
            </div>
            <div className="planner-metric">
              <small>Open Positions</small>
              <strong>{overview.openPositions.length}</strong>
              <span className={`small ${changeClass(m.unrealizedPnL)}`}>Unrealized: {money(m.unrealizedPnL)}</span>
            </div>
            <div className={`planner-metric ${m.todayPnL >= 0 ? 'glass-green' : 'glass-red'}`}>
              <small>Today&apos;s P&amp;L</small>
              <strong className={changeClass(m.todayPnL)}>{money(m.todayPnL)}</strong>
              <span className={`small ${changeClass(m.totalRealizedPnL)}`}>Realized: {money(m.totalRealizedPnL)}</span>
            </div>
            <div className="planner-metric">
              <small>Win Rate</small>
              <strong>{m.winRate}%</strong>
              <span className="muted small">{m.totalTrades} completed trades</span>
            </div>
            <div className="planner-metric glass-red">
              <small>Maximum Drawdown</small>
              <strong className="negative">{money(m.maxDrawdown)}</strong>
              <span className="muted small">R:R {m.avgRiskReward != null ? `1 : ${m.avgRiskReward}` : '—'}</span>
            </div>
          </div>

          <section className="card">
            <div className="section-head">
              <div>
                <h3>Paper Portfolio Equity Curve</h3>
                <p className="muted small">Cumulative realized equity progression across recorded paper trades.</p>
              </div>
              <Link className="text-link" to="/algo-trading/history">View Full Archive →</Link>
            </div>
            {equitySeries.length === 0 ? (
              <p className="muted">No closed paper trades yet — equity progression appears after your first closed trade.</p>
            ) : (
              <div style={{ width: '100%', height: 220 }}>
                <ResponsiveContainer>
                  <AreaChart data={equitySeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.07)" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94A3B8' }} stroke="rgba(255, 255, 255, 0.12)" />
                    <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} stroke="rgba(255, 255, 255, 0.12)" width={82} />
                    <Tooltip
                      contentStyle={{
                        background: '#0D151D',
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        borderRadius: '10px',
                        color: '#F1F5F9',
                      }}
                      formatter={(val: unknown) => [money(Number(val)), 'Portfolio Equity']}
                    />
                    <Area type="monotone" dataKey="equity" stroke="#16C784" fill="rgba(22, 199, 132, 0.22)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <div className="two-col">
            <section className="card">
              <div className="section-head">
                <h3>Current Open Positions ({overview.openPositions.length})</h3>
                <button type="button" className="secondary small" onClick={() => void loadAll(true)}>
                  Refresh MTM
                </button>
              </div>
              {overview.openPositions.length === 0 ? (
                <p className="muted">No open positions. Activate a paper strategy or submit a simulated order.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Symbol</th>
                        <th>Side</th>
                        <th>Qty</th>
                        <th>Entry / LTP</th>
                        <th>Unrealized</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.openPositions.map((p) => (
                        <tr key={p._id}>
                          <td><strong>{p.symbol}</strong><small className="block muted">{p.strategyName}</small></td>
                          <td>{p.side}</td>
                          <td>{p.quantity}</td>
                          <td>{money(p.averageEntryPrice)} / {money(p.currentPrice)}</td>
                          <td className={changeClass(p.unrealizedPnL)}>{money(p.unrealizedPnL)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="card">
              <h3>Recent Executed Orders ({overview.recentOrders.length})</h3>
              {overview.recentOrders.length === 0 ? (
                <p className="muted">No simulated orders recorded yet.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Order</th>
                        <th>Fill</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.recentOrders.slice(0, 10).map((o) => (
                        <tr key={o._id}>
                          <td>{relativeTime(o.createdAt)}</td>
                          <td><strong>{o.transactionType} {o.quantity} {o.symbol}</strong></td>
                          <td>{o.executionPrice ? money(o.executionPrice) : '—'}</td>
                          <td><span className={`algo-status-pill ${o.orderStatus.toLowerCase()}`}>{o.orderStatus}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <section className="card">
            <h3>Strategy Execution Status</h3>
            {overview.strategyBreakdown.length === 0 ? (
              <p className="muted">
                No strategies configured yet. Open <strong>Strategy Builder &amp; Library</strong> to create one or clone an example template.
              </p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Strategy</th>
                      <th>Mode</th>
                      <th>Status</th>
                      <th>Open Positions</th>
                      <th>Completed Trades</th>
                      <th>Win Rate</th>
                      <th>Realized P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.strategyBreakdown.map((b) => (
                      <tr key={b.strategyId}>
                        <td><strong>{b.strategyName}</strong></td>
                        <td>{b.executionMode}</td>
                        <td><span className={`algo-status-pill ${b.status.toLowerCase()}`}>{b.status}</span></td>
                        <td>{b.openPositions}</td>
                        <td>{b.trades}</td>
                        <td>{b.winRate}%</td>
                        <td className={changeClass(b.realizedPnL)}>{money(b.realizedPnL)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {overview.executions.length > 0 && (
            <section className="card">
              <h3>Latest Signal Evaluations</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Evaluated</th>
                      <th>Strategy</th>
                      <th>Symbol</th>
                      <th>Signal</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.executions.slice(0, 10).map((ex) => (
                      <tr key={ex._id}>
                        <td>{formatDateTime(ex.createdAt)}</td>
                        <td>{ex.strategyName}</td>
                        <td>{ex.symbol}</td>
                        <td>{ex.signal}</td>
                        <td>{ex.executionResult}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {tab === 'builder' && (
        <StrategyBuilderPanel
          strategies={strategies}
          templates={templates}
          onRefresh={() => loadAll(false)}
          onSelectForBacktest={(strat) => {
            setBacktestTarget(strat);
            setTab('backtest');
          }}
        />
      )}

      {tab === 'backtest' && (
        <BacktestingPanel strategies={strategies} initialStrategy={backtestTarget} />
      )}

      {tab === 'paper' && (
        <PaperTradingPanel
          overview={overview}
          strategies={strategies}
          onRefresh={(refreshPrices) => loadAll(refreshPrices)}
        />
      )}

      {tab === 'risk' && (
        <RiskAndBrokerPanel
          riskConfig={overview?.riskConfig ?? null}
          brokers={brokers}
          audits={audits}
          onRefresh={() => loadAll(false)}
        />
      )}
    </div>
  );
}
