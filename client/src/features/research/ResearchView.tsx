import { useState } from 'react';
import DataTable from '../../components/DataTable';
import PriceChart from '../../components/PriceChart';
import StatGrid from '../../components/StatGrid';
import Modal from '../../components/Modal';
import { useModal } from '../../hooks/useModal';
import { apiUrl } from '../../lib/api';
import { changeClass, formatDateTime, money, percent, relativeTime, safeUrl, signedPercent } from '../../lib/format';
import type { ResearchResult } from '../../lib/types';

export default function ResearchView({ result }: { result: ResearchResult }) {
  const { modal, open, close } = useModal();
  const [tab, setTab] = useState<'overview' | 'ownership' | 'sources'>('overview');
  const agents = result.agents ?? {};
  const health = result.agent_health;
  const shareholding = result.shareholding ?? {};
  const categories = shareholding.categories && typeof shareholding.categories === 'object'
    ? Object.entries(shareholding.categories as Record<string, any>).map(([key, value]) => ({
        category: value?.label ?? key,
        percentage: value?.percentage,
        shares: value?.shares,
        context: value?.context_id,
      }))
    : Array.isArray(shareholding.rows)
      ? (shareholding.rows as Array<Record<string, unknown>>)
      : [];

  const changes = shareholding.quarterly_change_pp as Record<string, number | null> | undefined;
  const market = result.market ?? {};
  const technicals = result.technicals ?? {};
  const fundamentals = result.fundamentals ?? {};
  const flags: Array<Record<string, any>> = result.deterministic_research?.risk_flags ?? [];

  function downloadJson() {
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `MarketLens_${result.symbol}_research.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="stack">
      <section className="card result-header">
        <div>
          <p className="eyebrow">Research result</p>
          <h1>{result.company?.name || result.symbol} <span className="muted">{result.symbol}</span></h1>
          <p className="muted">
            Generated {formatDateTime(result.generated_at_utc)}
            {result.pipeline?.duration_ms ? ` · ${(Number(result.pipeline.duration_ms) / 1000).toFixed(1)}s` : ''}
            {result.pipeline?.pack_cache === 'hit' ? ' · cached market pack' : ''}
            {' · '}
            {result.data_quality?.primary_market_source ?? 'Source not specified'}
          </p>
        </div>
        <div className="result-actions">
          <span className={`health-pill ${health?.complete ? 'good' : 'warn'}`}>
            {health?.successful_agents ?? 0}/{health?.total_agents ?? 5} agents
          </span>
          <button className="secondary" onClick={downloadJson} type="button">Export JSON</button>
        </div>
      </section>

      <StatGrid
        items={[
          { label: 'Latest price', value: money(market.price, market.currency ?? 'INR') },
          { label: 'Daily change', value: signedPercent(market.change_pct), className: changeClass(market.change_pct) },
          { label: '52-week high', value: money(market['52w_high']) },
          { label: '52-week low', value: money(market['52w_low']) },
          { label: 'P/E', value: fundamentals.pe == null ? '—' : Number(fundamentals.pe).toFixed(2) },
          { label: 'RSI-14', value: technicals.rsi14 == null ? '—' : Number(technicals.rsi14).toFixed(1) },
          { label: 'MA50', value: money(technicals.ma50) },
          { label: 'MA200', value: money(technicals.ma200) },
        ]}
      />

      <div className="tab-row">
        {(['overview', 'ownership', 'sources'] as const).map((item) => (
          <button key={item} className={tab === item ? 'active' : ''} onClick={() => setTab(item)} type="button">
            {item === 'overview' ? 'Research' : item === 'ownership' ? 'Ownership' : 'Evidence'}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          <PriceChart symbol={result.symbol} />

          <section className="card">
            <div className="section-head">
              <h2>Research synthesis</h2>
              <span className="muted">AI-generated · evidence must be verified</span>
            </div>
            <AgentCard title="Executive synthesis" agent={agents.synthesis} onRead={open} />
            <div className="agent-grid">
              {(['fundamental', 'technical', 'news', 'risk'] as const).map((name) => (
                <AgentCard
                  key={name}
                  title={`${name[0].toUpperCase()}${name.slice(1)} analysis`}
                  agent={agents[name]}
                  onRead={open}
                />
              ))}
            </div>
          </section>

          <section className="card">
            <h2>Deterministic research checks</h2>
            <p className="muted">Computed outside the language model from the supplied data.</p>
            <DataTable
              rows={flags.map((flag) => ({ type: flag.type, severity: flag.severity, finding: flag.finding }))}
              onOpen={open}
              empty="No deterministic flags were raised."
            />
          </section>

          {Array.isArray(result.news) && result.news.length > 0 && (
            <section className="card">
              <h2>Recent news headlines</h2>
              <p className="muted">Headlines are discovery evidence, not verified article-body analysis.</p>
              <div className="news-list">
                {result.news.slice(0, 20).map((item, index) => {
                  const url = safeUrl(item.url);
                  return (
                    <div className="news-row" key={`${item.title}-${index}`}>
                      <div>
                        <strong>{item.title || 'Untitled headline'}</strong>
                        <p className="muted">
                          {item.publisher || item.source || 'Publisher unavailable'} ·{' '}
                          {item.published_at || 'Publication date unavailable'}
                        </p>
                      </div>
                      {url ? (
                        <a href={url} target="_blank" rel="noreferrer">Open article ↗</a>
                      ) : (
                        <button className="text-button" onClick={() => open('News headline', item.title, item.publisher)}>
                          View details
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {tab === 'ownership' && (
        <>
          <section className="card">
            <div className="section-head">
              <h2>Shareholding evidence</h2>
              <span className="muted">{shareholding.source ?? 'No uploaded filing evidence'}</span>
            </div>
            {shareholding.official_filing?.source_file ? (
              <p className="muted small">
                Latest filing: {shareholding.official_filing.source_file}
                {shareholding.official_filing.period ? ` · ${shareholding.official_filing.period}` : ''}
              </p>
            ) : (
              <p className="warn-inline">No official shareholding filing is stored for this symbol. Upload one on the Filings page to replace provider estimates.</p>
            )}
            <StatGrid
              items={[
                { label: 'Promoter %', value: percent(shareholding.promoters_pct) },
                { label: 'DII %', value: percent(shareholding.dii_pct), hint: ppChange(changes?.dii_pct) },
                { label: 'FII / FPI %', value: percent(shareholding.fii_pct), hint: ppChange(changes?.fii_pct) },
                { label: 'Mutual funds %', value: percent(shareholding.mutual_funds_pct) },
              ]}
            />
            {shareholding.trend_periods?.latest && (
              <p className="muted small">
                Quarter-on-quarter movement compares {shareholding.trend_periods.previous} with {shareholding.trend_periods.latest}. Percentage-point changes are only shown between comparable uploaded filing periods.
              </p>
            )}
            <h3>Detailed categories</h3>
            <DataTable rows={categories as any[]} onOpen={open} empty="No category rows were returned by the parser." />
          </section>

          <section className="card">
            <h2>Operating and valuation context</h2>
            <DataTable
              rows={[
                { metric: 'Revenue (latest annual)', value: money(fundamentals.revenue) },
                { metric: 'Net income', value: money(fundamentals.net_income) },
                { metric: 'ROE %', value: fundamentals.roe_pct == null ? '—' : percent(fundamentals.roe_pct) },
                { metric: 'ROCE %', value: fundamentals.roce_pct == null ? '—' : percent(fundamentals.roce_pct) },
                { metric: 'Debt / equity', value: fundamentals.debt_to_equity == null ? '—' : Number(fundamentals.debt_to_equity).toFixed(2) },
                { metric: 'Operating cash flow', value: money(fundamentals.operating_cash_flow) },
                { metric: 'Free cash flow', value: money(fundamentals.free_cash_flow) },
                { metric: 'Dividend yield', value: fundamentals.dividends?.trailing_12m_yield_pct == null ? '—' : percent(fundamentals.dividends.trailing_12m_yield_pct) },
              ]}
            />
          </section>
        </>
      )}

      {tab === 'sources' && (
        <>
          <section className="card">
            <h2>Uploaded filing evidence</h2>
            <p className="muted">
              These are the exact files stored in this MarketLens instance and supplied to the research agents.
            </p>
            {result.uploaded_filings?.length ? (
              <div className="source-list">
                {result.uploaded_filings.map((filing: any) => (
                  <div className="source-row" key={filing.id}>
                    <div>
                      <strong>{filing.original_name}</strong>
                      <p className="muted">
                        {filing.symbol} · {filing.filing_type}
                        {filing.period ? ` · ${filing.period}` : ''}
                        {filing.basis ? ` · ${filing.basis}` : ''}
                        {filing.uploaded_at ? ` · uploaded ${formatDateTime(filing.uploaded_at)}` : ''}
                      </p>
                      <small className="muted">SHA-256: {filing.sha256}</small>
                    </div>
                    <div className="source-actions">
                      <a href={apiUrl(`/filings/${filing.id}/original`)} target="_blank" rel="noreferrer">Original filing</a>
                      <a href={apiUrl(`/filings/${filing.id}`)} target="_blank" rel="noreferrer">Extracted record</a>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">No uploaded filing is stored for this ticker yet.</p>
            )}
          </section>

          {Array.isArray(result.official_financial_filings) && result.official_financial_filings.length > 0 && (
            <section className="card">
              <h2>Financial XBRL evidence</h2>
              <div className="source-list">
                {result.official_financial_filings.map((filing: any, index: number) => (
                  <div className="source-row" key={index}>
                    <div>
                      <strong>{filing.source_file ?? 'Financial filing'}</strong>
                      <p className="muted">
                        {filing.basis ?? 'unspecified'} · {filing.periods?.length ?? 0} period(s) ·{' '}
                        {filing.mapped_facts_count ?? '—'} mapped / {filing.unmapped_facts_count ?? '—'} unmapped facts
                      </p>
                      <small className="muted">Contexts and dimensions are preserved in the extracted record.</small>
                    </div>
                    {filing.filing_id && (
                      <div className="source-actions">
                        <a href={apiUrl(`/filings/${filing.filing_id}`)} target="_blank" rel="noreferrer">Extracted record</a>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="card">
            <h2>Official exchange filing portals</h2>
            <div className="source-chips">
              {(result.source_links ?? []).map((source: any) => {
                const url = safeUrl(source.url);
                return url ? (
                  <a key={source.url} className="source-link" href={url} target="_blank" rel="noreferrer" title={url}>
                    {source.name} ↗
                  </a>
                ) : null;
              })}
            </div>
          </section>

          <section className="card">
            <h2>Data provider and methodology sources</h2>
            <DataTable
              rows={(result.source_registry ?? []).map((source: any) => ({
                name: source.name,
                category: source.category,
                status: source.status,
                cost: source.cost,
                url: source.url,
              }))}
              onOpen={open}
            />
          </section>

          <section className="card">
            <h2>Data quality and limitations</h2>
            <ul className="quality-list">
              {(result.data_quality?.known_gaps ?? []).map((gap, index) => <li key={index}>{gap}</li>)}
            </ul>
            {result.disclaimer && <p className="disclaimer">{result.disclaimer}</p>}
          </section>
        </>
      )}

      <Modal data={modal} onClose={close} />
    </div>
  );
}

function ppChange(value: number | null | undefined) {
  if (value == null || !Number.isFinite(Number(value))) return undefined;
  const number = Number(value);
  return `${number > 0 ? '+' : ''}${number.toFixed(2)} pp vs prior filing`;
}

function AgentCard({
  title,
  agent,
  onRead,
}: {
  title: string;
  agent: any;
  onRead: (title: string, text: unknown, meta?: string) => void;
}) {
  if (!agent) {
    return (
      <article className="agent-card">
        <small>{title}</small>
        <p className="muted">Agent result unavailable.</p>
      </article>
    );
  }
  const full = [
    agent.summary,
    ...(agent.positives ?? []).map((item: string) => `Positive: ${item}`),
    ...(agent.concerns ?? []).map((item: string) => `Concern: ${item}`),
    ...(agent.missing_data ?? []).map((item: string) => `Missing data: ${item}`),
    ...(agent.evidence_used ?? []).map((item: string) => `Evidence: ${item}`),
  ]
    .filter(Boolean)
    .join('\n\n');
  const summary = String(agent.summary || 'No summary returned');
  return (
    <article className={`agent-card ${agent.provider === 'none' ? 'degraded' : ''}`}>
      <div className="card-kicker">
        <small>{title} · {agent.provider || 'AI unavailable'}</small>
        <span className={`confidence ${agent.confidence ?? 'low'}`}>{agent.confidence || 'unknown'} confidence</span>
      </div>
      <p className="agent-preview">{summary.length > 280 ? `${summary.slice(0, 280).trimEnd()}…` : summary}</p>
      <div className="card-actions">
        <button
          className="text-button"
          onClick={() =>
            onRead(
              title,
              full || 'No detailed analysis returned.',
              `Confidence: ${agent.confidence || 'unknown'} · Provider: ${agent.provider || 'unavailable'}${agent.latency_ms ? ` · ${agent.latency_ms} ms` : ''}`,
            )
          }
        >
          Read full analysis
        </button>
        {agent.missing_data?.length > 0 && <span className="muted">{agent.missing_data.length} data gaps</span>}
      </div>
    </article>
  );
}
