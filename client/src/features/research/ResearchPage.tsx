import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ProgressSteps from '../../components/ProgressSteps';
import StockSearchInput from '../../components/StockSearchInput';
import { API_BASE, api } from '../../lib/api';
import { formatDateTime, relativeTime } from '../../lib/format';
import type { ResearchRun } from '../../lib/types';
import ResearchView from './ResearchView';

interface RunSummary {
  _id: string;
  symbol: string;
  status: string;
  durationMs?: number;
  error?: string | null;
  createdAt: string;
  completedAt?: string | null;
}

export default function ResearchPage() {
  const { symbol: routeSymbol } = useParams();
  const navigate = useNavigate();
  const [input, setInput] = useState(routeSymbol?.toUpperCase() ?? '');
  const [forceRefresh, setForceRefresh] = useState(false);
  const [run, setRun] = useState<ResearchRun | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [history, setHistory] = useState<RunSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [loadingLatest, setLoadingLatest] = useState(false);
  const [error, setError] = useState('');

  const terminal = run?.status === 'completed' || run?.status === 'failed';

  useEffect(() => {
    setInput(routeSymbol?.toUpperCase() ?? '');
  }, [routeSymbol]);

  useEffect(() => {
    if (!routeSymbol) {
      setRun(null);
      setRunId(null);
      setHistory([]);
      return;
    }
    let alive = true;
    setLoadingLatest(true);
    setError('');
    api
      .get<{ run: ResearchRun }>(`/research/${encodeURIComponent(routeSymbol)}/latest`)
      .then((payload) => {
        if (!alive) return;
        setRun(payload.run);
        setRunId(payload.run._id);
      })
      .catch(() => {
        if (!alive) return;
        setRun(null);
        setRunId(null);
      })
      .finally(() => alive && setLoadingLatest(false));
    api
      .get<{ runs: RunSummary[] }>(`/research/${encodeURIComponent(routeSymbol)}/history`)
      .then((payload) => alive && setHistory(payload.runs ?? []))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [routeSymbol]);

  useEffect(() => {
    if (!runId || terminal) return;
    const source = new EventSource(`${API_BASE}/research/runs/${runId}/stream`);
    const handler = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as Record<string, any>;
        if (payload.type === 'progress') {
          setRun((previous) =>
            previous
              ? { ...previous, status: 'running', progress: [...(previous.progress ?? []), payload as never] }
              : previous,
          );
          return;
        }
        if (payload.type === 'snapshot') {
          setRun((previous) =>
            previous
              ? { ...previous, status: payload.status, progress: payload.progress ?? previous.progress }
              : previous,
          );
          return;
        }
        if (payload.type === 'retrying') {
          setRun((previous) => (previous ? { ...previous, status: 'queued' } : previous));
          return;
        }
        source.close();
        void refreshRun(runId);
      } catch {
        // Ignore malformed frames.
      }
    };
    source.addEventListener('run', handler as EventListener);
    const pollTimer = window.setInterval(() => {
      if (!document.hidden) void refreshRun(runId);
    }, 5_000);
    return () => {
      clearInterval(pollTimer);
      source.close();
    };
  }, [runId, terminal]);

  async function refreshRun(id: string) {
    try {
      const payload = await api.get<{ run: ResearchRun }>(`/research/runs/${id}`);
      setRun(payload.run);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the research run');
    }
  }

  async function start(event?: React.FormEvent) {
    event?.preventDefault();
    const symbol = input.trim().toUpperCase();
    if (!symbol) {
      setError('Enter an NSE/BSE ticker symbol.');
      return;
    }
    setBusy(true);
    setError('');
    setRun(null);
    setRunId(null);
    try {
      const payload = await api.post<{ runId: string; status: string; run: ResearchRun }>(
        `/research/${encodeURIComponent(symbol)}`,
        { refresh: forceRefresh },
      );
      setRun(payload.run);
      setRunId(payload.runId);
      if (payload.status === 'completed') await refreshRun(payload.runId);
      if (routeSymbol?.toUpperCase() !== symbol) navigate(`/research/${symbol}`);
      const historyPayload = await api.get<{ runs: RunSummary[] }>(`/research/${encodeURIComponent(symbol)}/history`);
      setHistory(historyPayload.runs ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Research request failed');
    } finally {
      setBusy(false);
    }
  }

  const running = run && (run.status === 'queued' || run.status === 'running');

  return (
    <div className="stack">
      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Evidence-first research</p>
            <h1>Run complete research</h1>
            <p className="muted">
              Five specialist agents run on the supplied market and news evidence. Documented data gaps are
              preserved rather than filled in.
            </p>
          </div>
        </div>

        <form className="research-form" onSubmit={start}>
          <label>
            Stock symbol
            <StockSearchInput
              value={input}
              onChange={setInput}
              placeholder="Search stock or company (e.g. ITC, TCS)"
              required
            />
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={forceRefresh} onChange={(event) => setForceRefresh(event.target.checked)} />
            Force fresh provider data
          </label>
          <button disabled={busy || Boolean(running)}>
            {busy ? 'Queuing…' : running ? 'Research running…' : 'Run complete research'}
          </button>
        </form>
        {error && <p className="error">{error}</p>}
        {loadingLatest && <p className="muted">Loading the latest stored run…</p>}
      </section>

      {running && (
        <section className="card">
          <div className="section-head">
            <h2>{run?.symbol} · research in progress</h2>
            <span className="muted">{relativeTime(run?.createdAt)}</span>
          </div>
          <ProgressSteps progress={run?.progress} status={run?.status ?? 'queued'} />
          <p className="muted small">
            The job continues on the server if you navigate away. Results are stored in the research history.
          </p>
        </section>
      )}

      {run?.status === 'failed' && (
        <section className="card">
          <h2>Research failed</h2>
          <p className="error">{run.error || 'The research pipeline did not complete.'}</p>
          <ProgressSteps progress={run.progress} status={run.status} />
          <button className="secondary" onClick={() => void start()} type="button">Retry</button>
        </section>
      )}

      {run?.status === 'completed' && run.result && <ResearchView result={run.result} />}
      {run?.status === 'completed' && !run.result && (
        <section className="card"><p className="muted">Loading stored result…</p></section>
      )}

      {history.length > 1 && (
        <section className="card">
          <h2>Run history</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Requested</th><th>Status</th><th>Duration</th><th>Error</th><th /></tr>
              </thead>
              <tbody>
                {history.map((item) => (
                  <tr key={item._id}>
                    <td>{formatDateTime(item.createdAt)}</td>
                    <td>{item.status}</td>
                    <td>{item.durationMs ? `${(item.durationMs / 1000).toFixed(1)}s` : '—'}</td>
                    <td className="muted">{item.error ?? '—'}</td>
                    <td>
                      <button
                        className="secondary small"
                        onClick={() => {
                          setRunId(item._id);
                          void refreshRun(item._id);
                        }}
                      >
                        Open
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
