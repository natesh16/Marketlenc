import GlassSelect from '../../components/GlassSelect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import StockSearchInput from '../../components/StockSearchInput';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useLiveQuotes } from '../../hooks/useLiveQuotes';
import { useAlertMonitor, useAlertsLive } from '../../hooks/useMarket';
import { formatAlertEvent } from '../../lib/alerts';
import { api } from '../../lib/api';
import { changeClass, formatDateTime, formatTime, money, relativeTime, signedPercent } from '../../lib/format';
import { sentimentGlyph } from '../../lib/newsSentiment';
import type { AlertEvent, AlertRule, NewsSentimentLabel, Quote, StockSearchResult, WatchlistItem } from '../../lib/types';

const RULE_TYPES: Array<{ value: string; label: string; param: string; placeholder: string; hint: string; inputType?: 'number' | 'text'; optional?: boolean }> = [
  { value: 'price_above', label: 'Price at or above', param: 'level', placeholder: 'e.g. 450', hint: 'Absolute price level in INR' },
  { value: 'price_below', label: 'Price at or below', param: 'level', placeholder: 'e.g. 380', hint: 'Absolute price level in INR' },
  { value: 'change_pct_above', label: 'Day change above %', param: 'thresholdPct', placeholder: 'e.g. 3', hint: 'Positive intraday percentage move' },
  { value: 'change_pct_below', label: 'Day change below %', param: 'thresholdPct', placeholder: 'e.g. 3', hint: 'Negative move; enter a positive number' },
  { value: 'rsi_above', label: 'RSI-14 at or above', param: 'threshold', placeholder: 'e.g. 70', hint: 'Conventional overbought zone' },
  { value: 'rsi_below', label: 'RSI-14 at or below', param: 'threshold', placeholder: 'e.g. 30', hint: 'Conventional oversold zone' },
  { value: 'year_high_break', label: 'Testing 52-week high', param: '', placeholder: '', hint: 'Price within 0.1% of the 52-week high' },
  { value: 'year_low_break', label: 'Testing 52-week low', param: '', placeholder: '', hint: 'Price within 0.1% of the 52-week low' },
  { value: 'news_mention', label: 'Market news mention', param: 'keywords', placeholder: 'Optional: e.g. earnings, dividend', hint: 'Leave blank for any news, or enter comma-separated keywords', inputType: 'text', optional: true },
];

const severityLabel: Record<string, string> = { info: 'Info', warning: 'Warning', critical: 'Critical' };

export default function AlertsPage() {
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [unread, setUnread] = useState(0);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [symbol, setSymbol] = useState('');
  const [selectedStock, setSelectedStock] = useState<StockSearchResult | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const pickedSymbolRef = useRef<string | null>(null);

  const [type, setType] = useState('price_above');
  const [value, setValue] = useState('');
  const [cooldown, setCooldown] = useState(60);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [impactFilter, setImpactFilter] = useState<'all' | NewsSentimentLabel>('all');

  const selectedType = useMemo(() => RULE_TYPES.find((item) => item.value === type) ?? RULE_TYPES[0], [type]);
  const cleanSymbol = useMemo(() => symbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, ''), [symbol]);
  const liveFormSymbols = useMemo(
    () => (quote && quote.symbol === cleanSymbol ? [cleanSymbol] : []),
    [quote, cleanSymbol],
  );
  const { quotes: liveFormQuotes, connected: formStreamConnected } = useLiveQuotes(
    liveFormSymbols,
    liveFormSymbols.length > 0,
    1000,
  );
  const {
    quotes: monitorQuotes,
    activeSymbols: monitoredSymbols,
    lastCheckedAt: monitorLastCheckedAt,
    connected: monitorConnected,
    refresh: refreshMonitor,
  } = useAlertMonitor();
  const activePriceSymbols = useMemo(
    () =>
      Array.from(
        new Set(
          rules
            .filter((rule) => rule.enabled && rule.type !== 'news_mention')
            .map((rule) => rule.symbol),
        ),
      ),
    [rules],
  );
  const monitoredCount = loading ? monitoredSymbols.length : activePriceSymbols.length;
  const displayQuote = (cleanSymbol ? liveFormQuotes[cleanSymbol] ?? monitorQuotes[cleanSymbol] : undefined) ?? quote;

  useEffect(() => {
    const clean = symbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
    const isPicked = pickedSymbolRef.current === clean;
    if (!clean || (!isPicked && clean.length < 2) || !/^[A-Z0-9&._-]{1,24}$/.test(clean)) {
      setQuote(null);
      setQuoteError('');
      setQuoteLoading(false);
      return;
    }

    let cancelled = false;
    const delayMs = isPicked ? 0 : 350;
    const timer = window.setTimeout(async () => {
      setQuoteLoading(true);
      setQuoteError('');
      try {
        const payload = await api.get<{ quote: Quote }>(`/market/quotes/${encodeURIComponent(clean)}`);
        if (cancelled) return;
        const fetched = payload.quote;
        if (!fetched || fetched.error || fetched.price == null) {
          setQuote(null);
          setQuoteError(`Current price unavailable for ${clean}`);
        } else {
          setQuote(fetched);
          setQuoteError('');
        }
      } catch {
        if (!cancelled) {
          setQuote(null);
          setQuoteError(`Could not fetch current price for ${clean}`);
        }
      } finally {
        if (!cancelled) {
          setQuoteLoading(false);
          if (isPicked) pickedSymbolRef.current = null;
        }
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [symbol]);

  const load = useCallback(async () => {
    try {
      const [rulePayload, eventPayload, watchPayload] = await Promise.all([
        api.get<{ rules: AlertRule[] }>('/alerts/rules'),
        api.get<{ events: AlertEvent[]; unread: number }>('/alerts/events?limit=100'),
        api.get<{ items: WatchlistItem[] }>('/watchlist'),
      ]);
      setRules(rulePayload.rules ?? []);
      setEvents(eventPayload.events ?? []);
      setUnread(eventPayload.unread ?? 0);
      setWatchlist(watchPayload.items ?? []);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load alerts');
    } finally {
      setLoading(false);
    }
  }, []);

  const { refresh, refreshing, lastUpdatedAt, rateLimitedUntil } = useAutoRefresh(load, {
    intervalMs: 45_000,
    staleAfterMs: 15_000,
  });

  useAlertsLive((newEvent) => {
    const eventId = newEvent._id ?? (newEvent as { id?: string }).id;
    const normalized = eventId && !newEvent._id ? { ...newEvent, _id: eventId } : newEvent;
    setEvents((prev) => [normalized, ...prev.filter((row) => row._id !== normalized._id)].slice(0, 100));
    setUnread((count) => count + 1);
  });

  async function createRule(event: React.FormEvent) {
    event.preventDefault();
    const target = symbol.trim().toUpperCase();
    if (!target) {
      setError('Choose or type a symbol first.');
      return;
    }
    const params: Record<string, unknown> = {};
    if (selectedType.param) {
      if (selectedType.inputType === 'text') {
        if (value.trim()) params[selectedType.param] = value.trim();
      } else {
        const numeric = Number(value);
        if (!Number.isFinite(numeric) || numeric <= 0) {
          setError(`Enter a positive number for ${selectedType.param}.`);
          return;
        }
        params[selectedType.param] = numeric;
      }
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.post('/alerts/rules', {
        symbol: target,
        type,
        params,
        cooldownMinutes: cooldown,
        notifyEmail,
        enabled: true,
      });
      setNotice(`Alert rule created for ${target}.`);
      setValue('');
      await Promise.all([load(), refreshMonitor()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the alert rule');
    } finally {
      setBusy(false);
    }
  }

  async function toggleRule(rule: AlertRule) {
    try {
      await api.patch(`/alerts/rules/${rule._id}`, { enabled: !rule.enabled });
      setRules((previous) => previous.map((row) => (row._id === rule._id ? { ...row, enabled: !row.enabled } : row)));
      void refreshMonitor();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the rule');
    }
  }

  async function deleteRule(rule: AlertRule) {
    if (!window.confirm(`Delete the ${rule.symbol} ${rule.type.replace(/_/g, ' ')} rule?`)) return;
    try {
      await api.del(`/alerts/rules/${rule._id}`);
      setRules((previous) => previous.filter((row) => row._id !== rule._id));
      void refreshMonitor();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the rule');
    }
  }

  async function markRead(event: AlertEvent) {
    if (event.readAt) return;
    try {
      await api.post(`/alerts/events/${event._id}/read`);
      setEvents((previous) => previous.map((row) => (row._id === event._id ? { ...row, readAt: new Date().toISOString() } : row)));
      setUnread((current) => Math.max(0, current - 1));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not mark the alert as read');
    }
  }

  async function markAllRead() {
    try {
      await api.post('/alerts/events/read-all');
      setEvents((previous) => previous.map((row) => ({ ...row, readAt: row.readAt ?? new Date().toISOString() })));
      setUnread(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not mark alerts as read');
    }
  }

  async function runSweep() {
    setBusy(true);
    setError('');
    try {
      const payload = await api.post<{ checked?: number; newsChecked?: number; triggered?: number; skipped?: boolean; reason?: string }>('/alerts/sweep');
      setNotice(
        payload.skipped
          ? `Sweep skipped: ${payload.reason ?? 'unavailable'}`
          : `Evaluated ${payload.checked ?? 0} rule(s) and ${payload.newsChecked ?? 0} watchlist news feed(s); ${payload.triggered ?? 0} new alert(s).`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not run an alert sweep');
    } finally {
      setBusy(false);
    }
  }

  async function runNewsSweep() {
    setBusy(true);
    setError('');
    try {
      const payload = await api.post<{ checked?: number; triggered?: number; skipped?: boolean; reason?: string }>('/alerts/news-sweep');
      setNotice(
        payload.skipped
          ? `News check skipped: ${payload.reason ?? 'unavailable'}`
          : `Checked market news for ${payload.checked ?? 0} watchlist stock(s); ${payload.triggered ?? 0} new news alert(s).`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check watchlist news');
    } finally {
      setBusy(false);
    }
  }

  async function toggleWatchlistNews(item: WatchlistItem) {
    const next = item.newsAlertsEnabled === false;
    try {
      await api.patch(`/watchlist/${item.symbol}`, { newsAlertsEnabled: next });
      setWatchlist((previous) =>
        previous.map((row) => (row.symbol === item.symbol ? { ...row, newsAlertsEnabled: next } : row)),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update watchlist news tracking');
    }
  }

  const formattedEvents = useMemo(
    () => events.map((event) => ({ event, formatted: formatAlertEvent(event) })),
    [events],
  );

  const visibleEvents = useMemo(
    () =>
      formattedEvents.filter(({ event, formatted }) => {
        if (showUnreadOnly && event.readAt) return false;
        if (impactFilter !== 'all' && formatted.sentiment?.label !== impactFilter) return false;
        return true;
      }),
    [formattedEvents, showUnreadOnly, impactFilter],
  );

  const newsImpactCounts = useMemo(() => {
    let positive = 0;
    let negative = 0;
    let neutral = 0;
    for (const { formatted } of formattedEvents) {
      if (!formatted.sentiment) continue;
      if (formatted.sentiment.label === 'positive') positive += 1;
      else if (formatted.sentiment.label === 'negative') negative += 1;
      else neutral += 1;
    }
    return { positive, negative, neutral, total: positive + negative + neutral };
  }, [formattedEvents]);

  return (
    <div className="stack">
      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Monitoring</p>
            <h1>Alerts</h1>
            <p className="muted">
              Active pricing rules are monitored every second and evaluated against the latest available quotes. Each
              trigger is stored once per cooldown window, so an alert represents a real state change rather than a
              repeating tick.
            </p>
          </div>
          <div className="result-actions">
            <span className={`badge-count static ${unread > 0 ? 'hot' : ''}`}>{unread} unread</span>
            {lastUpdatedAt && <small className="muted">Synced {relativeTime(lastUpdatedAt)}</small>}
            <button className="secondary" onClick={() => void refresh()} disabled={refreshing} type="button">
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
            <button className="secondary" onClick={() => void runSweep()} disabled={busy} type="button">
              {busy ? 'Evaluating…' : 'Evaluate now'}
            </button>
          </div>
        </div>
        {rateLimitedUntil && Date.now() < rateLimitedUntil && (
          <p className="warn-inline">Rate limit reached; auto-refresh will resume automatically.</p>
        )}

        <form className="form-grid" onSubmit={createRule}>
          <label>
            Symbol
            <StockSearchInput
              value={symbol}
              onChange={(next) => {
                setSymbol(next);
                if (selectedStock && selectedStock.symbol.toUpperCase() !== next.trim().toUpperCase()) {
                  setSelectedStock(null);
                }
              }}
              onSelect={(item) => {
                pickedSymbolRef.current = item.symbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
                setSelectedStock(item);
                setSymbol(item.symbol);
              }}
              placeholder="Search stock or company (e.g. ITC, TCS)"
              required
              watchlistSymbols={watchlist.map((item) => item.symbol)}
            />
            {(quoteLoading || displayQuote || quoteError) && (
              <div className="quote-inline" aria-live="polite">
                {quoteLoading && !displayQuote ? (
                  <span className="muted">Fetching current trading price…</span>
                ) : displayQuote && displayQuote.price != null ? (
                  <>
                    <div className="quote-inline-top">
                      <div>
                        <span className="quote-inline-label">
                          Current trading price
                          {formStreamConnected && <span className="live-inline-dot" title="Updating every 1 second"> · 1s</span>}
                        </span>
                        <strong className="quote-inline-price">{money(displayQuote.price, displayQuote.currency ?? 'INR')}</strong>
                        <span className={`quote-inline-change ${changeClass(displayQuote.change_pct)}`}>
                          {signedPercent(displayQuote.change_pct)}
                        </span>
                      </div>
                      {selectedStock?.name && <span className="quote-inline-name">{selectedStock.name}</span>}
                    </div>
                    <div className="quote-inline-meta">
                      {displayQuote.previous_close != null && <span>Prev close: {money(displayQuote.previous_close)}</span>}
                      {displayQuote.day_low != null && displayQuote.day_high != null && (
                        <span>Day: {money(displayQuote.day_low)} – {money(displayQuote.day_high)}</span>
                      )}
                      {displayQuote.rsi14 != null && <span>RSI-14: {Number(displayQuote.rsi14).toFixed(1)}</span>}
                      {displayQuote.year_low != null && displayQuote.year_high != null && (
                        <span>52W: {money(displayQuote.year_low)} – {money(displayQuote.year_high)}</span>
                      )}
                      {displayQuote.as_of && <span>Checked {formatTime(displayQuote.as_of)}</span>}
                      {displayQuote.is_stale && <span className="quote-inline-stale">Snapshot</span>}
                    </div>
                  </>
                ) : (
                  <span className="muted">{quoteError}</span>
                )}
              </div>
            )}
          </label>
          <label>
            Condition
            <GlassSelect value={type} onChange={(event) => setType(event.target.value)}>
              {RULE_TYPES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </GlassSelect>
          </label>
          {selectedType.param && (
            <label>
              {selectedType.inputType === 'text' ? 'Keywords' : `Threshold (${selectedType.param})`}
              <input
                type={selectedType.inputType ?? 'number'}
                step={selectedType.inputType === 'text' ? undefined : 'any'}
                min={selectedType.inputType === 'text' ? undefined : '0'}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder={selectedType.placeholder}
                required={!selectedType.optional}
              />
              <small className="muted">{selectedType.hint}</small>
            </label>
          )}
          <label>
            Cooldown (minutes)
            <input
              type="number"
              min={1}
              max={1440}
              value={cooldown}
              onChange={(event) => setCooldown(Math.max(1, Math.min(1440, Number(event.target.value) || 60)))}
            />
            <small className="muted">Minimum gap between repeat alerts for this rule.</small>
          </label>
          <div className="form-footer">
            <label className="checkbox">
              <input type="checkbox" checked={notifyEmail} onChange={(event) => setNotifyEmail(event.target.checked)} />
              Send an email when this rule fires
            </label>
            <button disabled={busy}>{busy ? 'Saving…' : 'Create alert rule'}</button>
          </div>
        </form>
        {error && <p className="error">{error}</p>}
        {notice && <p className="success">{notice}</p>}
      </section>

      <section className="card">
        <div className="section-head">
          <div>
            <h2>Watchlist news tracking</h2>
            <p className="muted">
              Automatically checks market news (Google News RSS) for stocks on your watchlist and emails your configured inbox when new headlines appear.
            </p>
          </div>
          <button className="secondary" onClick={() => void runNewsSweep()} disabled={busy} type="button">
            {busy ? 'Checking…' : 'Check news now'}
          </button>
        </div>
        {watchlist.length === 0 ? (
          <p className="muted">No stocks on your watchlist yet. Add symbols on the Watchlist page to track their news.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Watchlist alerts</th>
                  <th>News email tracking</th>
                </tr>
              </thead>
              <tbody>
                {watchlist.map((item) => {
                  const newsOn = item.newsAlertsEnabled !== false;
                  return (
                    <tr key={item._id} className={newsOn && item.alertsEnabled ? '' : 'muted-row'}>
                      <td><strong>{item.symbol}</strong></td>
                      <td>{item.alertsEnabled ? 'Active' : 'Paused'}</td>
                      <td>
                        <button
                          type="button"
                          className={`toggle ${newsOn ? 'on' : ''}`}
                          onClick={() => void toggleWatchlistNews(item)}
                        >
                          {newsOn ? 'Active' : 'Paused'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="section-head">
          <div>
            <h2>Alert rules</h2>
            <p className="muted">{rules.length} rule(s) configured.</p>
          </div>
          <div className="result-actions">
            <span className={`live-pill ${monitorConnected && monitoredCount > 0 ? 'on' : ''}`}>
              <span className="live-dot" aria-hidden />
              {monitoredCount > 0
                ? `Monitoring ${monitoredCount} stock${monitoredCount === 1 ? '' : 's'} · 1s`
                : 'No active price rules'}
            </span>
            {monitorLastCheckedAt && (
              <small className="muted">Tick {formatTime(monitorLastCheckedAt)}</small>
            )}
          </div>
        </div>
        {loading ? (
          <p className="muted">Loading rules…</p>
        ) : rules.length === 0 ? (
          <p className="muted">No rules yet. Create one above to start monitoring a symbol.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Live price</th>
                  <th>Condition</th>
                  <th>Parameters</th>
                  <th>Cooldown</th>
                  <th>Email</th>
                  <th>Last fired</th>
                  <th>State</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => {
                  const live = monitorQuotes[rule.symbol];
                  const gapText = describeTargetGap(rule, live);
                  return (
                    <tr key={rule._id} className={rule.enabled ? '' : 'muted-row'}>
                      <td><strong>{rule.symbol}</strong></td>
                      <td>
                        {rule.type === 'news_mention' ? (
                          <span className="muted small">News feed</span>
                        ) : live && live.price != null ? (
                          <div>
                            <strong>{money(live.price, live.currency ?? 'INR')}</strong>{' '}
                            <span className={`small ${changeClass(live.change_pct)}`}>
                              {signedPercent(live.change_pct)}
                            </span>
                            {gapText && <small className="block muted">{gapText}</small>}
                          </div>
                        ) : (
                          <span className="muted small">{rule.enabled ? 'Syncing…' : 'Paused'}</span>
                        )}
                      </td>
                      <td>{rule.type.replace(/_/g, ' ')}</td>
                    <td>
                      {Object.keys(rule.params ?? {}).length === 0
                        ? '—'
                        : Object.entries(rule.params).map(([key, param]) => `${key}: ${String(param)}`).join(', ')}
                    </td>
                    <td>{rule.cooldownMinutes} min</td>
                    <td>{rule.notifyEmail ? 'On' : 'Off'}</td>
                    <td>{rule.lastTriggeredAt ? relativeTime(rule.lastTriggeredAt) : 'Never'}</td>
                    <td>
                      <button
                        type="button"
                        className={`toggle ${rule.enabled ? 'on' : ''}`}
                        onClick={() => void toggleRule(rule)}
                      >
                        {rule.enabled ? 'Active' : 'Paused'}
                      </button>
                    </td>
                    <td className="row-actions">
                      <button className="danger small" onClick={() => void deleteRule(rule)}>Delete</button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="section-head">
          <div>
            <h2>Alert history</h2>
            <p className="muted">Stored events are the audit trail; email delivery status is recorded per event.</p>
          </div>
          <div className="result-actions">
            {newsImpactCounts.total > 0 && (
              <div className="news-mood-filters" role="group" aria-label="Filter news alerts by market impact">
                <button
                  type="button"
                  className={`mood-chip ${impactFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setImpactFilter('all')}
                >
                  All
                </button>
                <button
                  type="button"
                  className={`mood-chip positive ${impactFilter === 'positive' ? 'active' : ''}`}
                  onClick={() => setImpactFilter('positive')}
                >
                  ▲ Positive ({newsImpactCounts.positive})
                </button>
                <button
                  type="button"
                  className={`mood-chip negative ${impactFilter === 'negative' ? 'active' : ''}`}
                  onClick={() => setImpactFilter('negative')}
                >
                  ▼ Negative ({newsImpactCounts.negative})
                </button>
                <button
                  type="button"
                  className={`mood-chip neutral ${impactFilter === 'neutral' ? 'active' : ''}`}
                  onClick={() => setImpactFilter('neutral')}
                >
                  • Neutral ({newsImpactCounts.neutral})
                </button>
              </div>
            )}
            <label className="checkbox">
              <input
                type="checkbox"
                checked={showUnreadOnly}
                onChange={(event) => setShowUnreadOnly(event.target.checked)}
              />
              Unread only
            </label>
            <button className="secondary" onClick={() => void markAllRead()} type="button">
              Mark all read
            </button>
          </div>
        </div>
        {visibleEvents.length === 0 ? (
          <p className="muted">No matching alert events.</p>
        ) : (
          <ul className="event-list detailed">
            {visibleEvents.map(({ event, formatted }) => {
              return (
                <li key={event._id} className={event.readAt ? 'read' : ''}>
                  <span className={`severity ${event.severity}`} aria-label={severityLabel[event.severity] ?? event.severity} />
                  <div>
                    <div className="event-head">
                      <span className={`toast-badge ${formatted.tone}`}>{formatted.badge}</span>
                      {formatted.sentiment && (
                        <span
                          className={`sentiment-tag ${formatted.sentiment.label}`}
                          title={formatted.sentiment.reason}
                        >
                          {sentimentGlyph(formatted.sentiment.label)} {formatted.sentiment.tag}
                        </span>
                      )}
                      {formatted.sentiment?.reason && formatted.sentiment.label !== 'neutral' && (
                        <small className="news-cue">{formatted.sentiment.reason}</small>
                      )}
                      <span className="muted small">{severityLabel[event.severity] ?? event.severity}</span>
                    </div>
                    <strong>{formatted.title}</strong>
                    <p>{formatted.message}</p>
                    {formatted.details.length > 0 && (
                      <div className="toast-details">
                        {formatted.details.map((detail) => (
                          <span key={detail.label} className="toast-detail">
                            <span className="toast-detail-label">{detail.label}:</span>{' '}
                            <span className={detail.tone ?? ''}>{detail.value}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <small className="muted">
                      {formatDateTime(event.createdAt)} ·{' '}
                      {event.delivered ? `emailed (${event.deliveryNote ?? 'delivered'})` : event.deliveryNote ?? 'not emailed'}
                    </small>
                    <div className="inline-actions">
                      {formatted.url && (
                        <a className="text-link" href={formatted.url} target="_blank" rel="noreferrer">
                          Read article ↗
                        </a>
                      )}
                      {!event.readAt && (
                        <button className="text-button" onClick={() => void markRead(event)} type="button">
                          Mark read
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function describeTargetGap(rule: AlertRule, live?: Quote): string | null {
  if (!live || live.price == null) return null;
  const price = Number(live.price);
  const params = (rule.params ?? {}) as Record<string, unknown>;
  if (rule.type === 'price_above') {
    const level = Number(params.level);
    if (!Number.isFinite(level)) return null;
    if (price >= level) return 'Target reached';
    return `${money(level - price)} below target`;
  }
  if (rule.type === 'price_below') {
    const level = Number(params.level);
    if (!Number.isFinite(level)) return null;
    if (price <= level) return 'Target reached';
    return `${money(price - level)} above target`;
  }
  if ((rule.type === 'rsi_above' || rule.type === 'rsi_below') && live.rsi14 != null) {
    return `RSI-14: ${Number(live.rsi14).toFixed(1)}`;
  }
  return null;
}
