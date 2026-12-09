import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api';
import { relativeTime, safeUrl } from '../../../lib/format';
import type { IndiaNewsItem, IndiaNewsResponse, IndiaNewsSection } from '../../../lib/types';

interface NewsEntry extends IndiaNewsItem {
  sectionId: string;
  sectionTitle: string;
}

const SECTION_LABELS: Record<string, string> = {
  markets: 'Markets',
  economy: 'Economy',
  corporate: 'Corporate',
  national: 'National',
  commodities: 'Commodities',
};

function normaliseTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function sortTime(value?: string): number {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function flattenSections(sections: IndiaNewsSection[]): NewsEntry[] {
  const seenTitles = new Set<string>();
  const seenUrls = new Set<string>();
  const preferredOrder = ['markets', 'commodities', 'economy', 'corporate'];
  const bySection = new Map<string, NewsEntry[]>();

  const targetSections = sections.some((s) => preferredOrder.includes(s.id) && (s.items?.length ?? 0) > 0)
    ? sections.filter((s) => preferredOrder.includes(s.id))
    : sections;

  for (const section of targetSections) {
    const list: NewsEntry[] = [];
    for (const item of section.items ?? []) {
      if (!item.title) continue;
      const key = normaliseTitle(item.title);
      if (!key || seenTitles.has(key)) continue;
      if (item.url && seenUrls.has(item.url)) continue;
      seenTitles.add(key);
      if (item.url) seenUrls.add(item.url);
      list.push({
        ...item,
        sectionId: section.id,
        sectionTitle: SECTION_LABELS[section.id] ?? section.title,
      });
    }
    list.sort((a, b) => sortTime(b.published_at) - sortTime(a.published_at));
    bySection.set(section.id, list);
  }

  // Round-robin across Markets, Commodities, Economy, Corporate so bullion and equities both appear.
  const balanced: NewsEntry[] = [];
  let round = 0;
  while (balanced.length < 12) {
    let added = false;
    for (const secId of preferredOrder) {
      const bucket = bySection.get(secId);
      if (bucket && round < bucket.length) {
        balanced.push(bucket[round]);
        added = true;
      }
    }
    if (!added) break;
    round += 1;
  }

  if (balanced.length > 0) return balanced;
  return Array.from(bySection.values()).flat().sort((a, b) => sortTime(b.published_at) - sortTime(a.published_at));
}

export default function MarketNewsPanel() {
  const [data, setData] = useState<IndiaNewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const load = useCallback(async (force = false) => {
    if (force) setRefreshing(true);
    try {
      const payload = await api.get<IndiaNewsResponse>(
        `/market/news/india?section=all&limit=12${force ? '&refresh=true' : ''}`,
      );
      if (!mountedRef.current) return;
      setData(payload);
      setLastFetchedAt(new Date().toISOString());
      setError('');
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Market news is temporarily unavailable');
    } finally {
      if (!mountedRef.current) return;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load(false);
    const timer = window.setInterval(() => {
      if (!document.hidden) void load(false);
    }, 300_000);
    const onVisible = () => {
      if (!document.hidden && (!lastFetchedAt || Date.now() - Date.parse(lastFetchedAt) > 60_000)) {
        void load(false);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const entries = useMemo(() => flattenSections(data?.sections ?? []).slice(0, 5), [data]);

  const stale =
    Boolean(lastFetchedAt && Date.now() - Date.parse(lastFetchedAt) > 30 * 60_000) ||
    (entries.length > 0 && sortTime(entries[0]?.published_at) > 0 && Date.now() - sortTime(entries[0]?.published_at) > 24 * 60 * 60_000);

  return (
    <section className="home-panel home-news-panel" aria-labelledby="home-news-title">
      <div className="home-panel-head">
        <div className="home-panel-title-row">
          <span className="home-panel-mark" aria-hidden />
          <h2 id="home-news-title" className="home-panel-title">
            Market News
          </h2>
        </div>
        <div className="home-panel-actions">
          {stale && <span className="home-mini-badge warning">Stale</span>}
          <button
            type="button"
            className="home-icon-button"
            onClick={() => void load(true)}
            disabled={refreshing}
            title="Refresh market news"
            aria-label="Refresh market news"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 11a8 8 0 0 0-14.9-4M4 5v4h4M4 13a8 8 0 0 0 14.9 4M20 19v-4h-4" />
            </svg>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="home-skeleton-list" aria-live="polite">
          {[0, 1, 2, 3, 4].map((item) => (
            <div className="home-skeleton-row" key={item}>
              <span className="skeleton home-skeleton-line w-90" />
              <span className="skeleton home-skeleton-line w-55" />
            </div>
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="home-empty">
          <strong>{error ? 'News feed unavailable' : 'No recent headlines'}</strong>
          <p>
            {error
              ? 'The news provider did not respond. The rest of the terminal keeps working.'
              : 'Fresh financial headlines will appear here as soon as the provider publishes them.'}
          </p>
          {error && (
            <button type="button" className="secondary small" onClick={() => void load(true)}>
              Retry news
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="home-news-list">
            {entries.map((item, index) => {
              const href = safeUrl(item.url);
              const meta = (
                <>
                  <span className={`home-news-category ${item.sectionId}`}>{item.sectionTitle}</span>
                  <span className="home-news-source">{item.publisher ?? item.source ?? 'India News'}</span>
                  {item.published_at && (
                    <time dateTime={item.published_at} title={new Date(item.published_at).toLocaleString('en-IN')}>
                      {relativeTime(item.published_at)}
                    </time>
                  )}
                </>
              );
              const headline = item.title;
              return (
                <article className="home-news-item" key={`${item.sectionId}-${index}-${normaliseTitle(item.title)}`}>
                  {href ? (
                    <a href={href} target="_blank" rel="noreferrer" className="home-news-headline" title={headline}>
                      {headline}
                    </a>
                  ) : (
                    <strong className="home-news-headline">{headline}</strong>
                  )}
                  <div className="home-news-meta">{meta}</div>
                </article>
              );
            })}
          </div>
          <div className="home-panel-foot">
            <span className="home-footnote">
              {entries.length < 5 ? `Only ${entries.length} fresh headline${entries.length === 1 ? '' : 's'} available` : 'Latest five headlines'}
            </span>
            <Link to="/news" className="home-panel-link">
              News desk →
            </Link>
          </div>
        </>
      )}

      {error && entries.length > 0 && (
        <p className="home-inline-warning" role="status">
          Showing the last available headlines. Refresh failed.
        </p>
      )}
    </section>
  );
}
