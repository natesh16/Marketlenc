import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { api } from '../../lib/api';
import { formatDateTime, relativeTime, safeUrl } from '../../lib/format';
import type { IndiaNewsResponse, IndiaNewsSection, NewsSentimentLabel } from '../../lib/types';

type NewsLanguage = 'en' | 'ta' | 'bilingual';

const SECTION_TABS = [
  { id: 'all', label: 'All sections (Split view)', taLabel: 'அனைத்து பிரிவுகள்' },
  { id: 'markets', label: 'Markets & Indices', taLabel: 'சந்தைகள் & குறியீடுகள்' },
  { id: 'economy', label: 'Finance, RBI & Economy', taLabel: 'நிதி, RBI & பொருளாதாரம்' },
  { id: 'corporate', label: 'Corporate & Earnings', taLabel: 'நிறுவனங்கள் & வருவாய்' },
  { id: 'national', label: 'National & Policy', taLabel: 'தேசிய & கொள்கை' },
  { id: 'commodities', label: 'Commodities & Global', taLabel: 'பொருட்கள் & உலக சந்தை' },
] as const;

const SECTION_TA_META: Record<string, { title: string; description: string }> = {
  markets: {
    title: 'சந்தைகள் & குறியீடுகள்',
    description: 'நிஃப்டி 50, சென்செக்ஸ், NSE/BSE வர்த்தகம், FII/DII ஓட்டம் மற்றும் துறை நகர்வுகள்.',
  },
  economy: {
    title: 'நிதி, RBI & பொருளாதாரம்',
    description: 'RBI நிதிக் கொள்கை, ரெப்போ விகிதம், வங்கித் துறை, பணவீக்கம் மற்றும் GDP தகவல்கள்.',
  },
  corporate: {
    title: 'நிறுவனங்கள் & வருவாய்',
    description: 'காலாண்டு முடிவுகள், IPO, இணைப்புகள், கையகப்படுத்துதல்கள் மற்றும் ஈவுத்தொகை.',
  },
  national: {
    title: 'தேசிய & கொள்கை',
    description: 'இந்திய தேசிய செய்திகள், மத்திய பட்ஜெட், SEBI விதிமுறைகள், வரி மற்றும் அரசு கொள்கைகள்.',
  },
  commodities: {
    title: 'பொருட்கள் & உலக சந்தை',
    description: 'தங்கம், கச்சா எண்ணெய், USD/INR அந்நியச் செலாவணி மற்றும் உலகளாவிய சந்தை குறிப்புகள்.',
  },
};

type SentimentFilter = 'all' | NewsSentimentLabel;

const SENTIMENT_META: Record<NewsSentimentLabel, { short: string; taShort: string; glyph: string }> = {
  positive: { short: 'Positive for Market', taShort: 'சந்தைக்கு நேர்மறை', glyph: '▲' },
  negative: { short: 'Negative for Market', taShort: 'சந்தைக்கு எதிர்மறை', glyph: '▼' },
  neutral: { short: 'Neutral', taShort: 'நடுநிலை', glyph: '•' },
};

export default function NewsPage() {
  const [data, setData] = useState<IndiaNewsResponse | null>(null);
  const [activeSection, setActiveSection] = useState<string>('all');
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilter>('all');
  const [language, setLanguage] = useState<NewsLanguage>('en');
  const [tamilMap, setTamilMap] = useState<Record<string, string>>({});
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [error, setError] = useState('');

  const tamilMapRef = useRef<Record<string, string>>({});
  tamilMapRef.current = tamilMap;
  const inFlightTextsRef = useRef<Set<string>>(new Set());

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

  const translateTexts = useCallback(async (texts: string[]) => {
    const missing = [...new Set(texts.map((t) => t.trim()).filter(Boolean))].filter(
      (t) => !(t in tamilMapRef.current) && !inFlightTextsRef.current.has(t),
    );
    if (missing.length === 0) return;

    for (const item of missing) inFlightTextsRef.current.add(item);
    setTranslating(true);
    setTranslateError('');

    try {
      const merged: Record<string, string> = {};
      for (let i = 0; i < missing.length; i += 40) {
        const chunk = missing.slice(i, i + 40);
        const res = await api.post<{ translations?: Record<string, string> }>('/market/news/translate', {
          texts: chunk,
          source: 'en',
          target: 'ta',
        });
        Object.assign(merged, res.translations ?? {});
      }
      if (Object.keys(merged).length > 0) {
        setTamilMap((prev) => ({ ...prev, ...merged }));
      }
    } catch (e) {
      setTranslateError(e instanceof Error ? e.message : 'Tamil translation temporarily unavailable');
    } finally {
      for (const item of missing) inFlightTextsRef.current.delete(item);
      setTranslating(false);
    }
  }, []);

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
        const taTitle = (tamilMap[item.title] ?? '').toLowerCase();
        const taReason = item.sentiment?.reason ? (tamilMap[item.sentiment.reason] ?? '').toLowerCase() : '';
        return (
          item.title.toLowerCase().includes(term) ||
          taTitle.includes(term) ||
          (item.publisher ?? '').toLowerCase().includes(term) ||
          (item.sentiment?.reason ?? '').toLowerCase().includes(term) ||
          taReason.includes(term) ||
          section.title.toLowerCase().includes(term)
        );
      });
      return {
        ...section,
        items: filteredItems,
        count: filteredItems.length,
      };
    });
  }, [allSections, activeSection, sentimentFilter, query, tamilMap]);

  // Automatically translate visible headlines & cues whenever Tamil or Bilingual mode is active.
  useEffect(() => {
    if (language === 'en' || visibleSections.length === 0) return;
    const batch: string[] = [];
    for (const sec of visibleSections) {
      for (const item of sec.items) {
        if (item.title) batch.push(item.title);
        if (item.sentiment?.reason && item.sentiment.label !== 'neutral') {
          batch.push(item.sentiment.reason);
        }
      }
    }
    if (batch.length > 0) {
      void translateTexts(batch);
    }
  }, [language, visibleSections, translateTexts]);

  const busy = refreshing || manualRefreshing;

  return (
    <div className="stack">
      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">India Financial &amp; National Desk</p>
            <h1>
              {language === 'ta'
                ? 'இந்திய நிதி, சந்தை & தேசிய செய்திகள்'
                : 'India Finance, Market & National News'}
            </h1>
            <p className="muted">
              {language === 'ta'
                ? 'இந்திய சந்தை, பொருளாதாரம், RBI, நிறுவனங்கள் மற்றும் தேசிய கொள்கை செய்திகள் தமிழில் மொழிபெயர்க்கப்பட்டு காட்டப்படுகின்றன.'
                : 'Latest Indian market, economy, RBI, corporate, and national policy headlines analyzed for market impact and split by section.'}
            </p>
          </div>
          <div className="result-actions">
            <div className="segmented" role="group" aria-label="News language translator">
              <button
                type="button"
                className={language === 'en' ? 'active' : ''}
                onClick={() => setLanguage('en')}
              >
                English
              </button>
              <button
                type="button"
                className={language === 'ta' ? 'active' : ''}
                onClick={() => setLanguage('ta')}
              >
                தமிழ்
              </button>
              <button
                type="button"
                className={language === 'bilingual' ? 'active' : ''}
                onClick={() => setLanguage('bilingual')}
              >
                EN + தமிழ்
              </button>
            </div>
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

        {language !== 'en' && (
          <div className="news-translate-bar">
            <span className={`live-pill ${translating ? '' : 'on'}`}>
              <span className="live-dot" aria-hidden />
              {translating ? 'Translating English → தமிழ்…' : 'English → தமிழ் Translator Active'}
            </span>
            {translateError && <span className="warn-inline">{translateError}</span>}
          </div>
        )}

        {rateLimitedUntil && Date.now() < rateLimitedUntil && (
          <p className="warn-inline">Rate limit reached; auto-refresh will resume automatically.</p>
        )}

        {moodSummary.total > 0 && (
          <div className="news-mood-bar" aria-label="Market news sentiment overview">
            <div className="news-mood-overall">
              <span className="muted small">
                {language === 'ta' ? 'செய்தி உணர்வு:' : 'Headline sentiment:'}
              </span>
              <span className={`sentiment-tag ${moodSummary.overall_label}`}>
                {SENTIMENT_META[moodSummary.overall_label].glyph}{' '}
                {language === 'ta'
                  ? SENTIMENT_META[moodSummary.overall_label].taShort
                  : moodSummary.overall_tag}
              </span>
            </div>
            <div className="news-mood-filters" role="group" aria-label="Filter news by market impact">
              <button
                type="button"
                className={`mood-chip ${sentimentFilter === 'all' ? 'active' : ''}`}
                onClick={() => setSentimentFilter('all')}
              >
                {language === 'ta' ? 'அனைத்தும்' : 'All'} ({moodSummary.total})
              </button>
              <button
                type="button"
                className={`mood-chip positive ${sentimentFilter === 'positive' ? 'active' : ''}`}
                onClick={() => setSentimentFilter('positive')}
              >
                ▲ {language === 'ta' ? 'நேர்மறை' : 'Positive'} ({moodSummary.positive})
              </button>
              <button
                type="button"
                className={`mood-chip negative ${sentimentFilter === 'negative' ? 'active' : ''}`}
                onClick={() => setSentimentFilter('negative')}
              >
                ▼ {language === 'ta' ? 'எதிர்மறை' : 'Negative'} ({moodSummary.negative})
              </button>
              <button
                type="button"
                className={`mood-chip neutral ${sentimentFilter === 'neutral' ? 'active' : ''}`}
                onClick={() => setSentimentFilter('neutral')}
              >
                • {language === 'ta' ? 'நடுநிலை' : 'Neutral'} ({moodSummary.neutral})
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
              placeholder={
                language === 'ta'
                  ? 'செய்திகள் அல்லது நிறுவனங்களைத் தேடுங்கள் (எ.கா. RBI, Nifty, SEBI)…'
                  : 'Filter headlines, topics, cues, or publishers (e.g. RBI, Nifty, SEBI, surge)…'
              }
              aria-label="Filter news headlines"
            />
          </div>
          {activeSection !== 'all' && (
            <button type="button" className="secondary small" onClick={() => setActiveSection('all')}>
              ← {language === 'ta' ? 'அனைத்து பிரிவுகள்' : 'All sections'}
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
                {language === 'ta' ? tab.taLabel : tab.label}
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
              language={language}
              tamilMap={tamilMap}
              onTranslateOne={(texts) => void translateTexts(texts)}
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
  language,
  tamilMap,
  onTranslateOne,
  focused,
  hasFilter,
  onFocus,
}: {
  section: IndiaNewsSection;
  language: NewsLanguage;
  tamilMap: Record<string, string>;
  onTranslateOne: (texts: string[]) => void;
  focused: boolean;
  hasFilter: boolean;
  onFocus: () => void;
}) {
  const [localExpanded, setLocalExpanded] = useState<Record<string, boolean>>({});
  const posCount = section.sentiment_summary?.positive ?? section.items.filter((i) => i.sentiment?.label === 'positive').length;
  const negCount = section.sentiment_summary?.negative ?? section.items.filter((i) => i.sentiment?.label === 'negative').length;
  const taSection = SECTION_TA_META[section.id];

  return (
    <section className="card news-section-card">
      <div className="section-head">
        <div>
          <div className="news-section-kicker">
            <span className={`news-section-pill ${section.id}`}>{section.items.length} stories</span>
            {posCount > 0 && (
              <span className="sentiment-mini positive">
                ▲ {posCount} {language === 'ta' ? 'நேர்மறை' : 'positive'}
              </span>
            )}
            {negCount > 0 && (
              <span className="sentiment-mini negative">
                ▼ {negCount} {language === 'ta' ? 'எதிர்மறை' : 'negative'}
              </span>
            )}
          </div>
          <h2>{language === 'ta' && taSection ? taSection.title : section.title}</h2>
          <p className="muted small">
            {language === 'ta' && taSection ? taSection.description : section.description}
          </p>
        </div>
        {!focused && (
          <button type="button" className="text-button" onClick={onFocus}>
            {language === 'ta' ? 'பிரிவைத் திற →' : 'Focus section →'}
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
            const taTitle = tamilMap[item.title];
            const taReason = sentiment?.reason ? tamilMap[sentiment.reason] : undefined;
            const showSingleTa = Boolean(localExpanded[item.title]);

            const primaryTitle =
              language === 'ta' && taTitle ? taTitle : item.title;
            const secondaryTitle =
              (language === 'bilingual' || showSingleTa) && taTitle && primaryTitle !== taTitle
                ? taTitle
                : language === 'ta' && taTitle
                  ? null
                  : null;

            return (
              <article key={`${section.id}-${idx}-${item.title}`} className="news-row">
                <div className="news-row-main">
                  <div className="news-row-tags">
                    <span
                      className={`sentiment-tag ${label}`}
                      title={sentiment?.reason ?? 'Headline market impact'}
                    >
                      {meta.glyph} {language === 'ta' ? meta.taShort : sentiment?.tag ?? meta.short}
                    </span>
                    {sentiment?.reason && label !== 'neutral' && (
                      <small className="news-cue">
                        {language === 'ta' && taReason ? taReason : sentiment.reason}
                      </small>
                    )}
                  </div>
                  {href ? (
                    <a className="news-headline-link" href={href} target="_blank" rel="noreferrer">
                      {primaryTitle}
                    </a>
                  ) : (
                    <strong>{primaryTitle}</strong>
                  )}
                  {secondaryTitle && (
                    <p className="news-ta-sub">{secondaryTitle}</p>
                  )}
                  {language === 'en' && showSingleTa && !taTitle && (
                    <p className="news-ta-cue">தமிழில் மொழிபெயர்க்கிறது…</p>
                  )}
                  {language === 'bilingual' && sentiment?.reason && taReason && (
                    <p className="news-ta-cue">{taReason}</p>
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
                <div className="news-row-actions">
                  {language === 'en' && (
                    <button
                      type="button"
                      className="text-button small"
                      onClick={() => {
                        const next = !localExpanded[item.title];
                        setLocalExpanded((prev) => ({ ...prev, [item.title]: next }));
                        if (next && !taTitle) {
                          const toTranslate = [item.title];
                          if (sentiment?.reason) toTranslate.push(sentiment.reason);
                          onTranslateOne(toTranslate);
                        }
                      }}
                    >
                      {showSingleTa ? 'Hide தமிழ்' : 'தமிழ்'}
                    </button>
                  )}
                  {href && (
                    <a className="news-read-link" href={href} target="_blank" rel="noreferrer">
                      {language === 'ta' ? 'படிக்க ↗' : 'Read ↗'}
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
