import GlassSelect from '../../components/GlassSelect';
import { useState } from 'react';
import { api } from '../../lib/api';
import { changeClass, formatDateTime, money, relativeTime } from '../../lib/format';
import type { AlgoExchange, AlgoOverview, AlgoStrategy } from './types';

interface PaperTradingPanelProps {
  overview: AlgoOverview | null;
  strategies: AlgoStrategy[];
  onRefresh: (refreshPrices?: boolean) => Promise<void>;
}

export default function PaperTradingPanel({ overview, strategies, onRefresh }: PaperTradingPanelProps) {
  const [symbol, setSymbol] = useState('RELIANCE');
  const [exchange, setExchange] = useState<AlgoExchange>('NSE');
  const [transactionType, setTransactionType] = useState<'BUY' | 'SELL'>('BUY');
  const [quantity, setQuantity] = useState('5');
  const [stopLoss, setStopLoss] = useState('');
  const [target, setTarget] = useState('');
  const [strategyId, setStrategyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const m = overview?.metrics;
  const paperStrategies = strategies.filter((s) => s.executionMode === 'PAPER');

  async function submitPaperOrder(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api.post<{ executed: boolean; reason?: string }>('/algo-trading/paper/orders', {
        strategyId: strategyId || null,
        symbol,
        exchange,
        transactionType,
        orderType: 'MARKET',
        quantity: Number(quantity) || 1,
        stopLoss: stopLoss ? Number(stopLoss) : null,
        target: target ? Number(target) : null,
      });
      if (res.executed) {
        setNotice(`Simulated ${transactionType} ${quantity} ${symbol} executed.`);
      } else {
        setError(res.reason || 'Order rejected by risk engine.');
      }
      await onRefresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Paper order failed');
    } finally {
      setBusy(false);
    }
  }

  async function closePosition(positionId: string) {
    setBusy(true);
    setError('');
    try {
      await api.post(`/algo-trading/positions/${positionId}/close`);
      setNotice('Position closed at live market quote.');
      await onRefresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not close position');
    } finally {
      setBusy(false);
    }
  }

  async function toggleStrategy(id: string, action: 'activate' | 'pause' | 'stop') {
    setBusy(true);
    setError('');
    try {
      await api.post(`/algo-trading/strategies/${id}/${action}`);
      await onRefresh(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Strategy status change failed');
    } finally {
      setBusy(false);
    }
  }

  async function runEvaluationCycle() {
    setEvaluating(true);
    setError('');
    setNotice('');
    try {
      const res = await api.post<{ evaluated: number; results: Array<{ symbol: string; signal: string; executionResult: string }> }>(
        '/algo-trading/evaluate',
      );
      setNotice(`Evaluated ${res.evaluated} active paper strategies (${res.results.length} symbol checks).`);
      await onRefresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation failed');
    } finally {
      setEvaluating(false);
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Simulated Paper Trading Terminal</p>
            <h2>Virtual Portfolio &amp; Live Strategy Execution</h2>
            <p className="muted">
              Simulates orders with slippage and Indian brokerage/STT estimates. Paper trading never sends real broker orders.
            </p>
          </div>
          <div className="chart-action-btns">
            <button type="button" className="secondary small" onClick={() => void onRefresh(true)}>
              Refresh MTM
            </button>
            <button type="button" className="small" disabled={evaluating} onClick={() => void runEvaluationCycle()}>
              {evaluating ? 'Evaluating…' : 'Run Signal Cycle Now'}
            </button>
          </div>
        </div>

        <div className="algo-kpi-grid">
          <div className="planner-metric">
            <small>Virtual Capital</small>
            <strong>{money(m?.initialVirtualCapital)}</strong>
          </div>
          <div className="planner-metric">
            <small>Available Capital</small>
            <strong>{money(m?.availableVirtualCapital)}</strong>
          </div>
          <div className="planner-metric">
            <small>Used Capital</small>
            <strong>{money(m?.usedCapital)}</strong>
          </div>
          <div className="planner-metric">
            <small>Realized P&amp;L</small>
            <strong className={changeClass(m?.totalRealizedPnL)}>{money(m?.totalRealizedPnL)}</strong>
          </div>
          <div className="planner-metric">
            <small>Unrealized P&amp;L</small>
            <strong className={changeClass(m?.unrealizedPnL)}>{money(m?.unrealizedPnL)}</strong>
          </div>
        </div>
      </section>

      <div className="two-col">
        <section className="card">
          <h3>Simulated Order Ticket</h3>
          <p className="muted small">All simulated orders pass through the independent Risk Management Engine.</p>
          <form className="stack" onSubmit={submitPaperOrder}>
            <div className="planner-grid">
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
                Side
                <GlassSelect value={transactionType} onChange={(e) => setTransactionType(e.target.value as 'BUY' | 'SELL')}>
                  <option value="BUY">BUY (Long)</option>
                  <option value="SELL">SELL (Short / Exit)</option>
                </GlassSelect>
              </label>
              <label>
                Quantity
                <input type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
              </label>
              <label>
                Stop Loss ₹ (opt)
                <input type="number" step="0.05" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} />
              </label>
              <label>
                Target ₹ (opt)
                <input type="number" step="0.05" value={target} onChange={(e) => setTarget(e.target.value)} />
              </label>
            </div>
            <label className="algo-full-label">
              Tag Strategy (optional)
              <GlassSelect value={strategyId} onChange={(e) => setStrategyId(e.target.value)}>
                <option value="">Manual Paper Trade</option>
                {paperStrategies.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.strategyName}
                  </option>
                ))}
              </GlassSelect>
            </label>
            {error && <p className="error">{error}</p>}
            {notice && <p className="success">{notice}</p>}
            <button type="submit" disabled={busy}>
              {busy ? 'Executing…' : `Submit Paper ${transactionType}`}
            </button>
          </form>
        </section>

        <section className="card">
          <h3>Paper Trading Strategies ({paperStrategies.length})</h3>
          {paperStrategies.length === 0 ? (
            <p className="muted">No strategies configured for PAPER mode yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Strategy</th>
                    <th>Status</th>
                    <th>Trades</th>
                    <th>Realized</th>
                    <th>Controls</th>
                  </tr>
                </thead>
                <tbody>
                  {overview?.strategyBreakdown
                    .filter((b) => b.executionMode === 'PAPER')
                    .map((b) => (
                      <tr key={b.strategyId}>
                        <td><strong>{b.strategyName}</strong></td>
                        <td><span className={`algo-status-pill ${b.status.toLowerCase()}`}>{b.status}</span></td>
                        <td>{b.trades}</td>
                        <td className={changeClass(b.realizedPnL)}>{money(b.realizedPnL)}</td>
                        <td className="row-actions">
                          {b.status !== 'ACTIVE' && (
                            <button type="button" className="small" onClick={() => void toggleStrategy(b.strategyId, 'activate')}>
                              Start
                            </button>
                          )}
                          {b.status === 'ACTIVE' && (
                            <button type="button" className="secondary small" onClick={() => void toggleStrategy(b.strategyId, 'pause')}>
                              Pause
                            </button>
                          )}
                          {b.status !== 'STOPPED' && (
                            <button type="button" className="secondary small" onClick={() => void toggleStrategy(b.strategyId, 'stop')}>
                              Stop
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <h3>Open Paper Positions ({overview?.openPositions.length ?? 0})</h3>
        {!overview?.openPositions.length ? (
          <p className="muted">No open paper positions.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Side</th>
                  <th>Qty</th>
                  <th>Avg Entry</th>
                  <th>Current</th>
                  <th>SL / Target</th>
                  <th>Unrealized P&amp;L</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {overview.openPositions.map((p) => (
                  <tr key={p._id}>
                    <td><strong>{p.symbol}</strong><small className="block muted">{p.strategyName || 'Manual'}</small></td>
                    <td>{p.side}</td>
                    <td>{p.quantity}</td>
                    <td>{money(p.averageEntryPrice)}</td>
                    <td>{money(p.currentPrice)}</td>
                    <td>{p.stopLoss ? money(p.stopLoss) : '—'} / {p.target ? money(p.target) : '—'}</td>
                    <td className={changeClass(p.unrealizedPnL)}>{money(p.unrealizedPnL)}</td>
                    <td>
                      <button type="button" className="secondary small" onClick={() => void closePosition(p._id)}>
                        Close
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="two-col">
        <section className="card">
          <h3>Simulated Orders &amp; Completed Trades</h3>
          {!overview?.recentOrders.length ? (
            <p className="muted">No orders submitted yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Order</th>
                    <th>Price</th>
                    <th>Status</th>
                    <th>Feed</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.recentOrders.slice(0, 20).map((o) => (
                    <tr key={o._id}>
                      <td>{relativeTime(o.createdAt)}</td>
                      <td>
                        <strong>{o.transactionType} {o.quantity} {o.symbol}</strong>
                        <small className="block muted">{o.strategyName || 'Manual'}</small>
                      </td>
                      <td>{o.executionPrice ? money(o.executionPrice) : '—'}</td>
                      <td>
                        <span className={`algo-status-pill ${o.orderStatus.toLowerCase()}`}>{o.orderStatus}</span>
                        {o.rejectionReason && <small className="block negative">{o.rejectionReason}</small>}
                      </td>
                      <td>
                        <small className="muted">
                          {o.marketDataReference?.is_stale ? 'STALE ' : ''}
                          {o.marketDataReference?.delay_seconds
                            ? `~${Math.round(Number(o.marketDataReference.delay_seconds) / 60)}m delay`
                            : o.marketDataReference?.provider ?? 'Market feed'}
                        </small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <h3>Execution Logs ({overview?.executions.length ?? 0})</h3>
          {!overview?.executions.length ? (
            <p className="muted">No automated candle evaluations logged yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Candle</th>
                    <th>Strategy / Symbol</th>
                    <th>Signal</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.executions.slice(0, 20).map((ex) => (
                    <tr key={ex._id}>
                      <td>{formatDateTime(ex.candleTimestamp)}</td>
                      <td><strong>{ex.symbol}</strong><small className="block muted">{ex.strategyName}</small></td>
                      <td>{ex.signal}</td>
                      <td>
                        {ex.executionResult}
                        {ex.errorDetails && <small className="block negative">{ex.errorDetails}</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
