import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { changeClass, formatDateTime } from '../../lib/format';
import type { AlgoStrategy, ConditionGroup, StrategyTemplate } from './types';

function summarizeGroup(group?: ConditionGroup): string {
  if (!group?.conditions?.length) return 'SL/Target only';
  return group.conditions
    .map((c) => {
      const l = c.left.kind === 'indicator' ? c.left.indicator : c.left.value;
      const r = c.right.kind === 'indicator' ? c.right.indicator : c.right.value;
      return `${l} ${c.operator} ${r}`;
    })
    .join(` ${group.logic} `);
}

export default function StrategyLibraryPage() {
  const navigate = useNavigate();
  const [strategies, setStrategies] = useState<Array<AlgoStrategy & {
    executionStatus?: string;
    currentVersion?: number;
    archived?: boolean;
    lastBacktestSummary?: { net_return_pct?: number; total_trades?: number; win_rate?: number };
  }>>([]);
  const [templates, setTemplates] = useState<StrategyTemplate[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [sRes, tRes] = await Promise.all([
        api.get<{ strategies: typeof strategies }>(
          `/algo-trading/strategies?includeArchived=${includeArchived ? 'true' : 'false'}`,
        ),
        api.get<{ templates: StrategyTemplate[] }>('/algo-trading/templates'),
      ]);
      setStrategies(sRes.strategies ?? []);
      setTemplates(tRes.templates ?? []);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load strategies');
    } finally {
      setLoading(false);
    }
  }, [includeArchived]);

  useEffect(() => {
    void load();
  }, [load]);

  async function runAction(id: string, endpoint: string, message: string) {
    setBusyId(id);
    setError('');
    setNotice('');
    try {
      await api.post(endpoint);
      setNotice(message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  }

  async function cloneTemplate(key: string) {
    setBusyId(key);
    setError('');
    try {
      await api.post(`/algo-trading/templates/${encodeURIComponent(key)}/clone`);
      setNotice('Example template cloned into Strategy Library.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clone template');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      <section className="algo-hero">
        <div>
          <p className="eyebrow" style={{ color: '#93c5fd' }}>Strategy Registry &amp; Version Control</p>
          <h1>Strategy Library</h1>
          <p style={{ color: '#cbd5e1' }}>
            Manage saved strategies, inspect entry/exit rules and latest backtests, launch visual workspaces, or start paper trading.
          </p>
        </div>
        <div className="algo-hero-badges">
          <Link className="button small" to="/algo-trading/strategy-builder">
            + New Visual Strategy
          </Link>
        </div>
      </section>

      {error && <p className="error">{error}</p>}
      {notice && <p className="success">{notice}</p>}

      <section className="card">
        <div className="section-head">
          <div>
            <h2>Saved Strategies ({strategies.length})</h2>
            <p className="muted">Clicking View or Edit opens the interactive TradingView visual strategy workspace.</p>
          </div>
          <label className="checkbox small">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
            />
            Show archived
          </label>
        </div>

        {loading ? (
          <p className="muted">Loading strategies…</p>
        ) : strategies.length === 0 ? (
          <p className="muted">No saved strategies yet. Create one in Strategy Builder or clone an example below.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Strategy</th>
                  <th>Symbol &amp; TF</th>
                  <th>Entry / Exit Rules</th>
                  <th>Last Backtest</th>
                  <th>Mode / Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {strategies.map((s) => (
                  <tr key={s._id} className={s.archived ? 'muted-row' : ''}>
                    <td>
                      <strong>{s.strategyName}</strong>
                      <small className="block muted">v{s.currentVersion ?? 1} · {s.direction}</small>
                    </td>
                    <td>
                      {s.exchange}: {s.symbols.join(', ')}
                      <small className="block muted">{s.timeframe}</small>
                    </td>
                    <td>
                      <small className="block"><strong>In:</strong> {summarizeGroup(s.entryConditions)}</small>
                      <small className="block muted"><strong>Out:</strong> {summarizeGroup(s.exitConditions)}</small>
                    </td>
                    <td>
                      {s.lastBacktestSummary?.net_return_pct != null ? (
                        <span className={changeClass(s.lastBacktestSummary.net_return_pct)}>
                          {s.lastBacktestSummary.net_return_pct}% ({s.lastBacktestSummary.total_trades ?? 0} trades)
                        </span>
                      ) : (
                        <span className="muted">Not run</span>
                      )}
                    </td>
                    <td>
                      <span className={`algo-status-pill ${(s.executionStatus ?? s.status).toLowerCase()}`}>
                        {s.executionStatus ?? s.status}
                      </span>
                      <small className="block muted">{s.executionMode}</small>
                    </td>
                    <td>{s.createdAt ? formatDateTime(s.createdAt) : '—'}</td>
                    <td className="row-actions">
                      <button
                        type="button"
                        className="small"
                        onClick={() => navigate(`/algo-trading/strategy-builder?id=${s._id}`)}
                      >
                        View
                      </button>
                      <button
                        type="button"
                        className="secondary small"
                        onClick={() => navigate(`/algo-trading/strategy-builder?id=${s._id}`)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="secondary small"
                        disabled={busyId === s._id}
                        onClick={() => void runAction(s._id, `/algo-trading/strategies/${s._id}/duplicate`, 'Strategy duplicated')}
                      >
                        Duplicate
                      </button>
                      <button
                        type="button"
                        className="secondary small"
                        disabled={busyId === s._id}
                        onClick={() => void runAction(s._id, `/algo-trading/strategies/${s._id}/backtest`, 'Backtest completed')}
                      >
                        Backtest
                      </button>
                      {s.status !== 'ACTIVE' && s.executionMode !== 'BACKTEST' && (
                        <button
                          type="button"
                          className="small"
                          disabled={busyId === s._id}
                          onClick={() => void runAction(s._id, `/algo-trading/strategies/${s._id}/start`, 'Paper trading started')}
                        >
                          Start Paper
                        </button>
                      )}
                      {s.status === 'ACTIVE' && (
                        <button
                          type="button"
                          className="secondary small"
                          disabled={busyId === s._id}
                          onClick={() => void runAction(s._id, `/algo-trading/strategies/${s._id}/pause`, 'Strategy paused')}
                        >
                          Pause
                        </button>
                      )}
                      {s.status !== 'STOPPED' && (
                        <button
                          type="button"
                          className="secondary small"
                          disabled={busyId === s._id}
                          onClick={() => void runAction(s._id, `/algo-trading/strategies/${s._id}/stop`, 'Strategy stopped')}
                        >
                          Stop
                        </button>
                      )}
                      {!s.archived && (
                        <button
                          type="button"
                          className="secondary small"
                          disabled={busyId === s._id}
                          onClick={() => void runAction(s._id, `/algo-trading/strategies/${s._id}/archive`, 'Strategy archived')}
                        >
                          Archive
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

      <section className="card">
        <h3>Example Strategy Templates (Demonstration Only)</h3>
        <div className="algo-template-grid">
          {templates.map((tpl) => (
            <div key={tpl.key} className="algo-template-card">
              <div className="algo-tpl-head">
                <strong>{tpl.strategyName}</strong>
                <span className="badge-soft">{tpl.timeframe}</span>
              </div>
              <p className="muted small">{tpl.description}</p>
              <p className="warn-inline small">{tpl.templateDisclaimer}</p>
              <button
                type="button"
                className="secondary small"
                disabled={busyId === tpl.key}
                onClick={() => void cloneTemplate(tpl.key)}
              >
                Clone to Library
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
