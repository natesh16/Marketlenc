import { useCallback, useMemo, useState } from 'react';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { api } from '../../lib/api';
import { formatDateTime, relativeTime, safeUrl } from '../../lib/format';
import type { IndiaNewsResponse, IndiaNewsSection, NewsSentimentLabel } from '../../lib/types';

const SECTION_TABS = [
  { id: 'all', label: 'All sections (Split view)' },
  { id: 'markets', label: 'Markets & Indices' },
  { id: 'economy', label: 'Finance, RBI & Economy' },
  { id: 'corporate', label: 'Corporate & Earnings' },
  { id: 'national', label: 'National & Policy' },
  { id: 'commodities', label: 'Commodities & Global' },
] as const;

type SentimentFilter = 'all' | NewsSentimentLabel;

const SENTIMENT_META: Record<NewsSentimentLabel, { short: string; glyph: string }> = {
  positive: { short: 'Positive for Market', glyph: '▲' },
  negative: { short: 'Negative for Market', glyph: '▼' },
  neutral: { short: 'Neutral', glyph: '•' },
};

export default function NewsPage() {
  const [data, setData] = useState<IndiaNewsResponse | null>(null);
  const [activeSection, setActiveSection] = useState<string>('all');
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilter>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (forceRefresh = false) => {
    try {
      const payload = await api.get<IndiaNewsResponse>(
        `/market/news/india?section=all&limit=12${forceRefresh ? '&refresh=true' : ''}`,
      );
      setData(payload);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load India financial & national news');
    } finally {
      setLoading(false);
    }
  }, []);

  const { refresh, refreshing, lastUpdatedAt, rateLimitedUntil } = useAutoRefresh(
    useCallback(() => load(false), [load]),
    {
      intervalMs: 300_000,
      staleAfterMs: 60_000,
    },
  );

  async function handleForceRefresh() {
    setManualRefreshing(true);
    try {
      await load(true);
    } finally {
      setManualRefreshing(false);
    }
  }

  const allSections = data?.sections ?? [];
  const totalCount = useMemo(
    () => allSections.reduce((sum, sec) => sum + sec.items.length, 0),
    [allSections],
  );

  const moodSummary = useMemo(() => {
    if (data?.market_sentiment) return data.market_sentiment;
    const allItems = allSections.flatMap((sec) => sec.items);
    const positive = allItems.filter((item) => item.sentiment?.label === 'positive').length;
    const negative = allItems.filter((item) => item.sentiment?.label === 'negative').length;
    const neutral = allItems.length - positive - negative;
    const overall_label: NewsSentimentLabel =
      positive > negative ? 'positive' : negative > positive ? 'negative' : 'neutral';
    const overall_tag =
      overall_label === 'positive'
        ? 'Positive Bias'
        : overall_label === 'negative'
          ? 'Negative Bias'
          : 'Balanced / Neutral';
    return { positive, negative, neutral, total: allItems.length, overall_label, overall_tag };
  }, [data, allSections]);

  const visibleSections = useMemo(() => {
    const term = query.trim().toLowerCase();
    const base =
      activeSection === 'all'
        ? allSections
        : allSections.filter((section) => section.id === activeSection);

    if (!term && sentimentFilter === 'all') return base;
    return base.map((section) => {
      const filteredItems = section.items.filter((item) => {
        const label = item.sentiment?.label ?? 'neutral';
        if (sentimentFilter !== 'all' && label !== sentimentFilter) return false;
        if (!term) return true;
        return (
          item.title.toLowerCase().includes(term) ||
          (item.publisher ?? '').toLowerCase().includes(term) ||
          (item.sentiment?.reason ?? '').toLowerCase().includes(term) ||
          section.title.toLowerCase().includes(term)
        );
      });
      return {
        ...section,
        items: filteredItems,
        count: filteredItems.length,
      };
    });
  }, [allSections, activeSection, sentimentFilter, query]);

  const busy = refreshing || manualRefreshing;

  return (
    <div className="stack">
      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">India Financial &amp; National Desk</p>
            <h1>India Finance, Market &amp; National News</h1>
            <p className="muted">
              Latest Indian market, economy, RBI, corporate, and national policy headlines analyzed for market impact and split by section.
            </p>
          </div>
          <div className="result-actions">
            <span className="badge-count static">{totalCount} headlines</span>
            {data?.fetched_at && <small className="muted">Updated {relativeTime(data.fetched_at)}</small>}
            {!data?.fetched_at && lastUpdatedAt && <small className="muted">Synced {relativeTime(lastUpdatedAt)}</small>}
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => void handleForceRefresh()}
            >
              {busy ? 'Refreshing…' : 'Refresh feeds'}
            </button>
          </div>
        </div>

        {rateLimitedUntil && Date.now() < rateLimitedUntil && (
          <p className="warn-inline">Rate limit reached; auto-refresh will resume automatically.</p>
        )}

        {moodSummary.total > 0 && (
          <div className="news-mood-bar" aria-label="Market news sentiment overview">
            <div className="news-mood-overall">
              <span className="muted small">Headline sentiment:</span>
              <span className={`sentiment-tag ${moodSummary.overall_label}`}>
                {SENTIMENT_META[moodSummary.overall_label].glyph} {moodSummary.overall_tag}
              </span>
            </div>
            <div className="news-mood-filters" role="group" aria-label="Filter news by market impact">
              <button
                type="button"
                className={`mood-chip ${sentimentFilter === 'all' ? 'active' : ''}`}
                onClick={() => setSentimentFilter('all')}
              >
                All ({moodSummary.total})
              </button>
              <button
                type="button"
                className={`mood-chip positive ${sentimentFilter === 'positive' ? 'active' : ''}`}
                onClick={() => setSentimentFilter('positive')}
              >
                ▲ Positive ({moodSummary.positive})
              </button>
              <button
                type="button"
                className={`mood-chip negative ${sentimentFilter === 'negative' ? 'active' : ''}`}
                onClick={() => setSentimentFilter('negative')}
              >
                ▼ Negative ({moodSummary.negative})
              </button>
              <button
                type="button"
                className={`mood-chip neutral ${sentimentFilter === 'neutral' ? 'active' : ''}`}
                onClick={() => setSentimentFilter('neutral')}
              >
                • Neutral ({moodSummary.neutral})
              </button>
            </div>
          </div>
        )}

        <div className="news-toolbar">
          <div className="news-filter-wrap">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter headlines, topics, cues, or publishers (e.g. RBI, Nifty, SEBI, surge)…"
              aria-label="Filter news headlines"
            />
          </div>
          {activeSection !== 'all' && (
            <button type="button" className="secondary small" onClick={() => setActiveSection('all')}>
              ← All sections
            </button>
          )}
        </div>

        <div className="tab-row news-tabs" role="tablist" aria-label="News sections">
          {SECTION_TABS.map((tab) => {
            const sectionCount =
              tab.id === 'all'
                ? totalCount
                : allSections.find((sec) => sec.id === tab.id)?.items.length ?? 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeSection === tab.id}
                className={activeSection === tab.id ? 'active' : ''}
                onClick={() => setActiveSection(tab.id)}
              >
                {tab.label}
                <span className="tab-count">{sectionCount}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="error" style={{ marginTop: 12 }}>
            {error}{' '}
            <button type="button" className="text-button" onClick={() => void refresh()}>
              Retry
            </button>
          </div>
        )}
      </section>

      {loading ? (
        <section className="card">
          <p className="muted">Gathering India financial, market, and national news sections…</p>
        </section>
      ) : visibleSections.length === 0 ? (
        <section className="card">
          <p className="muted">No news sections available right now. Try refreshing in a moment.</p>
        </section>
      ) : (
        <div className={activeSection === 'all' ? 'news-sections-grid' : 'stack'}>
          {visibleSections.map((section) => (
            <SectionNewsCard
              key={section.id}
              section={section}
              focused={activeSection !== 'all'}
              hasFilter={Boolean(query.trim()) || sentimentFilter !== 'all'}
              onFocus={() => setActiveSection(section.id)}
            />
          ))}
        </div>
      )}

      {data?.source && (
        <p className="muted small">
          Source: {data.source} · Market tags are generated deterministically from headline cues and are informational only (not investment advice).
        </p>
      )}
    </div>
  );
}

function SectionNewsCard({
  section,
  focused,
  hasFilter,
  onFocus,
}: {
  section: IndiaNewsSection;
  focused: boolean;
  hasFilter: boolean;
  onFocus: () => void;
}) {
  const posCount = section.sentiment_summary?.positive ?? section.items.filter((i) => i.sentiment?.label === 'positive').length;
  const negCount = section.sentiment_summary?.negative ?? section.items.filter((i) => i.sentiment?.label === 'negative').length;

  return (
    <section className="card news-section-card">
      <div className="section-head">
        <div>
          <div className="news-section-kicker">
            <span className={`news-section-pill ${section.id}`}>{section.items.length} stories</span>
            {posCount > 0 && <span className="sentiment-mini positive">▲ {posCount} positive</span>}
            {negCount > 0 && <span className="sentiment-mini negative">▼ {negCount} negative</span>}
          </div>
          <h2>{section.title}</h2>
          <p className="muted small">{section.description}</p>
        </div>
        {!focused && (
          <button type="button" className="text-button" onClick={onFocus}>
            Focus section →
          </button>
        )}
      </div>

      {section.items.length === 0 ? (
        <p className="muted">
          {hasFilter
            ? 'No matching headlines in this section for your active filter.'
            : section.status && section.status !== 'success'
              ? `Feed temporarily unavailable (${section.status}).`
              : 'No recent headlines in this section.'}
        </p>
      ) : (
        <div className="news-list">
          {section.items.map((item, idx) => {
            const href = safeUrl(item.url);
            const sentiment = item.sentiment;
            const label: NewsSentimentLabel = sentiment?.label ?? 'neutral';
            const meta = SENTIMENT_META[label];
            return (
              <article key={`${section.id}-${idx}-${item.title}`} className="news-row">
                <div className="news-row-main">
                  <div className="news-row-tags">
                    <span
                      className={`sentiment-tag ${label}`}
                      title={sentiment?.reason ?? 'Headline market impact'}
                    >
                      {meta.glyph} {sentiment?.tag ?? meta.short}
                    </span>
                    {sentiment?.reason && label !== 'neutral' && (
                      <small className="news-cue">{sentiment.reason}</small>
                    )}
                  </div>
                  {href ? (
                    <a className="news-headline-link" href={href} target="_blank" rel="noreferrer">
                      {item.title}
                    </a>
                  ) : (
                    <strong>{item.title}</strong>
                  )}
                  <p className="muted">
                    <span>{item.publisher ?? 'India News'}</span>
                    {item.published_at && (
                      <>
                        {' · '}
                        <span title={formatDateTime(item.published_at)}>{relativeTime(item.published_at)}</span>
                        {' · '}
                        <span>{formatDateTime(item.published_at)}</span>
                      </>
                    )}
                  </p>
                </div>
                {href && (
                  <a className="news-read-link" href={href} target="_blank" rel="noreferrer">
                    Read ↗
                  </a>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
