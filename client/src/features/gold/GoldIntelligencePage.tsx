import { useCallback, useEffect, useMemo, useState } from 'react';
import GlassSelect from '../../components/GlassSelect';
import Modal from '../../components/Modal';
import { useModal } from '../../hooks/useModal';
import { api } from '../../lib/api';
import { changeClass, formatDateTime, relativeTime } from '../../lib/format';
import GoldPriceChart, { type GoldCandle } from './GoldPriceChart';

type GoldInstrumentKey = 'XAUUSD' | 'MCX_GOLD' | 'MCX_GOLD_MINI' | 'USDINR' | 'XAGUSD' | 'GOLD_24K_INR' | 'GOLD_22K_INR';
type GoldInstrument = {
  instrument: string; label: string; marketType: string; currency: string; timeframe: string;
  quote: { price: number; change: number | null; changePct: number | null; open: number | null; previousClose: number | null; high: number | null; low: number | null } | null;
  candles: GoldCandle[]; technical: Record<string, any> | null; provider: string | null; delaySeconds: number | null; asOf: string | null; stale: boolean; marketStatus: string; error: string | null;
};
type Article = { _id?: string; headline: string; publisher: string; publishedAt: string; url: string; source: string; analysis?: { category?: string; instruments?: string[] | string; sentiment?: string; impact_horizon?: string; expected_volatility?: string; summary?: string; why_it_matters?: string; impact?: string; confidence?: string; evidence?: string[] | string; interpretation?: string } | null };

function normalizeList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item ?? '').trim()).filter(Boolean);
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  return [];
}
type Overview = {
  instruments: Record<GoldInstrumentKey, GoldInstrument>;
  indiaMarket?: { impliedSpotEquivalentInrPer10g: number | null; stale: boolean; asOf: string | null; basis: string; disclaimer: string };
  dataCoverageIssues?: string[];
  retailGold: Record<string, { label: string; status: string; quote: { price: number; am?: number | null; pm?: number | null; change?: number | null; changePct?: number | null; unit?: string } | null; provider: string | null; asOf?: string | null; stale?: boolean }>;
  news: { articles: Article[]; provider: string; asOf: string; ai: { provider?: string; confidence?: string; error?: string } };
  economicEvents: { status: string; events: Array<Record<string, unknown>>; missing?: string };
  signals: Array<{ instrument: string; direction: string; setup: string; status: string; evidence: string[] }>;
  intelligenceScore: { score: number | null; label: string; components: Record<string, number | null>; weights: Record<string, number>; missingData: string[]; asOf: string; explanation: string };
  asOf: string;
};
type AlertRule = { _id: string; instrument: GoldInstrumentKey; type: string; threshold?: number | null; direction: string; enabled: boolean; cooldownMinutes: number };
type AlertEvent = { _id: string; instrument: string; title: string; message: string; createdAt: string; readAt?: string | null };

const TIMEFRAMES = ['1m','5m','15m','30m','1h','4h','1d'] as const;
const INSTRUMENTS: Array<{ key: GoldInstrumentKey; title: string }> = [
  { key: 'MCX_GOLD', title: 'MCX Gold Futures' }, { key: 'MCX_GOLD_MINI', title: 'MCX Gold Mini' }, { key: 'XAUUSD', title: 'Global Spot Gold · XAU/USD' },
  { key: 'USDINR', title: 'USD / INR' }, { key: 'XAGUSD', title: 'Spot Silver · XAG/USD' },
];
const GLOBAL_INSTRUMENTS = INSTRUMENTS.filter(({ key }) => ['XAUUSD','USDINR','XAGUSD'].includes(key));
const ALERT_TYPES = [
  ['price_above','Price above'],['price_below','Price below'],['change_pct_above','Daily move above %'],['change_pct_below','Daily drop above %'],
  ['technical_breakout','Support / resistance break'],['news_sentiment','Bullish / bearish news'],['high_volatility','High volatility %'],['sentiment_disagreement','Technical / news disagreement'],
] as const;

function priceText(value: number | null | undefined, key: string, currency?: string) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  if (key === 'XAUUSD' || key === 'XAGUSD') return `$${n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:3})}`;
  if (key === 'USDINR') return `₹${n.toFixed(4)}`;
  if (currency === 'INR/10g') return `₹${n.toLocaleString('en-IN',{maximumFractionDigits:2})}`;
  return n.toLocaleString('en-IN',{maximumFractionDigits:2});
}

function LabelValue({ label, value }: { label: string; value: string }) {
  return <div className="gold-detail-item"><span>{label}</span><strong>{value}</strong></div>;
}

export default function GoldIntelligencePage() {
  const [timeframe, setTimeframe] = useState<(typeof TIMEFRAMES)[number]>('5m');
  const [activeInstrument, setActiveInstrument] = useState<GoldInstrumentKey>('MCX_GOLD');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [alertInstrument, setAlertInstrument] = useState<GoldInstrumentKey>('MCX_GOLD');
  const [alertType, setAlertType] = useState<string>('price_above');
  const [threshold, setThreshold] = useState('');
  const [alertDirection, setAlertDirection] = useState<'bullish'|'bearish'|'any'>('any');
  const { modal, open, close } = useModal();

  const load = useCallback(async (force = false) => {
    try {
      const result = await api.get<Overview>(`/gold/overview?timeframe=${timeframe}${force ? '&refresh=true' : ''}`);
      setOverview(result); setError('');
      setActiveInstrument((current) => {
        if (result.instruments?.[current]?.candles?.length) return current;
        const firstAvailable = (['XAUUSD', 'MCX_GOLD', 'MCX_GOLD_MINI', 'USDINR', 'XAGUSD'] as const).find(
          (k) => (result.instruments?.[k]?.candles?.length ?? 0) > 0,
        );
        return firstAvailable ?? current;
      });
      const alertData = await api.get<{ rules: AlertRule[]; events: AlertEvent[] }>('/gold/alerts');
      setRules(alertData.rules); setEvents(alertData.events);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gold market intelligence is unavailable');
    } finally { setLoading(false); setRefreshing(false); }
  }, [timeframe]);

  useEffect(() => { void load(false); const timer = window.setInterval(() => { if (!document.hidden) void load(false); }, 60_000); return () => window.clearInterval(timer); }, [load]);

  const selected = overview?.instruments[activeInstrument];
  const score = overview?.intelligenceScore;
  const scoreLabel = score?.score == null ? 'Unavailable' : score.label;
  const showScore = score?.score != null;
  const scoreTone = useMemo(() => score?.score == null ? 'neutral' : score.score >= 60 ? 'positive' : score.score <= 40 ? 'negative' : 'neutral', [score?.score]);
  const referencePrice = overview?.indiaMarket?.impliedSpotEquivalentInrPer10g;
  const indiaReferenceAsOf = overview?.indiaMarket?.asOf;

  const renderInstrumentCard = (key: GoldInstrumentKey, title: string) => {
    const item = overview?.instruments[key]; const quote = item?.quote;
    const providerStatus = item?.error?.toLowerCase().includes('permission denied')
      ? 'Provider entitlement required'
      : item?.provider ?? (quote ? 'API quote' : 'MCX feed unavailable in current session');
    if ((key === 'MCX_GOLD' || key === 'MCX_GOLD_MINI') && !quote) {
      return (
        <button type="button" key={key} className={`gold-price-card glass-panel${activeInstrument === key ? ' active' : ''}`} onClick={() => setActiveInstrument(key)}>
          <span className="gold-price-card-title">{title}</span>
          <strong className="gold-price-value">{referencePrice != null ? priceText(referencePrice, 'INR/10g', 'INR/10g') : '—'}</strong>
          <span className="muted small">{referencePrice != null ? 'Implied 10g spot reference' : 'Feed unavailable'}</span>
          <span className="gold-price-source">{providerStatus}</span>
          <span className="gold-price-source">Click to inspect series status</span>
        </button>
      );
    }
    return <button type="button" key={key} className={`gold-price-card glass-panel${activeInstrument === key ? ' active' : ''}`} onClick={() => setActiveInstrument(key)}>
      <span className="gold-price-card-title">{title}</span>
      <strong className="gold-price-value">{priceText(quote?.price,key,item?.currency)}</strong>
      <span className={changeClass(quote?.changePct)}>{quote?.changePct == null ? 'Change unavailable' : `${quote.changePct > 0 ? '+' : ''}${quote.changePct.toFixed(2)}%`}</span>
      <span className="gold-price-source">{providerStatus}</span>
      <span className="gold-price-source">{item?.stale && quote ? 'Last available quote · stale' : item?.delaySeconds == null ? 'Delay unknown' : item.delaySeconds === 0 ? 'Provider reports streaming' : `Delayed ~${Math.round(item.delaySeconds/60)} min`} · {item?.asOf ? formatDateTime(item.asOf) : 'No timestamp'}</span>
    </button>;
  };

  const renderRetailCard = (key: 'GOLD_24K_INR' | 'GOLD_22K_INR', title: string) => {
    const retailItem = overview?.retailGold?.[key];
    const rq = retailItem?.quote;
    return (
      <article className="gold-price-card glass-panel gold-retail-card" key={key}>
        <span className="gold-price-card-title">{title}</span>
        <strong className="gold-price-value">{rq?.price != null ? priceText(rq.price, 'INR/10g', 'INR/10g') : '—'}</strong>
        {rq?.changePct != null ? (
          <span className={changeClass(rq.changePct)}>
            {rq.changePct > 0 ? '+' : ''}
            {rq.changePct.toFixed(2)}%
          </span>
        ) : (
          <span className="gold-provider-needed">{retailItem?.provider ? 'Official benchmark' : 'Verified rate source needed'}</span>
        )}
        <span className="gold-price-source">{retailItem?.provider ?? 'Retail rate provider unavailable'}</span>
        <span className="gold-price-source">{retailItem?.status ?? 'Retail rate provider not configured'}</span>
      </article>
    );
  };

  async function createAlert(event: React.FormEvent) {
    event.preventDefault();
    try {
      const needsThreshold = ['price_above','price_below','change_pct_above','change_pct_below'].includes(alertType);
      await api.post('/gold/alerts', { instrument: alertInstrument, type: alertType, ...(needsThreshold ? { threshold: Number(threshold) } : {}), direction: alertDirection, cooldownMinutes: 60 });
      setThreshold(''); await load(false);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save gold alert'); }
  }

  async function deleteAlert(id: string) {
    try { await api.del(`/gold/alerts/${id}`); setRules((prev) => prev.filter((rule) => rule._id !== id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not remove gold alert'); }
  }

  async function markRead(id: string) {
    try { await api.post(`/gold/events/${id}/read`); setEvents((prev) => prev.map((item) => item._id === id ? { ...item, readAt: new Date().toISOString() } : item)); }
    catch { /* Keep the event visible if marking it read fails. */ }
  }

  return (
    <main className="page-shell gold-terminal">
      <section className="gold-hero glass-panel">
        <div>
          <p className="eyebrow">India commodity intelligence · sourced market data</p>
          <h1>India Gold Market Intelligence</h1>
          <p className="muted">MCX and Indian gold context first, with international spot, USD/INR, silver and global catalysts as supporting market drivers. Each instrument remains a separate price series.</p>
          <div className="gold-hero-meta">
            <span className="gold-live-indicator"><i /> Provider feed</span>
            <span>Updated {overview?.asOf ? relativeTime(overview.asOf) : '—'}</span>
            <span>Auto-refresh 60s</span>
          </div>
        </div>
        <div className="gold-hero-actions">
          <span className={`gold-score-label ${scoreTone}`}>{scoreLabel}{showScore ? ` · ${score?.score}/100` : ''}</span>
          <button type="button" className="secondary" disabled={refreshing} onClick={() => { setRefreshing(true); void load(true); }}>{refreshing ? 'Refreshing…' : 'Refresh data'}</button>
        </div>
      </section>

      {error && <div className="error gold-error">{error}<button type="button" className="secondary small" onClick={() => void load(true)}>Retry</button></div>}
      {loading && !overview && <section className="card"><div className="skeleton" /><p className="muted">Loading provider sourced gold data…</p></section>}

      <section className="gold-india-board card" aria-label="Indian gold market board">
        <div className="section-head"><div><p className="eyebrow">Primary market · India</p><h2>Indian Gold Market Board</h2></div><span className="algo-status-pill">MCX · INR / 10g</span></div>
        <div className="gold-price-grid">{INSTRUMENTS.filter(({key}) => key === 'MCX_GOLD' || key === 'MCX_GOLD_MINI').map(({key,title}) => renderInstrumentCard(key,title))}
          <article className="gold-price-card glass-panel gold-reference-card"><span className="gold-price-card-title">Spot implied equivalent · 10g</span><strong className="gold-price-value">{priceText(referencePrice,'INR/10g','INR/10g')}</strong><span className="gold-price-source">{overview?.indiaMarket?.stale ? 'Derived inputs are stale' : 'Derived from global spot × USD/INR'}</span><span className="gold-price-source">{overview?.indiaMarket?.asOf ? formatDateTime(indiaReferenceAsOf) : 'Waiting for sourced inputs'}</span><small>{overview?.indiaMarket?.disclaimer}</small></article>
          {renderRetailCard('GOLD_24K_INR','India retail gold · 24K')}{renderRetailCard('GOLD_22K_INR','India retail gold · 22K')}
        </div>
        {overview?.dataCoverageIssues?.length ? <p className="gold-missing-data"><strong>India data coverage:</strong> {overview.dataCoverageIssues.join(' · ')}</p> : null}
      </section>

      <section className="gold-global-context card" aria-label="Global gold market context">
        <div className="section-head"><div><p className="eyebrow">Supporting drivers · international markets</p><h2>Global Market Context</h2></div><span className="muted small">Context for Indian gold · not MCX prices</span></div>
        <div className="gold-price-grid">{GLOBAL_INSTRUMENTS.map(({key,title}) => renderInstrumentCard(key,title))}</div>
      </section>

      <section className="gold-main-grid">
        <div className="card gold-chart-card">
          <div className="section-head gold-section-head">
            <div><p className="eyebrow">{selected?.marketType ?? 'Market series'} · {selected?.provider ?? 'Provider unavailable'}</p><h2>{selected?.label ?? 'Gold price chart'}</h2></div>
            <div className="segmented gold-timeframes">{TIMEFRAMES.map((frame) => <button key={frame} type="button" className={timeframe === frame ? 'active' : ''} onClick={() => setTimeframe(frame)}>{frame.toUpperCase()}</button>)}</div>
          </div>
          <div className="gold-chart-detail">
            <strong className="gold-chart-current">{priceText(selected?.quote?.price,activeInstrument,selected?.currency)}</strong>
            <span className={changeClass(selected?.quote?.change)}>{selected?.quote?.change == null ? '—' : `${selected.quote.change > 0 ? '+' : ''}${priceText(Math.abs(selected.quote.change),activeInstrument,selected?.currency)}`}</span>
            <span className="muted small">{selected?.marketStatus ?? 'Provider status unavailable'}</span>
          </div>
          <GoldPriceChart candles={selected?.candles ?? []} symbol={activeInstrument} support={selected?.technical?.support} resistance={selected?.technical?.resistance} />
          <div className="gold-quote-grid">
            <LabelValue label="Open" value={priceText(selected?.quote?.open,activeInstrument,selected?.currency)} />
            <LabelValue label="Previous close" value={priceText(selected?.quote?.previousClose,activeInstrument,selected?.currency)} />
            <LabelValue label="Intraday high" value={priceText(selected?.quote?.high,activeInstrument,selected?.currency)} />
            <LabelValue label="Intraday low" value={priceText(selected?.quote?.low,activeInstrument,selected?.currency)} />
          </div>
        </div>

        <div className="stack gold-side-stack">
          <section className="card gold-score-card">
            <div className="section-head"><div><p className="eyebrow">Explainable weighted model</p><h2>India Gold Context</h2></div><span className={`gold-score-ring ${scoreTone}`}>{showScore ? score?.score : '—'}</span></div>
            <p className="muted small">{score?.explanation ?? 'No score calculated.'} This is a market-context index, not a probability of trade success.</p>
            <div className="gold-score-components">
              {Object.entries(score?.weights ?? {technical:35,news:30,usdInrDollar:15,economicEvents:10,volatilityMomentum:10}).map(([key,weight]) => {
                const val=score?.components?.[key] ?? null; return <div className="gold-score-row" key={key}><span>{key.replace(/([A-Z])/g,' $1')} <small>{weight}%</small></span><strong>{val == null ? 'Missing' : `${val}/100`}</strong></div>;
              })}
            </div>
            {score?.missingData?.length ? <p className="gold-missing-data"><strong>Missing inputs:</strong> {score.missingData.join(' · ')}</p> : null}
            <span className="muted small">Calculated {score?.asOf ? formatDateTime(score.asOf) : '—'}</span>
          </section>
          <section className="card">
            <div className="section-head"><div><p className="eyebrow">Global catalysts for Indian gold</p><h2>Global Economic Events</h2></div><span className={`algo-status-pill ${overview?.economicEvents?.status === 'available' ? 'positive' : ''}`}>{overview?.economicEvents?.status ?? 'Unavailable'}</span></div>
            {overview?.economicEvents?.events?.length ? <div className="gold-event-list">{overview.economicEvents.events.slice(0,10).map((event,index) => (
              <article className="gold-event-item" key={String(event.providerEventId ?? index)}>
                <span className={`gold-event-impact ${event.importance === 'high' ? 'negative' : 'warning'}`}>{String(event.importance ?? 'medium')}</span>
                <div>
                  <strong>{String(event.title ?? 'Economic event')}</strong>
                  <small>{formatDateTime(event.scheduledAt)} · {String(event.country ?? '')} · {String(event.source ?? 'Source unavailable')}</small>
                  {event.timeNote ? <small className="muted">{String(event.timeNote)}</small> : null}
                </div>
                <button
                  type="button"
                  className="secondary small"
                  aria-label="Inspect economic event details"
                  onClick={() =>
                    open(
                      String(event.title ?? 'Economic event'),
                      [
                        `Source: ${String(event.source ?? 'Official calendar')}`,
                        event.actual != null ? `Actual: ${String(event.actual)}` : null,
                        event.forecast != null ? `Forecast: ${String(event.forecast)}` : null,
                        event.previous != null ? `Previous: ${String(event.previous)}` : null,
                        event.timeNote ? `Note: ${String(event.timeNote)}` : null,
                      ]
                        .filter(Boolean)
                        .join('\n'),
                      `${String(event.country ?? 'Global')} · ${String(event.importance ?? 'medium').toUpperCase()} · ${formatDateTime(event.scheduledAt)}`,
                    )
                  }
                >
                  Info
                </button>
              </article>
            ))}</div> : <p className="muted">{overview?.economicEvents?.missing ?? 'Official global calendar data unavailable.'}</p>}
            <p className="muted small">Calendar events show scheduled releases only; actual, forecast and previous values are omitted when the source does not provide them.</p>
          </section>
        </div>
      </section>

      <section className="gold-technical-grid">
        {(['MCX_GOLD','MCX_GOLD_MINI','XAUUSD'] as const).map((key) => {
          const t=overview?.instruments[key]?.technical; return <article className="card gold-technical-card" key={key}>
            <div className="section-head"><div><p className="eyebrow">Trend · {key}</p><h3>{t?.trend ?? 'Unavailable'}</h3></div><span className={`algo-status-pill ${String(t?.trend ?? '').toLowerCase()}`}>{t?.status === 'available' ? t.trend : 'No data'}</span></div>
            <div className="gold-quote-grid"><LabelValue label="RSI · 14" value={t?.rsi14 == null ? '—' : t.rsi14.toFixed(1)} /><LabelValue label="EMA · 20 / 50" value={`${priceText(t?.ema20,key)} / ${priceText(t?.ema50,key)}`} /><LabelValue label="EMA · 200" value={priceText(t?.ema200,key)} /><LabelValue label="MACD / signal" value={`${t?.macd?.toFixed?.(3) ?? '—'} / ${t?.macdSignal?.toFixed?.(3) ?? '—'}`} /><LabelValue label="Support" value={priceText(t?.support,key)} /><LabelValue label="Resistance" value={priceText(t?.resistance,key)} /><LabelValue label="Bollinger upper/lower" value={`${priceText(t?.bollingerUpper,key)} / ${priceText(t?.bollingerLower,key)}`} /><LabelValue label="ATR · 14" value={priceText(t?.atr14,key)} /><LabelValue label="Volume / SMA · 20" value={t?.volume == null ? 'Unavailable' : `${Number(t.volume).toLocaleString()} / ${Number(t.volumeSma20 ?? 0).toLocaleString()} (${t.volumeRatio ?? '—'}×)`} /></div>
          </article>;
        })}
      </section>

      <section className="gold-news-alert-grid">
        <section className="card gold-news-card">
          <div className="section-head"><div><p className="eyebrow">India and global sources · AI interpretation is labeled</p><h2>Gold News for India</h2></div><span className="algo-status-pill">{overview?.news?.ai?.provider === 'none' ? 'AI unavailable' : `AI · ${overview?.news?.ai?.provider ?? '—'}`}</span></div>
          {overview?.news?.ai?.error && <p className="gold-missing-data">AI news interpretation temporarily unavailable (quota/auth limit); showing sourced headlines.</p>}
          {!overview?.news?.articles?.length && <p className="muted">No current articles returned by the source. News is not fabricated.</p>}
          <div className="gold-news-list">{overview?.news?.articles?.map((article,index) => {
            const analysis = article.analysis;
            const sentimentText = typeof analysis?.sentiment === 'string' ? analysis.sentiment : '';
            const tone = sentimentText.includes('bullish') ? 'positive' : sentimentText.includes('bearish') ? 'negative' : 'neutral';
            const evidenceList = normalizeList(analysis?.evidence);
            return <article className="gold-news-item" key={article.url || index}>
              <div className="gold-news-meta"><span>{article.publisher}</span><span>{article.publishedAt ? relativeTime(article.publishedAt) : 'Time unavailable'}</span></div>
              <button
                type="button"
                className="gold-news-headline"
                style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer' }}
                onClick={() =>
                  open(
                    article.headline,
                    [
                      analysis?.summary ?? analysis?.why_it_matters ?? 'Full headline attributed from News API feed.',
                      analysis?.interpretation ? `\nInterpretation: ${analysis.interpretation}` : null,
                      sentimentText ? `Sentiment: ${sentimentText.replace(/_/g, ' ')}` : null,
                      evidenceList.length ? `Evidence: ${evidenceList.join(' | ')}` : null,
                    ]
                      .filter(Boolean)
                      .join('\n'),
                    `${article.publisher} · ${article.publishedAt ? formatDateTime(article.publishedAt) : 'Time unavailable'} · ${article.source}`,
                  )
                }
              >
                {article.headline}
              </button>
              {analysis ? <><div className="gold-news-tags"><span className={`sentiment-mini ${tone}`}>{sentimentText ? sentimentText.replace(/_/g,' ') : 'neutral'}</span><span className="badge-soft">{analysis.category ?? 'Gold'}</span><span className="badge-soft">{analysis.impact_horizon ?? 'Horizon unavailable'}</span><span className="muted small">AI confidence: {analysis.confidence ?? 'low'} · not win probability</span></div><p>{analysis.summary ?? analysis.why_it_matters ?? 'No summary returned.'}</p><p className="muted small"><strong>Interpretation:</strong> {analysis.interpretation ?? analysis.impact ?? 'Not available'} {analysis.expected_volatility ? `· Volatility ${analysis.expected_volatility}` : ''}</p>{evidenceList.length ? <small className="muted">Evidence: {evidenceList.join(' · ')}</small> : null}</> : <p className="muted small">AI analysis unavailable; only the attributed headline is shown.</p>}
            </article>;
          })}</div>
        </section>

        <div className="stack">
          <section className="card gold-alert-card">
            <div className="section-head"><div><p className="eyebrow">User-scoped · cooldown dedupe</p><h2>Gold Alert Configuration</h2></div></div>
            <form className="gold-alert-form" onSubmit={(e) => void createAlert(e)}>
              <label>Instrument<GlassSelect value={alertInstrument} onChange={(e) => setAlertInstrument(e.target.value as GoldInstrumentKey)}>{INSTRUMENTS.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}</GlassSelect></label>
              <label>Condition<GlassSelect value={alertType} onChange={(e) => setAlertType(e.target.value)}>{ALERT_TYPES.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</GlassSelect></label>
              {['price_above','price_below','change_pct_above','change_pct_below','high_volatility'].includes(alertType) && <label>Threshold<input type="number" min="0.01" step="any" value={threshold} onChange={(e) => setThreshold(e.target.value)} required /></label>}
              {(alertType === 'technical_breakout' || alertType === 'news_sentiment' || alertType === 'sentiment_disagreement') && <label>Direction<GlassSelect value={alertDirection} onChange={(e) => setAlertDirection(e.target.value as typeof alertDirection)}><option value="any">Either</option><option value="bullish">Bullish</option><option value="bearish">Bearish</option></GlassSelect></label>}
              <button type="submit">Save alert</button>
            </form>
            <h3 className="gold-subhead">Active rules</h3>
            {!rules.length && <p className="muted small">No gold alerts configured.</p>}
            <div className="gold-alert-rules">{rules.map((rule) => <div className="gold-alert-rule" key={rule._id}><span><strong>{rule.instrument}</strong><small>{ALERT_TYPES.find(([type]) => type===rule.type)?.[1]} {rule.threshold ?? ''} · {rule.cooldownMinutes}m cooldown</small></span><button type="button" className="secondary small" onClick={() => void deleteAlert(rule._id)}>Remove</button></div>)}</div>
          </section>
          <section className="card">
            <div className="section-head"><div><p className="eyebrow">Local notifications</p><h2>Recent gold alerts</h2></div></div>
            {!events.length && <p className="muted small">Alert rules are evaluated when gold market data refreshes.</p>}
            <div className="gold-alert-events">{events.slice(0,12).map((event) => <button type="button" className={`gold-alert-event ${event.readAt ? '' : 'unread'}`} key={event._id} onClick={() => !event.readAt && void markRead(event._id)}><strong>{event.title}</strong><span>{event.message}</span><small>{relativeTime(event.createdAt)}</small></button>)}</div>
          </section>
        </div>
      </section>

      <section className="gold-signals card">
        <div className="section-head"><div><p className="eyebrow">Technical context only</p><h2>Potential setups</h2></div><span className="algo-status-pill">No automatic orders</span></div>
        <p className="muted small">Signals are descriptive research context combining current technical indicators; they are not personalized trade advice or execution instructions.</p>
        {!overview?.signals?.length && <p className="muted">No signals: required provider data or indicators are unavailable.</p>}
        <div className="gold-signal-grid">{overview?.signals?.map((signal,index) => <article className="gold-signal-item" key={`${signal.instrument}-${index}`}><span className={`algo-status-pill ${signal.direction}`}>{signal.direction}</span><strong>{signal.instrument} · {signal.setup}</strong><small>{signal.evidence.join(' · ')}</small></article>)}</div>
      </section>

      <Modal data={modal} onClose={close} />
    </main>
  );
}
