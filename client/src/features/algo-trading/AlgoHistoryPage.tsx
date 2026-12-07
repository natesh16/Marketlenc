import GlassSelect from '../../components/GlassSelect';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { changeClass, formatDateTime, money } from '../../lib/format';
import StrategyChartVisualizer, {
  type VisualizerMarker,
  type VisualizerOverlaySeries,
  type VisualizerSubpaneData,
  type VisualizerTrade,
} from './StrategyChartVisualizer';

interface HistorySummary {
  totalStrategiesExecuted: number;
  totalSignalsGenerated: number;
  totalOrdersCreated: number;
  totalCompletedTrades: number;
  totalRealizedPnL: number;
  winningTrades: number;
  losingTrades: number;
}

interface ActivityItem {
  id: string;
  executionId: string | null;
  source: string;
  timestamp: string;
  strategyName: string;
  symbol: string;
  exchange: string;
  eventType: string;
  signal: string;
  executionPrice: number | null;
  quantity: number | null;
  orderStatus: string;
  realizedPnL: number | null;
  executionMode: string;
}

interface HistoricalTrade {
  _id: string;
  strategyName: string;
  symbol: string;
  exchange: string;
  timeframe: string;
  executionMode: string;
  side: 'LONG' | 'SHORT';
  quantity: number;
  entryDate: string;
  exitDate: string;
  entryPrice: number;
  exitPrice: number;
  stopLoss?: number | null;
  target?: number | null;
  grossPnL: number;
  charges: number;
  netPnL: number;
  exitReason: string;
  holdingMinutes: number;
}

export default function AlgoHistoryPage() {
  const [summary, setSummary] = useState<HistorySummary | null>(null);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [trades, setTrades] = useState<HistoricalTrade[]>([]);
  const [page, setPage] = useState(1);
  const [totalActivity, setTotalActivity] = useState(0);

  const [strategyFilter, setStrategyFilter] = useState('');
  const [symbolFilter, setSymbolFilter] = useState('');
  const [exchangeFilter, setExchangeFilter] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [signalFilter, setSignalFilter] = useState('ALL');
  const [pnlFilter, setPnlFilter] = useState<'all' | 'profit' | 'loss'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedTradeId, setExpandedTradeId] = useState<string | null>(null);
  const [expandedActivityId, setExpandedActivityId] = useState<string | null>(null);

  const [timelineModal, setTimelineModal] = useState<{
    executionId: string;
    strategyName: string;
    symbol: string;
    events: Array<{ time: string; event: string; detail?: string }>;
  } | null>(null);

  const [tradeChartModal, setTradeChartModal] = useState<{
    trade: HistoricalTrade;
    candles: Array<{ t: string; o: number; h: number; l: number; c: number; v?: number | null }>;
    overlays: VisualizerOverlaySeries[];
    subpanes: VisualizerSubpaneData;
    markers: VisualizerMarker[];
    focusedTrade: VisualizerTrade;
  } | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '25' });
      if (strategyFilter) qs.set('strategyName', strategyFilter);
      if (symbolFilter) qs.set('symbol', symbolFilter);
      if (exchangeFilter) qs.set('exchange', exchangeFilter);
      if (modeFilter) qs.set('executionMode', modeFilter);
      if (signalFilter !== 'ALL') qs.set('signalType', signalFilter);
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);

      const tqs = new URLSearchParams({ page: '1', limit: '30', pnlFilter });
      if (strategyFilter) tqs.set('strategyName', strategyFilter);
      if (symbolFilter) tqs.set('symbol', symbolFilter);
      if (exchangeFilter) tqs.set('exchange', exchangeFilter);
      if (modeFilter) tqs.set('executionMode', modeFilter);
      if (startDate) tqs.set('startDate', startDate);
      if (endDate) tqs.set('endDate', endDate);

      const [sumRes, actRes, trRes] = await Promise.all([
        api.get<{ summary: HistorySummary }>('/algo-trading/history/summary'),
        api.get<{ items: ActivityItem[]; total: number }>(`/algo-trading/history?${qs.toString()}`),
        api.get<{ trades: HistoricalTrade[] }>(`/algo-trading/history/trades?${tqs.toString()}`),
      ]);
      setSummary(sumRes.summary);
      setActivity(actRes.items ?? []);
      setTotalActivity(actRes.total ?? 0);
      setTrades(trRes.trades ?? []);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load algo history');
    } finally {
      setLoading(false);
    }
  }, [page, strategyFilter, symbolFilter, exchangeFilter, modeFilter, signalFilter, pnlFilter, startDate, endDate]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  async function openTimeline(executionId: string, strategyName: string, symbol: string) {
    try {
      const res = await api.get<{ timeline: Array<{ time: string; event: string; detail?: string }> }>(
        `/algo-trading/history/${executionId}/timeline`,
      );
      setTimelineModal({ executionId, strategyName, symbol, events: res.timeline ?? [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load timeline');
    }
  }

  async function openTradeChart(tradeId: string) {
    try {
      const res = await api.get<{
        trade: HistoricalTrade;
        chartData: {
          candles: Array<{ t: string; o: number; h: number; l: number; c: number; v?: number | null }>;
          overlay_series: VisualizerOverlaySeries[];
          subpane_series: VisualizerSubpaneData;
          markers: VisualizerMarker[];
        };
      }>(`/algo-trading/history/trades/${tradeId}/chart-data`);

      const tr = res.trade;
      setTradeChartModal({
        trade: tr,
        candles: res.chartData.candles ?? [],
        overlays: res.chartData.overlay_series ?? [],
        subpanes: res.chartData.subpane_series ?? {},
        markers: res.chartData.markers ?? [],
        focusedTrade: {
          side: tr.side,
          qty: tr.quantity,
          entry_time: tr.entryDate,
          entry_price: tr.entryPrice,
          exit_time: tr.exitDate,
          exit_price: tr.exitPrice,
          stop_loss: tr.stopLoss,
          target: tr.target,
          net_pnl: tr.netPnL,
          return_pct: tr.entryPrice > 0 ? Number(((tr.netPnL / (tr.entryPrice * tr.quantity)) * 100).toFixed(2)) : 0,
          exit_reason: tr.exitReason,
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reconstruct historical trade chart');
    }
  }

  const strategyBreakdown = useMemo(() => {
    const grouped = new Map<
      string,
      { strategyName: string; trades: number; wins: number; losses: number; grossPnL: number; netPnL: number }
    >();
    for (const tr of trades) {
      const cur = grouped.get(tr.strategyName) ?? {
        strategyName: tr.strategyName,
        trades: 0,
        wins: 0,
        losses: 0,
        grossPnL: 0,
        netPnL: 0,
      };
      cur.trades += 1;
      if (tr.netPnL >= 0) cur.wins += 1;
      else cur.losses += 1;
      cur.grossPnL += tr.grossPnL;
      cur.netPnL += tr.netPnL;
      grouped.set(tr.strategyName, cur);
    }
    return [...grouped.values()];
  }, [trades]);

  return (
    <div className="stack">
      <section className="algo-hero">
        <div>
          <p className="eyebrow" style={{ color: '#93c5fd' }}>Auditable Trading Activity Journal</p>
          <h1>Algo History &amp; Execution Archive</h1>
          <p style={{ color: '#cbd5e1' }}>
            Immutable chronological log of strategy signals, orders, completed trades, and exact strategy-version chart reconstructions.
          </p>
        </div>
      </section>

      {summary && (
        <div className="algo-kpi-grid">
          <div className="planner-metric"><small>Strategies Executed</small><strong>{summary.totalStrategiesExecuted}</strong></div>
          <div className="planner-metric"><small>Signals Generated</small><strong>{summary.totalSignalsGenerated}</strong></div>
          <div className="planner-metric"><small>Orders Created</small><strong>{summary.totalOrdersCreated}</strong></div>
          <div className="planner-metric"><small>Completed Trades</small><strong>{summary.totalCompletedTrades}</strong></div>
          <div className="planner-metric"><small>Realized P&amp;L</small><strong className={changeClass(summary.totalRealizedPnL)}>{money(summary.totalRealizedPnL)}</strong></div>
          <div className="planner-metric"><small>Winning Trades</small><strong className="positive">{summary.winningTrades}</strong></div>
          <div className="planner-metric"><small>Losing Trades</small><strong className="negative">{summary.losingTrades}</strong></div>
        </div>
      )}

      <section className="card">
        <h3>Filters</h3>
        <div className="planner-grid">
          <label>
            Strategy Name
            <input value={strategyFilter} onChange={(e) => setStrategyFilter(e.target.value)} placeholder="Filter strategy…" />
          </label>
          <label>
            Symbol
            <input value={symbolFilter} onChange={(e) => setSymbolFilter(e.target.value.toUpperCase())} placeholder="e.g. RELIANCE" />
          </label>
          <label>
            Exchange
            <GlassSelect value={exchangeFilter} onChange={(e) => setExchangeFilter(e.target.value)}>
              <option value="">All</option>
              <option value="NSE">NSE</option>
              <option value="BSE">BSE</option>
            </GlassSelect>
          </label>
          <label>
            Execution Mode
            <GlassSelect value={modeFilter} onChange={(e) => setModeFilter(e.target.value)}>
              <option value="">All</option>
              <option value="PAPER">PAPER</option>
              <option value="BACKTEST">BACKTEST</option>
              <option value="LIVE">LIVE</option>
            </GlassSelect>
          </label>
          <label>
            Signal Type
            <GlassSelect value={signalFilter} onChange={(e) => setSignalFilter(e.target.value)}>
              <option value="ALL">All</option>
              <option value="ENTER_LONG">ENTER_LONG</option>
              <option value="ENTER_SHORT">ENTER_SHORT</option>
              <option value="EXIT">EXIT</option>
            </GlassSelect>
          </label>
          <label>
            Profit / Loss
            <GlassSelect value={pnlFilter} onChange={(e) => setPnlFilter(e.target.value as typeof pnlFilter)}>
              <option value="all">All Trades</option>
              <option value="profit">Profitable Only</option>
              <option value="loss">Loss Only</option>
            </GlassSelect>
          </label>
          <label>
            Start Date
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label>
            End Date
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
        </div>
      </section>

      {error && <p className="error">{error}</p>}

      <section className="card">
        <div className="section-head">
          <h2>Completed Trade History ({trades.length})</h2>
          <p className="muted small">Click &quot;VIEW ON CHART&quot; to inspect the trade using the exact strategy snapshot active at execution time.</p>
        </div>
        {trades.length === 0 ? (
          <p className="muted">No completed trades recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Entry / Exit</th>
                  <th>Symbol</th>
                  <th>Strategy</th>
                  <th>Entry / Exit ₹</th>
                  <th>Qty</th>
                  <th>SL / Target</th>
                  <th>Gross / Charges</th>
                  <th>Net P&amp;L</th>
                  <th>Reason &amp; Hold</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {trades.map((tr) => {
                  const isOpen = expandedTradeId === tr._id;
                  return (
                    <Fragment key={tr._id}>
                      <tr>
                        <td>
                          <small className="block">{formatDateTime(tr.entryDate)}</small>
                          <small className="block muted">{formatDateTime(tr.exitDate)}</small>
                        </td>
                        <td><strong>{tr.exchange}: {tr.symbol}</strong><small className="block muted">{tr.side}</small></td>
                        <td>{tr.strategyName}</td>
                        <td className="mono">{money(tr.entryPrice)} → {money(tr.exitPrice)}</td>
                        <td className="mono">{tr.quantity}</td>
                        <td className="mono">{tr.stopLoss ? money(tr.stopLoss) : '—'} / {tr.target ? money(tr.target) : '—'}</td>
                        <td className="mono"><span className={changeClass(tr.grossPnL)}>{money(tr.grossPnL)}</span> / {money(tr.charges)}</td>
                        <td className={`mono ${changeClass(tr.netPnL)}`}><strong>{money(tr.netPnL)}</strong></td>
                        <td>
                          {tr.exitReason}
                          <small className="block muted">{tr.holdingMinutes} min</small>
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="secondary small"
                              onClick={() => setExpandedTradeId(isOpen ? null : tr._id)}
                            >
                              {isOpen ? 'Hide' : 'Details'}
                            </button>
                            <button type="button" className="small" onClick={() => void openTradeChart(tr._id)}>
                              VIEW ON CHART
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={10}>
                            <div className="algo-history-expand">
                              <div className="algo-kpi-grid" style={{ marginTop: 0 }}>
                                <div className="planner-metric"><small>Mode / Timeframe</small><strong>{tr.executionMode} · {tr.timeframe}</strong></div>
                                <div className="planner-metric"><small>Gross P&amp;L</small><strong className={changeClass(tr.grossPnL)}>{money(tr.grossPnL)}</strong></div>
                                <div className="planner-metric"><small>Charges &amp; Slippage</small><strong>{money(tr.charges)}</strong></div>
                                <div className="planner-metric"><small>Net Realized P&amp;L</small><strong className={changeClass(tr.netPnL)}>{money(tr.netPnL)}</strong></div>
                                <div className="planner-metric"><small>Holding Period</small><strong>{tr.holdingMinutes} min</strong></div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="section-head">
          <h2>Activity History Journal ({totalActivity})</h2>
          <div className="chart-action-btns">
            <button type="button" className="secondary small" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Prev
            </button>
            <span className="muted small">Page {page}</span>
            <button type="button" className="secondary small" disabled={page * 25 >= totalActivity} onClick={() => setPage((p) => p + 1)}>
              Next
            </button>
          </div>
        </div>

        {loading ? (
          <p className="muted">Loading activity history…</p>
        ) : activity.length === 0 ? (
          <p className="muted">No activity matching the selected filters.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date &amp; Time</th>
                  <th>Strategy</th>
                  <th>Symbol</th>
                  <th>Event Type</th>
                  <th>Signal</th>
                  <th>Price</th>
                  <th>Qty</th>
                  <th>Status</th>
                  <th>Realized P&amp;L</th>
                  <th>Mode</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {activity.map((item) => {
                  const isOpen = expandedActivityId === item.id;
                  return (
                    <Fragment key={item.id}>
                      <tr>
                        <td className="mono">{formatDateTime(item.timestamp)}</td>
                        <td>{item.strategyName}</td>
                        <td><strong>{item.symbol}</strong></td>
                        <td>{item.eventType}</td>
                        <td>
                          <span className={`algo-status-pill ${item.signal.includes('LONG') || item.signal === 'BUY' ? 'bullish' : item.signal.includes('SHORT') || item.signal === 'SELL' ? 'bearish' : 'configured'}`}>
                            {item.signal}
                          </span>
                        </td>
                        <td className="mono">{item.executionPrice != null ? money(item.executionPrice) : '—'}</td>
                        <td className="mono">{item.quantity ?? '—'}</td>
                        <td>{item.orderStatus}</td>
                        <td className={`mono ${changeClass(item.realizedPnL)}`}>{item.realizedPnL != null ? money(item.realizedPnL) : '—'}</td>
                        <td>{item.executionMode}</td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="secondary small"
                              onClick={() => setExpandedActivityId(isOpen ? null : item.id)}
                            >
                              {isOpen ? 'Hide' : 'Inspect'}
                            </button>
                            {item.executionId && (
                              <button
                                type="button"
                                className="secondary small"
                                onClick={() => void openTimeline(item.executionId!, item.strategyName, item.symbol)}
                              >
                                Timeline
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={11}>
                            <div className="algo-history-expand">
                              <span className="muted small">
                                Source: <strong>{item.source}</strong> · Exchange: <strong>{item.exchange}</strong> · Execution ID: <span className="mono">{item.executionId ?? '—'}</span>
                              </span>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {strategyBreakdown.length > 0 && (
        <section className="card">
          <div className="section-head">
            <div>
              <h3>Strategy-wise Performance Breakdown</h3>
              <p className="muted small">Aggregated across {trades.length} filtered completed trades.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Strategy</th>
                  <th className="num-col">Trades</th>
                  <th className="num-col">Wins / Losses</th>
                  <th className="num-col">Win Rate</th>
                  <th className="num-col">Gross P&amp;L</th>
                  <th className="num-col">Net P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {strategyBreakdown.map((row) => (
                  <tr key={row.strategyName}>
                    <td><strong>{row.strategyName}</strong></td>
                    <td className="num-col mono">{row.trades}</td>
                    <td className="num-col mono">{row.wins} / {row.losses}</td>
                    <td className="num-col mono">{((row.wins / Math.max(1, row.trades)) * 100).toFixed(1)}%</td>
                    <td className={`num-col mono ${changeClass(row.grossPnL)}`}>{money(row.grossPnL)}</td>
                    <td className={`num-col mono ${changeClass(row.netPnL)}`}>{money(row.netPnL)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {timelineModal && (
        <section className="card">
          <div className="section-head">
            <div>
              <h3>Strategy Execution Timeline · {timelineModal.strategyName} ({timelineModal.symbol})</h3>
              <p className="muted small">Chronological events recorded by backend for execution {timelineModal.executionId}</p>
            </div>
            <button type="button" className="secondary small" onClick={() => setTimelineModal(null)}>
              Close Timeline
            </button>
          </div>
          <ul className="event-list">
            {timelineModal.events.map((ev, idx) => (
              <li key={idx}>
                <span className="severity info" />
                <div>
                  <strong>{formatDateTime(ev.time)} — {ev.event}</strong>
                  {ev.detail && <p className="muted small">{ev.detail}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tradeChartModal && (
        <section className="card">
          <div className="section-head">
            <div>
              <p className="eyebrow">Original Strategy Version Reconstruction</p>
              <h3>
                {tradeChartModal.trade.symbol} · {tradeChartModal.trade.strategyName} · Net{' '}
                <span className={changeClass(tradeChartModal.trade.netPnL)}>{money(tradeChartModal.trade.netPnL)}</span>
              </h3>
            </div>
            <button type="button" className="secondary small" onClick={() => setTradeChartModal(null)}>
              Close Chart
            </button>
          </div>
          <StrategyChartVisualizer
            symbol={`${tradeChartModal.trade.exchange}:${tradeChartModal.trade.symbol}`}
            candles={tradeChartModal.candles}
            overlaySeries={tradeChartModal.overlays}
            subpaneSeries={tradeChartModal.subpanes}
            markers={tradeChartModal.markers}
            focusedTrade={tradeChartModal.focusedTrade}
            height={420}
          />
        </section>
      )}
    </div>
  );
}
