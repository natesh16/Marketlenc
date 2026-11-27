import { useCallback, useEffect, useRef, useState } from 'react';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import StatGrid from '../../components/StatGrid';
import { useModal } from '../../hooks/useModal';
import { api, apiUrl } from '../../lib/api';
import { fileSize, formatDateTime, money, percent } from '../../lib/format';
import type { FilingSummary } from '../../lib/types';

type UploadKind = 'shareholding' | 'financial-xbrl';

interface UploadResult {
  status: string;
  filing?: Record<string, any>;
  preview?: any;
  warnings?: string[];
  message?: string;
}

export default function FilingsPage() {
  const [symbol, setSymbol] = useState('');
  const [kind, setKind] = useState<UploadKind>('shareholding');
  const [basis, setBasis] = useState('unspecified');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<UploadResult | null>(null);
  const [filings, setFilings] = useState<FilingSummary[]>([]);
  const [filter, setFilter] = useState('');
  const [loadingList, setLoadingList] = useState(false);
  const { modal, open, close } = useModal();
  const previewRef = useRef<HTMLDivElement | null>(null);

  const loadFilings = useCallback(async (symbolFilter = filter) => {
    setLoadingList(true);
    try {
      const query = symbolFilter.trim() ? `&symbol=${encodeURIComponent(symbolFilter.trim())}` : '';
      const payload = await api.get<{ filings: FilingSummary[] }>(`/filings?limit=100${query}`);
      setFilings(payload.filings ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load filings');
    } finally {
      setLoadingList(false);
    }
  }, [filter]);

  useEffect(() => {
    void loadFilings('');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setResult(null);
    if (!file || !symbol.trim()) {
      setError('Enter a stock symbol and select a filing.');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('symbol', symbol.trim().toUpperCase());
      form.append('file', file);
      if (kind === 'financial-xbrl') form.append('basis', basis);
      const payload = await api.form<UploadResult>(`/filings/${kind}`, form);
      setResult(payload);
      await loadFilings(symbol.trim());
      setTimeout(() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  }

  async function viewFiling(id: string) {
    try {
      const payload = await api.get<{ filing: Record<string, any> }>(`/filings/${id}`);
      setResult({ status: 'stored', filing: payload.filing, preview: payload.filing.extracted, warnings: payload.filing.warnings });
      setTimeout(() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load filing');
    }
  }

  async function deleteFiling(id: string, name: string) {
    if (!window.confirm(`Delete ${name}? The original file and parsed record will be removed.`)) return;
    try {
      await api.del(`/filings/${id}`);
      if (result?.filing?.id === id || result?.filing?._id === id) setResult(null);
      await loadFilings();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete filing');
    }
  }

  const preview = result?.preview ?? result?.filing?.extracted;

  return (
    <div className="stack">
      <section className="card">
        <p className="eyebrow">Primary evidence</p>
        <h1>Filing intake</h1>
        <p className="muted">
          Store the original exchange filing, extract facts with the retained V24 parsers and keep the parse output
          separate from the source bytes. Uploaded filings are supplied to research agents as attributed evidence.
        </p>

        <form className="form-grid" onSubmit={submit}>
          <label>
            Stock symbol
            <input value={symbol} onChange={(event) => setSymbol(event.target.value.toUpperCase())} placeholder="e.g. TCS" required />
          </label>
          <label>
            Filing type
            <select
              value={kind}
              onChange={(event) => {
                setKind(event.target.value as UploadKind);
                setResult(null);
              }}
            >
              <option value="shareholding">Shareholding pattern</option>
              <option value="financial-xbrl">Financial XBRL</option>
            </select>
          </label>
          {kind === 'financial-xbrl' && (
            <label>
              Reporting basis
              <select value={basis} onChange={(event) => setBasis(event.target.value)}>
                <option value="unspecified">Unspecified</option>
                <option value="standalone">Standalone</option>
                <option value="consolidated">Consolidated</option>
              </select>
            </label>
          )}
          <label>
            Filing file
            <input
              type="file"
              accept={kind === 'shareholding' ? '.csv,.xls,.xlsx,.xml,.xbrl,.zip' : '.xml,.xbrl,.zip'}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              required
            />
          </label>
          <div className="form-actions">
            <button disabled={busy}>{busy ? 'Extracting…' : 'Upload and extract'}</button>
            <small className="muted">Max 25 MB. SHA-256 duplicates are rejected idempotently.</small>
          </div>
        </form>
        {error && <p className="error">{error}</p>}
      </section>

      {result && (
        <section className="card" ref={previewRef}>
          <div className="section-head">
            <div>
              <h2>Extraction preview</h2>
              <p className={result.status === 'duplicate' ? 'warn-inline' : 'success'}>
                {result.status === 'duplicate'
                  ? result.message || 'This exact filing is already stored.'
                  : 'Extraction completed. Review the evidence below.'}
              </p>
            </div>
            {result.filing?.id && (
              <div className="source-actions">
                <a href={apiUrl(`/filings/${result.filing.id}/original`)} target="_blank" rel="noreferrer">Open original ↗</a>
                <a href={apiUrl(`/filings/${result.filing.id}`)} target="_blank" rel="noreferrer">Full record ↗</a>
              </div>
            )}
          </div>
          {result.warnings?.length ? (
            <ul className="quality-list">{result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
          ) : null}
          <FilingPreview filingType={result.filing?.filingType ?? kind} preview={preview} onOpen={open} />
        </section>
      )}

      <section className="card">
        <div className="section-head">
          <h2>Stored filings</h2>
          <form
            className="inline-form compact"
            onSubmit={(event) => {
              event.preventDefault();
              void loadFilings();
            }}
          >
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value.toUpperCase())}
              placeholder="Filter by symbol"
              aria-label="Filter filings by symbol"
            />
            <button className="secondary" disabled={loadingList}>{loadingList ? 'Loading…' : 'Filter'}</button>
            <button type="button" className="secondary" onClick={() => { setFilter(''); void loadFilings(''); }}>Reset</button>
          </form>
        </div>
        {filings.length === 0 ? (
          <p className="muted">No filings stored yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Symbol</th><th>Type</th><th>Period</th><th>File</th><th>Size</th><th>Uploaded</th><th />
                </tr>
              </thead>
              <tbody>
                {filings.map((row) => (
                  <tr key={row._id}>
                    <td><strong>{row.symbol}</strong></td>
                    <td>{row.filingType}</td>
                    <td>{row.reportingPeriod ?? '—'}</td>
                    <td title={row.originalName}>{row.originalName.length > 34 ? `${row.originalName.slice(0, 31)}…` : row.originalName}</td>
                    <td>{fileSize(row.sizeBytes)}</td>
                    <td>{formatDateTime(row.createdAt)}</td>
                    <td className="row-actions">
                      <button className="secondary small" onClick={() => void viewFiling(row._id)}>View</button>
                      <a className="button small" href={apiUrl(`/filings/${row._id}/original`)} target="_blank" rel="noreferrer">File</a>
                      <button className="danger small" onClick={() => void deleteFiling(row._id, row.originalName)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal data={modal} onClose={close} />
    </div>
  );
}

function FilingPreview({
  filingType,
  preview,
  onOpen,
}: {
  filingType: string;
  preview: any;
  onOpen: (title: string, value: unknown, meta?: string) => void;
}) {
  if (!preview) return <p className="muted">No extraction payload is available for this filing.</p>;

  if (filingType === 'shareholding') {
    const categories = preview.categories && typeof preview.categories === 'object'
      ? Object.entries(preview.categories).map(([key, value]: [string, any]) => ({
          category: value?.label ?? key,
          percentage: value?.percentage,
          shares: value?.shares,
          context: value?.context_id,
        }))
      : Array.isArray(preview.rows)
        ? preview.rows
        : [];
    return (
      <>
        <h3>Shareholding summary · {preview.period ?? 'period unavailable'}</h3>
        <StatGrid
          items={[
            { label: 'Promoter %', value: percent(preview.promoters_pct) },
            { label: 'DII %', value: percent(preview.dii_pct) },
            { label: 'FII %', value: percent(preview.fii_pct) },
            { label: 'Mutual funds %', value: percent(preview.mutual_funds_pct) },
          ]}
        />
        {preview.dii_components && (
          <DataTable
            rows={Object.entries(preview.dii_components).map(([component, value]) => ({ component, percentage: value }))}
            onOpen={onOpen}
          />
        )}
        <h3>Detailed categories</h3>
        <DataTable rows={categories as any[]} onOpen={onOpen} empty="No category rows were detected." />
        {preview.note && <p className="muted small">{preview.note}</p>}
      </>
    );
  }

  const documents = Array.isArray(preview) ? preview : [preview];
  return (
    <>
      {documents.map((document: any, index: number) => (
        <div key={index}>
          <h3>Financial XBRL · {document.ticker ?? 'ticker unavailable'}</h3>
          <StatGrid
            items={[
              { label: 'Mapped facts', value: document.mapped_facts_count ?? '—' },
              { label: 'Unmapped facts', value: document.unmapped_facts_count ?? '—' },
              { label: 'Periods', value: document.periods?.length ?? '—' },
              { label: 'SHA-256', value: document.source_hash_sha256 ? `${String(document.source_hash_sha256).slice(0, 16)}…` : '—' },
            ]}
          />
          {(document.periods ?? []).map((period: any, periodIndex: number) => (
            <div key={periodIndex} className="period-block">
              <h4>
                {period.period_end || 'Period unavailable'} · {period.period_type} · Context {period.context_id}
              </h4>
              <DataTable
                rows={Object.entries(period.metrics ?? {}).map(([metric, value]: [string, any]) => ({
                  metric,
                  value: value?.value,
                  unit: value?.unit,
                  concept: value?.concept,
                }))}
                onOpen={onOpen}
              />
              {period.unmapped_facts?.length ? (
                <details>
                  <summary>Unmapped facts ({period.unmapped_facts.length})</summary>
                  <DataTable rows={period.unmapped_facts} onOpen={onOpen} />
                </details>
              ) : null}
              {period.dimensions?.length ? (
                <details>
                  <summary>Context dimensions</summary>
                  <pre>{JSON.stringify(period.dimensions, null, 2)}</pre>
                </details>
              ) : null}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
