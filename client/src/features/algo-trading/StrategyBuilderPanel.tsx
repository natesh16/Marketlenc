import GlassSelect from '../../components/GlassSelect';
import { useState } from 'react';
import { api } from '../../lib/api';
import { changeClass, formatDateTime, money } from '../../lib/format';
import {
  INDICATOR_OPTIONS,
  type AlgoDirection,
  type AlgoExchange,
  type AlgoExecutionMode,
  type AlgoStrategy,
  type AlgoTimeframe,
  type ConditionGroup,
  type ConditionOperand,
  type ConditionRule,
  type StrategyTemplate,
} from './types';

interface StrategyBuilderPanelProps {
  strategies: AlgoStrategy[];
  templates: StrategyTemplate[];
  onRefresh: () => Promise<void>;
  onSelectForBacktest: (strategy: AlgoStrategy) => void;
}

const DEFAULT_RULE: ConditionRule = {
  left: { kind: 'indicator', indicator: 'ema_9' },
  operator: 'crosses_above',
  right: { kind: 'indicator', indicator: 'ema_20' },
};

function ConditionGroupEditor({
  title,
  group,
  onChange,
}: {
  title: string;
  group: ConditionGroup;
  onChange: (next: ConditionGroup) => void;
}) {
  function updateRule(idx: number, patch: Partial<ConditionRule>) {
    const next = group.conditions.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChange({ ...group, conditions: next });
  }

  function updateOperand(idx: number, side: 'left' | 'right', nextOp: ConditionOperand) {
    const next = group.conditions.map((r, i) => (i === idx ? { ...r, [side]: nextOp } : r));
    onChange({ ...group, conditions: next });
  }

  return (
    <div className="algo-cond-box">
      <div className="section-head">
        <h4>{title}</h4>
        <div className="chart-action-btns">
          <div className="segmented" role="group" aria-label={`${title} logic`}>
            <button
              type="button"
              className={group.logic === 'AND' ? 'active' : ''}
              onClick={() => onChange({ ...group, logic: 'AND' })}
            >
              AND
            </button>
            <button
              type="button"
              className={group.logic === 'OR' ? 'active' : ''}
              onClick={() => onChange({ ...group, logic: 'OR' })}
            >
              OR
            </button>
          </div>
          <button
            type="button"
            className="secondary small"
            onClick={() => onChange({ ...group, conditions: [...group.conditions, { ...DEFAULT_RULE }] })}
          >
            + Add Condition
          </button>
        </div>
      </div>

      {group.conditions.length === 0 ? (
        <p className="muted small">No indicator conditions added (stop-loss/target still protect open trades).</p>
      ) : (
        <div className="algo-cond-list">
          {group.conditions.map((rule, idx) => (
            <div key={idx} className="algo-cond-row">
              <GlassSelect
                value={rule.left.kind === 'indicator' ? rule.left.indicator ?? 'close' : 'close'}
                onChange={(e) =>
                  updateOperand(idx, 'left', { kind: 'indicator', indicator: e.target.value })
                }
              >
                {INDICATOR_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </GlassSelect>

              <GlassSelect
                value={rule.operator}
                onChange={(e) =>
                  updateRule(idx, { operator: e.target.value as ConditionRule['operator'] })
                }
              >
                <option value="crosses_above">Crosses Above</option>
                <option value="crosses_below">Crosses Below</option>
                <option value="gt">&gt; Greater Than</option>
                <option value="gte">&gt;= Greater or Equal</option>
                <option value="lt">&lt; Less Than</option>
                <option value="lte">&lt;= Less or Equal</option>
                <option value="eq">= Equals</option>
              </GlassSelect>

              <GlassSelect
                value={rule.right.kind}
                onChange={(e) => {
                  const k = e.target.value as 'indicator' | 'number';
                  updateOperand(
                    idx,
                    'right',
                    k === 'indicator'
                      ? { kind: 'indicator', indicator: 'ema_20' }
                      : { kind: 'number', value: 50 },
                  );
                }}
              >
                <option value="indicator">Indicator</option>
                <option value="number">Fixed Value</option>
              </GlassSelect>

              {rule.right.kind === 'indicator' ? (
                <GlassSelect
                  value={rule.right.indicator ?? 'ema_20'}
                  onChange={(e) =>
                    updateOperand(idx, 'right', { kind: 'indicator', indicator: e.target.value })
                  }
                >
                  {INDICATOR_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </GlassSelect>
              ) : (
                <input
                  type="number"
                  step="any"
                  value={rule.right.value ?? 0}
                  onChange={(e) =>
                    updateOperand(idx, 'right', { kind: 'number', value: Number(e.target.value) })
                  }
                />
              )}

              <button
                type="button"
                className="secondary small"
                onClick={() =>
                  onChange({ ...group, conditions: group.conditions.filter((_, i) => i !== idx) })
                }
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function StrategyBuilderPanel({
  strategies,
  templates,
  onRefresh,
  onSelectForBacktest,
}: StrategyBuilderPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [strategyName, setStrategyName] = useState('');
  const [description, setDescription] = useState('');
  const [exchange, setExchange] = useState<AlgoExchange>('NSE');
  const [symbolsText, setSymbolsText] = useState('RELIANCE, TCS');
  const [timeframe, setTimeframe] = useState<AlgoTimeframe>('5m');
  const [direction, setDirection] = useState<AlgoDirection>('LONG');
  const [executionMode, setExecutionMode] = useState<AlgoExecutionMode>('PAPER');
  const [entryConditions, setEntryConditions] = useState<ConditionGroup>({
    logic: 'AND',
    conditions: [{ ...DEFAULT_RULE }],
  });
  const [exitConditions, setExitConditions] = useState<ConditionGroup>({
    logic: 'OR',
    conditions: [
      {
        left: { kind: 'indicator', indicator: 'ema_9' },
        operator: 'crosses_below',
        right: { kind: 'indicator', indicator: 'ema_20' },
      },
    ],
  });
  const [stopLossPct, setStopLossPct] = useState('1.5');
  const [targetPct, setTargetPct] = useState('3.0');
  const [trailingStopPct, setTrailingStopPct] = useState('');
  const [capitalAllocationPct, setCapitalAllocationPct] = useState('20');
  const [positionSizing, setPositionSizing] = useState<'fixed_capital_pct' | 'risk_per_trade' | 'fixed_qty'>('fixed_capital_pct');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [analyticsData, setAnalyticsData] = useState<{
    strategy: AlgoStrategy;
    summary: { totalTrades: number; winRate: number; realizedPnL: number; unrealizedPnL: number; openPositions: number };
    executions: Array<{ _id: string; symbol: string; signal: string; executionResult: string; candleTimestamp: string }>;
  } | null>(null);

  function resetForm() {
    setEditingId(null);
    setStrategyName('');
    setDescription('');
    setExchange('NSE');
    setSymbolsText('RELIANCE, TCS');
    setTimeframe('5m');
    setDirection('LONG');
    setExecutionMode('PAPER');
    setEntryConditions({ logic: 'AND', conditions: [{ ...DEFAULT_RULE }] });
    setExitConditions({ logic: 'OR', conditions: [] });
    setStopLossPct('1.5');
    setTargetPct('3.0');
    setTrailingStopPct('');
    setCapitalAllocationPct('20');
  }

  function loadIntoEditor(strat: AlgoStrategy) {
    setEditingId(strat._id);
    setStrategyName(strat.strategyName);
    setDescription(strat.description ?? '');
    setExchange(strat.exchange);
    setSymbolsText(strat.symbols.join(', '));
    setTimeframe(strat.timeframe);
    setDirection(strat.direction);
    setExecutionMode(strat.executionMode);
    setEntryConditions(strat.entryConditions);
    setExitConditions(strat.exitConditions ?? { logic: 'OR', conditions: [] });
    setStopLossPct(String(strat.riskConfiguration?.stopLossPct ?? 1.5));
    setTargetPct(String(strat.riskConfiguration?.targetPct ?? 3.0));
    setTrailingStopPct(
      strat.riskConfiguration?.trailingStopPct != null ? String(strat.riskConfiguration.trailingStopPct) : '',
    );
    setCapitalAllocationPct(String(strat.riskConfiguration?.capitalAllocationPct ?? 20));
    setPositionSizing(strat.riskConfiguration?.positionSizing ?? 'fixed_capital_pct');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function saveStrategy(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const symbols = symbolsText
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const payload = {
        strategyName,
        description,
        exchange,
        segment: 'EQUITY',
        symbols,
        timeframe,
        direction,
        executionMode,
        entryConditions,
        exitConditions,
        riskConfiguration: {
          stopLossPct: Number(stopLossPct) || 1.5,
          targetPct: Number(targetPct) || 3.0,
          trailingStopPct: trailingStopPct.trim() ? Number(trailingStopPct) : null,
          capitalAllocationPct: Number(capitalAllocationPct) || 20,
          positionSizing,
        },
      };
      if (editingId) {
        await api.patch(`/algo-trading/strategies/${editingId}`, payload);
        setNotice(`Updated strategy "${strategyName}".`);
      } else {
        await api.post('/algo-trading/strategies', payload);
        setNotice(`Created strategy "${strategyName}".`);
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save strategy');
    } finally {
      setBusy(false);
    }
  }

  async function cloneTemplate(key: string) {
    setBusy(true);
    setError('');
    try {
      await api.post(`/algo-trading/templates/${encodeURIComponent(key)}/clone`);
      setNotice('Example template added to your Strategy Library.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clone template');
    } finally {
      setBusy(false);
    }
  }

  async function runAction(path: string, method: 'post' | 'del', msg: string) {
    setBusy(true);
    setError('');
    try {
      if (method === 'del') await api.del(path);
      else await api.post(path);
      setNotice(msg);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  }

  async function inspectStrategy(id: string) {
    try {
      const data = await api.get<typeof analyticsData>(`/algo-trading/strategies/${id}/analytics`);
      setAnalyticsData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load strategy analytics');
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Visual Strategy Builder</p>
            <h2>{editingId ? 'Edit Strategy' : 'Create Algorithmic Strategy'}</h2>
            <p className="muted">
              Configure NSE/BSE symbols, deterministic indicators, and AND/OR entry &amp; exit rules without writing code.
            </p>
          </div>
          {editingId && (
            <button type="button" className="secondary small" onClick={resetForm}>
              Cancel Edit
            </button>
          )}
        </div>

        <form className="stack" onSubmit={saveStrategy}>
          <div className="planner-grid">
            <label>
              Strategy Name
              <input
                value={strategyName}
                onChange={(e) => setStrategyName(e.target.value)}
                placeholder="e.g. VWAP + EMA9 Momentum"
                required
              />
            </label>
            <label>
              Symbols (comma-separated)
              <input
                value={symbolsText}
                onChange={(e) => setSymbolsText(e.target.value)}
                placeholder="RELIANCE, TCS, INFY"
                required
              />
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
              Direction
              <GlassSelect value={direction} onChange={(e) => setDirection(e.target.value as AlgoDirection)}>
                <option value="LONG">Long Only</option>
                <option value="SHORT">Short Only</option>
                <option value="BOTH">Both</option>
              </GlassSelect>
            </label>
            <label>
              Execution Mode
              <GlassSelect value={executionMode} onChange={(e) => setExecutionMode(e.target.value as AlgoExecutionMode)}>
                <option value="PAPER">Paper Trading</option>
                <option value="BACKTEST">Backtest Only</option>
                <option value="LIVE">Live (Requires Explicit Auth)</option>
              </GlassSelect>
            </label>
          </div>

          <label className="algo-full-label">
            Description
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Hypothesis, setup notes, and session rules"
            />
          </label>

          <div className="two-col">
            <ConditionGroupEditor
              title="Entry Conditions"
              group={entryConditions}
              onChange={setEntryConditions}
            />
            <ConditionGroupEditor
              title="Exit Conditions"
              group={exitConditions}
              onChange={setExitConditions}
            />
          </div>

          <div className="planner-grid">
            <label>
              Stop Loss (%)
              <input type="number" step="0.1" min="0.05" value={stopLossPct} onChange={(e) => setStopLossPct(e.target.value)} />
            </label>
            <label>
              Target (%)
              <input type="number" step="0.1" min="0.05" value={targetPct} onChange={(e) => setTargetPct(e.target.value)} />
            </label>
            <label>
              Trailing Stop (% optional)
              <input
                type="number"
                step="0.1"
                min="0.05"
                value={trailingStopPct}
                onChange={(e) => setTrailingStopPct(e.target.value)}
                placeholder="Off"
              />
            </label>
            <label>
              Allocation (%)
              <input
                type="number"
                step="1"
                min="1"
                max="100"
                value={capitalAllocationPct}
                onChange={(e) => setCapitalAllocationPct(e.target.value)}
              />
            </label>
            <label>
              Position Sizing
              <GlassSelect value={positionSizing} onChange={(e) => setPositionSizing(e.target.value as typeof positionSizing)}>
                <option value="fixed_capital_pct">Fixed Capital %</option>
                <option value="risk_per_trade">Risk Per Trade %</option>
                <option value="fixed_qty">Fixed Quantity</option>
              </GlassSelect>
            </label>
          </div>

          {error && <p className="error">{error}</p>}
          {notice && <p className="success">{notice}</p>}

          <div className="chart-action-btns">
            <button type="submit" disabled={busy || !strategyName.trim()}>
              {busy ? 'Saving…' : editingId ? 'Save Changes' : 'Save Strategy'}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Example Strategy Templates</p>
            <h2>Demonstration Templates</h2>
            <p className="muted">
              Educational templates for backtesting and paper-trading verification — not profitable or recommended trading systems.
            </p>
          </div>
        </div>
        <div className="algo-template-grid">
          {templates.map((tpl) => (
            <div key={tpl.key} className="algo-template-card">
              <div className="algo-tpl-head">
                <strong>{tpl.strategyName}</strong>
                <span className="badge-soft">{tpl.timeframe} · {tpl.direction}</span>
              </div>
              <p className="muted small">{tpl.description}</p>
              <p className="warn-inline small">{tpl.templateDisclaimer}</p>
              <button
                type="button"
                className="secondary small"
                disabled={busy}
                onClick={() => void cloneTemplate(tpl.key)}
              >
                Use Example Template
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="section-head">
          <div>
            <h2>Strategy Library ({strategies.length})</h2>
            <p className="muted">Activate for Paper Trading, duplicate, inspect execution logs, or send directly to Backtest.</p>
          </div>
        </div>
        {strategies.length === 0 ? (
          <p className="muted">No saved strategies yet. Create one above or clone an example template.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Strategy</th>
                  <th>Symbols</th>
                  <th>TF / Mode</th>
                  <th>Status</th>
                  <th>SL / Target</th>
                  <th>Last Signal</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {strategies.map((s) => (
                  <tr key={s._id}>
                    <td>
                      <strong>{s.strategyName}</strong>
                      {s.isTemplate && <small className="block muted">Example template</small>}
                    </td>
                    <td>{s.exchange}: {s.symbols.join(', ')}</td>
                    <td>{s.timeframe} · {s.executionMode}</td>
                    <td>
                      <span className={`algo-status-pill ${s.status.toLowerCase()}`}>{s.status}</span>
                    </td>
                    <td>
                      {s.riskConfiguration?.stopLossPct ?? '—'}% / {s.riskConfiguration?.targetPct ?? '—'}%
                    </td>
                    <td>
                      {s.lastSignal ?? '—'}
                      {s.lastEvaluatedAt && <small className="block muted">{formatDateTime(s.lastEvaluatedAt)}</small>}
                    </td>
                    <td className="row-actions">
                      {s.status !== 'ACTIVE' && s.executionMode !== 'BACKTEST' && (
                        <button
                          type="button"
                          className="small"
                          onClick={() => void runAction(`/algo-trading/strategies/${s._id}/activate`, 'post', `Activated "${s.strategyName}"`)}
                        >
                          Activate
                        </button>
                      )}
                      {s.status === 'ACTIVE' && (
                        <button
                          type="button"
                          className="secondary small"
                          onClick={() => void runAction(`/algo-trading/strategies/${s._id}/pause`, 'post', `Paused "${s.strategyName}"`)}
                        >
                          Pause
                        </button>
                      )}
                      {s.status !== 'STOPPED' && (
                        <button
                          type="button"
                          className="secondary small"
                          onClick={() => void runAction(`/algo-trading/strategies/${s._id}/stop`, 'post', `Stopped "${s.strategyName}"`)}
                        >
                          Stop
                        </button>
                      )}
                      <button type="button" className="secondary small" onClick={() => onSelectForBacktest(s)}>
                        Backtest
                      </button>
                      <button type="button" className="secondary small" onClick={() => loadIntoEditor(s)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="secondary small"
                        onClick={() => void runAction(`/algo-trading/strategies/${s._id}/duplicate`, 'post', 'Strategy duplicated')}
                      >
                        Duplicate
                      </button>
                      <button type="button" className="secondary small" onClick={() => void inspectStrategy(s._id)}>
                        Analytics
                      </button>
                      <button
                        type="button"
                        className="secondary small"
                        onClick={() => void runAction(`/algo-trading/strategies/${s._id}`, 'del', 'Strategy deleted')}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {analyticsData && (
        <section className="card">
          <div className="section-head">
            <div>
              <h3>Strategy Execution Analytics: {analyticsData.strategy.strategyName}</h3>
              <p className="muted">
                Trades: {analyticsData.summary.totalTrades} · Win Rate: {analyticsData.summary.winRate}% · Realized:{' '}
                <span className={changeClass(analyticsData.summary.realizedPnL)}>{money(analyticsData.summary.realizedPnL)}</span> · Unrealized:{' '}
                <span className={changeClass(analyticsData.summary.unrealizedPnL)}>{money(analyticsData.summary.unrealizedPnL)}</span>
              </p>
            </div>
            <button type="button" className="secondary small" onClick={() => setAnalyticsData(null)}>
              Close
            </button>
          </div>
          {analyticsData.executions.length === 0 ? (
            <p className="muted">No execution history recorded yet for this strategy.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Candle Time</th>
                    <th>Symbol</th>
                    <th>Signal</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {analyticsData.executions.slice(0, 15).map((ex) => (
                    <tr key={ex._id}>
                      <td>{ex.candleTimestamp}</td>
                      <td>{ex.symbol}</td>
                      <td>{ex.signal}</td>
                      <td>{ex.executionResult}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
