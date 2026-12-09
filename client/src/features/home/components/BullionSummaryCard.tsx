import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api';
import { changeClass, money, number, relativeTime, signedPercent } from '../../../lib/format';

interface BullionInstrument {
  instrument: string;
  label: string;
  currency: string;
  quote: { price: number; change?: number | null; changePct?: number | null } | null;
  trend?: string | null;
  provider?: string | null;
}

interface RetailGoldItem {
  label: string;
  quote: { price: number; change?: number | null; changePct?: number | null; unit?: string } | null;
  provider?: string | null;
}

interface BullionSummaryPayload {
  instruments: Record<string, BullionInstrument>;
  retailGold: Record<string, RetailGoldItem>;
  headlines?: Array<{ headline: string; publisher?: string; publishedAt?: string; url?: string }>;
  asOf?: string;
}

function formatBullionPrice(price: number | null | undefined, key: string): string {
  if (price == null || !Number.isFinite(Number(price))) return '—';
  const n = Number(price);
  if (key === 'XAUUSD' || key === 'XAGUSD') {
    return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return money(n);
}

export default function BullionSummaryCard() {
  const [data, setData] = useState<BullionSummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    try {
      const payload = await api.get<BullionSummaryPayload>(`/gold/summary${refresh ? '?refresh=true' : ''}`);
      setData(payload);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bullion feed unavailable');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const cards = [
    {
      key: 'MCX_GOLD',
      title: 'MCX Gold · 10g',
      badge: 'MCX',
      price: data?.instruments?.MCX_GOLD?.quote?.price,
      chgPct: data?.instruments?.MCX_GOLD?.quote?.changePct,
      sub: data?.instruments?.MCX_GOLD?.trend ? `Trend: ${data.instruments.MCX_GOLD.trend}` : 'Futures · INR/10g',
    },
    {
      key: 'MCX_GOLD_MINI',
      title: 'MCX Gold Mini',
      badge: 'MCX',
      price: data?.instruments?.MCX_GOLD_MINI?.quote?.price,
      chgPct: data?.instruments?.MCX_GOLD_MINI?.quote?.changePct,
      sub: data?.instruments?.MCX_GOLD_MINI?.trend ? `Trend: ${data.instruments.MCX_GOLD_MINI.trend}` : 'Mini · INR/10g',
    },
    {
      key: 'GOLD_24K_INR',
      title: 'India 24K Gold',
      badge: 'IBJA',
      price: data?.retailGold?.GOLD_24K_INR?.quote?.price,
      chgPct: data?.retailGold?.GOLD_24K_INR?.quote?.changePct,
      sub: data?.retailGold?.GOLD_22K_INR?.quote?.price != null
        ? `22K: ${money(data.retailGold.GOLD_22K_INR.quote.price)}`
        : 'IBJA Retail · 10g',
    },
    {
      key: 'XAUUSD',
      title: 'Spot Gold · XAU/USD',
      badge: 'SPOT',
      price: data?.instruments?.XAUUSD?.quote?.price,
      chgPct: data?.instruments?.XAUUSD?.quote?.changePct,
      sub: data?.instruments?.XAUUSD?.trend ? `Trend: ${data.instruments.XAUUSD.trend}` : 'USD / troy oz',
    },
    {
      key: 'XAGUSD',
      title: 'Spot Silver · XAG/USD',
      badge: 'SILVER',
      price: data?.instruments?.XAGUSD?.quote?.price,
      chgPct: data?.instruments?.XAGUSD?.quote?.changePct,
      sub: data?.instruments?.XAGUSD?.quote?.change != null
        ? `${data.instruments.XAGUSD.quote.change > 0 ? '+' : ''}${number(data.instruments.XAGUSD.quote.change, 2)} USD/oz`
        : 'USD / troy oz',
    },
  ];

  const topHeadlines = (data?.headlines ?? []).slice(0, 2);

  return (
    <section className="home-panel home-bullion-section" aria-labelledby="home-bullion-title">
      <div className="home-panel-head">
        <div className="home-panel-title-row">
          <span className="home-panel-mark" aria-hidden />
          <h2 id="home-bullion-title" className="home-panel-title">
            Gold &amp; Silver Today
          </h2>
          <span className="home-mini-badge paper">Bullion</span>
        </div>
        <div className="home-panel-actions">
          {data?.asOf && <span className="home-sync-note">{relativeTime(data.asOf)}</span>}
          <Link to="/gold" className="home-panel-link">
            Gold desk →
          </Link>
          <button
            type="button"
            className="home-icon-button"
            onClick={() => void load(true)}
            disabled={refreshing}
            title="Refresh gold & silver prices"
            aria-label="Refresh gold & silver prices"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 11a8 8 0 0 0-14.9-4M4 5v4h4M4 13a8 8 0 0 0 14.9 4M20 19v-4h-4" />
            </svg>
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="home-indices-grid">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div className="home-index-card" key={idx}>
              <span className="skeleton home-skeleton-line w-55" />
              <span className="skeleton home-skeleton-line w-70 tall" />
              <span className="skeleton home-skeleton-line w-90" />
            </div>
          ))}
        </div>
      ) : error && !data ? (
        <div className="home-empty compact">
          <strong>Bullion prices unavailable</strong>
          <p>{error}</p>
          <button type="button" className="secondary small" onClick={() => void load(true)}>
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className="home-indices-grid">
            {cards.map((card) => (
              <Link key={card.key} to="/gold" className="home-index-card" title="Open Gold & Silver Intelligence">
                <div className="home-index-top">
                  <strong className="home-index-name">{card.title}</strong>
                  <span className="home-index-ex">{card.badge}</span>
                </div>
                <div className="home-index-mid">
                  <strong className="home-index-price mono">{formatBullionPrice(card.price, card.key)}</strong>
                  <span className={`home-index-change mono ${changeClass(card.chgPct)}`}>
                    {card.chgPct != null ? signedPercent(card.chgPct, 2) : 'Daily change pending'}
                  </span>
                </div>
                <div className="home-index-range mono">{card.sub}</div>
              </Link>
            ))}
          </div>
          {topHeadlines.length > 0 && (
            <div className="home-bullion-news-strip">
              {topHeadlines.map((item, idx) => (
                <Link key={item.url || idx} to="/gold" className="home-bullion-news-item">
                  <span className="home-news-category commodities">Gold News</span>
                  <span className="home-bullion-news-title">{item.headline}</span>
                  <small className="muted">{item.publisher ?? 'RSS'}</small>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
