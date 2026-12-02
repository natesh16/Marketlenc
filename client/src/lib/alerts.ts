import { formatDateTime, money, safeUrl, signedPercent } from './format';
import { analyzeHeadlineSentiment } from './newsSentiment';
import type { AlertEvent, NewsSentiment } from './types';

export interface AlertDetailItem {
  label: string;
  value: string;
  tone?: 'positive' | 'negative' | 'neutral';
}

export interface FormattedAlertNotification {
  badge: string;
  title: string;
  message: string;
  url: string | null;
  details: AlertDetailItem[];
  tone: 'info' | 'warning' | 'error';
  sentiment?: NewsSentiment;
}

const TYPE_LABELS: Record<string, string> = {
  price_above: 'Price Target',
  price_below: 'Price Target',
  change_pct_above: 'Intraday Surge',
  change_pct_below: 'Intraday Drop',
  year_high_break: '52W High',
  year_low_break: '52W Low',
  rsi_above: 'RSI Overbought',
  rsi_below: 'RSI Oversold',
  news_mention: 'Market News',
};

const INLINE_URL_PATTERN = /\s*(?:—|-)?\s*https?:\/\/\S+/gi;

export function stripRawUrls(input: string): string {
  return input
    .replace(INLINE_URL_PATTERN, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[—-]\s*$/, '')
    .trim();
}

export function formatAlertEvent(event: AlertEvent): FormattedAlertNotification {
  const payload = (event.value ?? {}) as Record<string, unknown>;
  const directUrl = safeUrl(typeof payload.url === 'string' ? payload.url : '');
  const embeddedMatch = event.message.match(/https?:\/\/\S+/i);
  const embeddedUrl = embeddedMatch ? safeUrl(embeddedMatch[0]) : null;
  const url = directUrl ?? embeddedUrl;

  const cleanMessage = stripRawUrls(event.message);
  const typeLabel = TYPE_LABELS[event.type] ?? event.type.replace(/_/g, ' ');
  const badge = `${event.symbol} · ${typeLabel}`;
  const symbolPrefix = new RegExp(`^${event.symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+(?:news|alert))?\\s*·\\s*`, 'i');
  const title = event.title.replace(symbolPrefix, '').trim() || event.title;

  const details: AlertDetailItem[] = [];
  let sentiment: NewsSentiment | undefined;
  if (event.type === 'news_mention') {
    const rawSentiment = payload.sentiment as Partial<NewsSentiment> | undefined;
    if (
      rawSentiment &&
      (rawSentiment.label === 'positive' || rawSentiment.label === 'negative' || rawSentiment.label === 'neutral') &&
      typeof rawSentiment.tag === 'string'
    ) {
      sentiment = {
        label: rawSentiment.label,
        tag: rawSentiment.tag,
        score: Number(rawSentiment.score ?? 0),
        confidence: rawSentiment.confidence ?? 'low',
        reason: typeof rawSentiment.reason === 'string' ? rawSentiment.reason : '',
      };
    } else {
      const headline = typeof payload.title === 'string' && payload.title.trim() ? payload.title : title;
      sentiment = analyzeHeadlineSentiment(headline);
    }
    const publisher = typeof payload.publisher === 'string' && payload.publisher.trim() ? payload.publisher.trim() : null;
    if (publisher) {
      details.push({ label: 'Source', value: publisher });
    }
    const publishedAt = typeof payload.published_at === 'string' && payload.published_at.trim() ? payload.published_at : null;
    if (publishedAt) {
      details.push({ label: 'Published', value: formatDateTime(publishedAt) });
    }
  } else {
    if (payload.price != null && Number.isFinite(Number(payload.price))) {
      details.push({ label: 'Price', value: money(payload.price) });
    }
    if (payload.changePct != null && Number.isFinite(Number(payload.changePct))) {
      const pct = Number(payload.changePct);
      details.push({
        label: 'Day',
        value: signedPercent(pct),
        tone: pct > 0 ? 'positive' : pct < 0 ? 'negative' : 'neutral',
      });
    }
    if (payload.target != null && Number.isFinite(Number(payload.target))) {
      const targetNum = Number(payload.target);
      const formattedTarget = event.type.startsWith('change_pct')
        ? `${event.type === 'change_pct_below' ? '-' : '+'}${Math.abs(targetNum).toFixed(2)}%`
        : event.type.startsWith('rsi')
          ? targetNum.toFixed(1)
          : money(targetNum);
      details.push({ label: 'Target', value: formattedTarget });
    }
    if ((event.type === 'rsi_above' || event.type === 'rsi_below') && payload.rsi14 != null && Number.isFinite(Number(payload.rsi14))) {
      details.push({ label: 'RSI-14', value: Number(payload.rsi14).toFixed(1) });
    }
  }

  const tone: FormattedAlertNotification['tone'] =
    event.severity === 'critical' ? 'error' : event.severity === 'warning' ? 'warning' : 'info';

  const displayMessage =
    event.type === 'news_mention' && details.length > 0
      ? `Market news update for ${event.symbol}.`
      : cleanMessage || event.message;

  return {
    badge,
    title,
    message: displayMessage,
    url,
    details,
    tone,
    sentiment,
  };
}
