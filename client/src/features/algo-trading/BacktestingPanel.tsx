import GlassSelect from '../../components/GlassSelect';
import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../../lib/api';
import { changeClass, formatDateTime, money } from '../../lib/format';
import BacktestCandleChart from './BacktestCandleChart';
import type { AlgoExchange, AlgoStrategy, AlgoTimeframe, BacktestRunRecord } from './types';

interface BacktestingPanelProps {
  strategies: AlgoStrategy[];
  initialStrategy?: AlgoStrategy | null;
}

export default function BacktestingPanel({ strategies, initialStrategy }: BacktestingPanelProps) {
  const [strategyId, setStrategyId] = useState(initialStrategy?._id ?? strategies[0]?._id ?? '');
  const [symbol, setSymbol] = useState(initialStrategy?.symbols[0] ?? 'RELIANCE');
  const [exchange, setExchange] = useState<AlgoExchange>(initialStrategy?.exchange ?? 'NSE');
  const [timeframe, setTimeframe] = useState<AlgoTimeframe>(initialStrategy?.timeframe ?? '5m');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [initialCapital, setInitialCapital] = useState('100000');
  const [positionSizing, setPositionSizing] = useState<'fixed_capital_pct' | 'risk_per_trade' | 'fixed_qty'>('fixed_capital_pct');
  const [capitalPct, setCapitalPct] = useState('25');
  const [brokeragePct, setBrokeragePct] = useState('0.03');
  const [slippageBps, setSlippageBps] = useState('5');
  const [stopLossPct, setStopLossPct] = useState('1.5');
  const [targetPct, setTargetPct] = useState('3.0');

  const [running, setRunning] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [error, setError] = useState('');
  const [activeRun, setActiveRun] = useState<BacktestRunRecord | null>(null);
  const [history, setHistory] = useState<BacktestRunRecord[]>([]);
  const [optResult, setOptResult] = useState<{
    in_sample_bars: number;
    out_of_sample_bars: number;
    candidates: Array<{
      stop_loss_pct: number;
      target_pct: number;
      in_sample: { net_return_pct: number; win_rate: number; profit_factor: number; total_trades: number };
      out_of_sample: { net_return_pct: number; win_rate: number; profit_factor: number; total_trades: number };
    }>;
    disclaimer: string;
  } | null>(null);

  useEffect(() => {
    if (initialStrategy) {
      setStrategyId(initialStrategy._id);
      setSymbol(initialStrategy.symbols[0] ?? 'RELIANCE');
      setExchange(initialStrategy.exchange);
      setTimeframe(initialStrategy.timeframe);
      setStopLossPct(String(initialStrategy.riskConfiguration?.stopLossPct ?? 1.5));
      setTargetPct(String(initialStrategy.riskConfiguration?.targetPct ?? 3.0));
    }
  }, [initialStrategy]);

  useEffect(() => {
    if (!strategyId && strategies.length > 0) {
      setStrategyId(strategies[0]._id);
    }
  }, [strategies, strategyId]);

  async function loadHistory() {
    try {
      const res = await api.get<{ runs: BacktestRunRecord[] }>('/algo-trading/backtests?limit=15');
      setHistory(res.runs ?? []);
    } catch {
      // Non-blocking history fetch.
    }
  }

  useEffect(() => {
    void loadHistory();
  }, []);

  async function runBacktest(e: React.FormEvent) {
    e.preventDefault();
    if (!strategyId) {
      setError('Create or clone a strategy first in Strategy Builder.');
      return;
    }
    setRunning(true);
    setError('');
    setOptResult(null);
    try {
      const res = await api.post<{ run: BacktestRunRecord }>('/algo-trading/backtests', {
        strategyId,
        symbol,
        exchange,
        timeframe,
        startDate: startDate || null,
        endDate: endDate || null,
        initialCapital: Number(initialCapital) || 100_000,
        positionSizing,
        capitalPct: Number(capitalPct) || 25,
        brokeragePct: Number(brokeragePct) || 0.03,
        slippageBps: Number(slippageBps) || 5,
        stopLossPct: stopLossPct ? Number(stopLossPct) : null,
        targetPct: targetPct ? Number(targetPct) : null,
      });
      setActiveRun(res.run);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest failed');
    } finally {
      setRunning(false);
    }
  }

  async function runOptimization() {
    if (!strategyId) return;
    setOptimizing(true);
    setError('');
    try {
      const res = await api.post<typeof optResult>('/algo-trading/backtests/optimize', {
        strategyId,
        symbol,
        exchange,
        timeframe,
        startDate: startDate || null,
        endDate: endDate || null,
        initialCapital: Number(initialCapital) || 100_000,
        positionSizing,
        capitalPct: Number(capitalPct) || 25,
        brokeragePct: Number(brokeragePct) || 0.03,
        slippageBps: Number(slippageBps) || 5,
        slGrid: [1.0, 1.5, 2.0],
        targetGrid: [2.0, 3.0, 4.5],
      });
      setOptResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Walk-forward optimization failed');
    } finally {
      setOptimizing(false);
    }
  }

  async function loadRun(id: string) {
    try {
      const res = await api.get<{ run: BacktestRunRecord }>(`/algo-trading/backtests/${id}`);
      setActiveRun(res.run);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load backtest run');
    }
  }

  const m = activeRun?.performanceMetrics;
  const winLossChart = m
    ? [
        { name: 'Winning Trades', count: m.winning_trades, color: '#10b981' },
        { name: 'Losing Trades', count: m.losing_trades, color: '#ef4444' },
      ]
    : [];

  return (
    <div className="stack">
      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Deterministic Historical Simulation</p>
            <h2>Backtesting &amp; Walk-Forward Workspace</h2>
            <p className="muted">
              Evaluates rules strictly on completed bar closes and fills at next-bar open + slippage to prevent look-ahead bias.
            </p>
          </div>
        </div>

        <form className="stack" onSubmit={runBacktest}>
          <div className="planner-grid">
            <label>
              Strategy
              <GlassSelect value={strategyId} onChange={(e) => setStrategyId(e.target.value)} required>
                <option value="">Select strategy…</option>
                {strategies.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.strategyName} ({s.timeframe})
                  </option>
                ))}
              </GlassSelect>
            </label>
            <label>
              Symbol
              <input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} required />
            </label>
            <label>
              Exchange
              <GlassSelect value={exchange} onChange={(e) => setExchange(e.target.value as AlgoExchange)}>
                <option value="NSE">NSE</option>
                <option value="BSE">BSE</option>
              </GlassSelect>
            </label>
            <label>
              Timeframe
              <GlassSelect value={timeframe} onChange={(e) => setTimeframe(e.target.value as AlgoTimeframe)}>
                <option value="1m">1m</option>
                <option value="5m">5m</option>
                <option value="15m">15m</option>
                <option value="30m">30m</option>
                <option value="1h">1h</option>
                <option value="1d">1d</option>
              </GlassSelect>
            </label>
            <label>
              Start Date (optional)
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </label>
            <label>
              End Date (optional)
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </label>
            <label>
              Initial Capital (₹)
              <input type="number" min="1000" value={initialCapital} onChange={(e) => setInitialCapital(e.target.value)} />
            </label>
            <label>
              Sizing Method
              <GlassSelect value={positionSizing} onChange={(e) => setPositionSizing(e.target.value as typeof positionSizing)}>
                <option value="fixed_capital_pct">Fixed Capital %</option>
                <option value="risk_per_trade">Risk Per Trade</option>
                <option value="fixed_qty">Fixed Qty (10)</option>
              </GlassSelect>
            </label>
            <label>
              Capital / Trade (%)
              <input type="number" min="1" max="100" value={capitalPct} onChange={(e) => setCapitalPct(e.target.value)} />
            </label>
            <label>
              Brokerage (%)
              <input type="number" step="0.01" min="0" value={brokeragePct} onChange={(e) => setBrokeragePct(e.target.value)} />
            </label>
            <label>
              Slippage (bps)
              <input type="number" step="1" min="0" value={slippageBps} onChange={(e) => setSlippageBps(e.target.value)} />
            </label>
            <label>
              Stop Loss / Target (%)
              <div className="algo-inline-pair">
                <input type="number" step="0.1" value={stopLossPct} onChange={(e) => setStopLossPct(e.target.value)} placeholder="SL %" />
                <input type="number" step="0.1" value={targetPct} onChange={(e) => setTargetPct(e.target.value)} placeholder="Target %" />
              </div>
            </label>
          </div>

          {error && <p className="error">{error}</p>}

          <div className="chart-action-btns">
            <button type="submit" disabled={running || !strategyId}>
              {running ? 'Running Simulation…' : 'Run Backtest'}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={optimizing || !strategyId}
              onClick={() => void runOptimization()}
            >
              {optimizing ? 'Optimizing…' : 'Walk-Forward Optimize (SL/Target)'}
            </button>
          </div>
        </form>
      </section>

      {optResult && (
        <section className="card">
          <h3>Walk-Forward Parameter Optimization (70% In-Sample / 30% Out-of-Sample)</h3>
          <p className="muted small">
            In-sample: {optResult.in_sample_bars} bars · Out-of-sample: {optResult.out_of_sample_bars} bars · {optResult.disclaimer}
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>SL %</th>
                  <th>Target %</th>
                  <th>In-Sample Return</th>
                  <th>In-Sample PF</th>
                  <th>Out-of-Sample Return</th>
                  <th>Out-of-Sample Win%</th>
                </tr>
              </thead>
              <tbody>
                {optResult.candidates.map((c, idx) => (
                  <tr key={idx}>
                    <td>{c.stop_loss_pct}%</td>
                    <td>{c.target_pct}%</td>
                    <td className={changeClass(c.in_sample.net_return_pct)}>{c.in_sample.net_return_pct}%</td>
                    <td>{c.in_sample.profit_factor}</td>
                    <td className={changeClass(c.out_of_sample.net_return_pct)}>{c.out_of_sample.net_return_pct}%</td>
                    <td>{c.out_of_sample.win_rate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeRun && m && (
        <>
          <section className="card">
            <div className="section-head">
              <div>
                <p className="eyebrow">Backtest Report · {activeRun.symbol} ({activeRun.timeframe})</p>
                <h2>{activeRun.strategyName}</h2>
                <p className="muted small">
                  Source: {activeRun.dataQuality?.provider ?? 'Market Feed'} · {activeRun.dataQuality?.candle_count ?? 0} candles
                </p>
              </div>
              <span className={`health-pill ${m.net_profit >= 0 ? 'good positive' : 'negative'}`}>
                {money(m.net_profit)} ({m.net_return_pct >= 0 ? '+' : ''}{m.net_return_pct}%)
              </span>
            </div>

            {activeRun.dataQuality?.warnings?.map((w, idx) => (
              <p key={idx} className="warn-inline small">{w}</p>
            ))}

            <div className="algo-kpi-grid">
              <div className="planner-metric"><small>Total Trades</small><strong>{m.total_trades}</strong></div>
              <div className="planner-metric"><small>Wins / Losses</small><strong>{m.winning_trades} / {m.losing_trades}</strong></div>
              <div className="planner-metric"><small>Win Rate</small><strong>{m.win_rate}%</strong></div>
              <div className="planner-metric"><small>Net Profit</small><strong className={changeClass(m.net_profit)}>{money(m.net_profit)}</strong></div>
              <div className="planner-metric"><small>Net Return</small><strong className={changeClass(m.net_return_pct)}>{m.net_return_pct}%</strong></div>
              <div className="planner-metric"><small>Gross Profit</small><strong className="positive">{money(m.gross_profit)}</strong></div>
              <div className="planner-metric"><small>Gross Loss</small><strong className="negative">{money(m.gross_loss)}</strong></div>
              <div className="planner-metric"><small>Profit Factor</small><strong>{m.profit_factor}</strong></div>
              <div className="planner-metric"><small>Avg Profit / Trade</small><strong className="positive">{money(m.avg_profit_per_trade)}</strong></div>
              <div className="planner-metric"><small>Avg Loss / Trade</small><strong className="negative">{money(m.avg_loss_per_trade)}</strong></div>
              <div className="planner-metric"><small>Max Drawdown</small><strong className="negative">{money(m.max_drawdown)} ({m.max_drawdown_pct}%)</strong></div>
              <div className="planner-metric"><small>Sharpe Ratio</small><strong>{m.sharpe_ratio != null ? m.sharpe_ratio : 'Insufficient data'}</strong></div>
              <div className="planner-metric"><small>Avg Holding Bars</small><strong>{m.avg_holding_bars}</strong></div>
              <div className="planner-metric"><small>Avg Risk : Reward</small><strong>{m.avg_rr_ratio != null ? `1 : ${m.avg_rr_ratio}` : '—'}</strong></div>
            </div>

            <p className="disclaimer">{activeRun.disclaimer}</p>
          </section>

          <section className="card">
            <h3>Candlestick Chart with Entry &amp; Exit Markers</h3>
            <BacktestCandleChart candles={activeRun.candles} markers={activeRun.markers} height={360} />
          </section>

          <div className="two-col">
            <section className="card">
              <h3>Equity Curve</h3>
              <div style={{ width: '100%', height: 240 }}>
                <ResponsiveContainer>
                  <AreaChart data={activeRun.equityCurve}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.07)" />
                    <XAxis dataKey="t" hide />
                    <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} stroke="rgba(255, 255, 255, 0.12)" width={76} />
                    <Tooltip
                      contentStyle={{
                        background: '#0D151D',
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        borderRadius: '10px',
                        color: '#F1F5F9',
                      }}
                      formatter={(val: unknown) => [money(Number(val)), 'Equity']}
                    />
                    <Area type="monotone" dataKey="equity" stroke="#4C9AFF" fill="rgba(76, 154, 255, 0.22)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="card">
              <h3>Drawdown Curve (%)</h3>
              <div style={{ width: '100%', height: 240 }}>
                <ResponsiveContainer>
                  <AreaChart data={activeRun.drawdownCurve}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.07)" />
                    <XAxis dataKey="t" hide />
                    <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} stroke="rgba(255, 255, 255, 0.12)" width={54} />
                    <Tooltip
                      contentStyle={{
                        background: '#0D151D',
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        borderRadius: '10px',
                        color: '#F1F5F9',
                      }}
                      formatter={(val: unknown) => [`${val}%`, 'Drawdown']}
                    />
                    <Area type="monotone" dataKey="drawdown_pct" stroke="#EA3943" fill="rgba(234, 57, 67, 0.22)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <div className="two-col">
            <section className="card">
              <h3>Monthly Performance</h3>
              {activeRun.monthlyReturns.length === 0 ? (
                <p className="muted">No monthly trade buckets yet.</p>
              ) : (
                <div style={{ width: '100%', height: 220 }}>
                  <ResponsiveContainer>
                    <BarChart data={activeRun.monthlyReturns}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.07)" />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#94A3B8' }} stroke="rgba(255, 255, 255, 0.12)" />
                      <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} stroke="rgba(255, 255, 255, 0.12)" width={68} />
                      <Tooltip
                        contentStyle={{
                          background: '#0D151D',
                          border: '1px solid rgba(255, 255, 255, 0.14)',
                          borderRadius: '10px',
                          color: '#F1F5F9',
                        }}
                        formatter={(val: unknown) => [money(Number(val)), 'Net P&L']}
                      />
                      <Bar dataKey="net_pnl">
                        {activeRun.monthlyReturns.map((entry, idx) => (
                          <Cell key={idx} fill={entry.net_pnl >= 0 ? '#16C784' : '#EA3943'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="card">
              <h3>Winning vs. Losing Trades</h3>
              <div style={{ width: '100%', height: 220 }}>
                <ResponsiveContainer>
                  <BarChart data={winLossChart}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.07)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} stroke="rgba(255, 255, 255, 0.12)" />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} stroke="rgba(255, 255, 255, 0.12)" />
                    <Tooltip
                      contentStyle={{
                        background: '#0D151D',
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        borderRadius: '10px',
                        color: '#F1F5F9',
                      }}
                    />
                    <Bar dataKey="count">
                      {winLossChart.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <section className="card">
            <h3>Trade-by-Trade Report ({activeRun.tradeResults.length})</h3>
            {activeRun.tradeResults.length === 0 ? (
              <p className="muted">No entry conditions triggered in the selected historical dataset.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Side</th>
                      <th>Qty</th>
                      <th>Entry Time</th>
                      <th>Entry ₹</th>
                      <th>Exit Time</th>
                      <th>Exit ₹</th>
                      <th>Charges</th>
                      <th>Net P&amp;L</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeRun.tradeResults.map((t, idx) => (
                      <tr key={idx}>
                        <td>{t.side}</td>
                        <td>{t.qty}</td>
                        <td>{formatDateTime(t.entry_time)}</td>
                        <td>{money(t.entry_price)}</td>
                        <td>{formatDateTime(t.exit_time)}</td>
                        <td>{money(t.exit_price)}</td>
                        <td>{money(t.charges)}</td>
                        <td className={changeClass(t.net_pnl)}>
                          {money(t.net_pnl)} ({t.return_pct}%)
                        </td>
                        <td>{t.exit_reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {history.length > 0 && (
        <section className="card">
          <h3>Recent Backtest Runs</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Strategy</th>
                  <th>Symbol</th>
                  <th>TF</th>
                  <th>Trades</th>
                  <th>Return %</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {history.map((run) => (
                  <tr key={run._id}>
                    <td>{run.strategyName}</td>
                    <td>{run.exchange}: {run.symbol}</td>
                    <td>{run.timeframe}</td>
                    <td>{run.performanceMetrics?.total_trades ?? 0}</td>
                    <td className={changeClass(run.performanceMetrics?.net_return_pct)}>
                      {run.performanceMetrics?.net_return_pct ?? 0}%
                    </td>
                    <td>{formatDateTime(run.createdAt)}</td>
                    <td>
                      <button type="button" className="secondary small" onClick={() => void loadRun(run._id)}>
                        Open Report
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
