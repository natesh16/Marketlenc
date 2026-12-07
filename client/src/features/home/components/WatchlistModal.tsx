import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import StockSearchInput from '../../../components/StockSearchInput';
import { api } from '../../../lib/api';
import { changeClass, money, signedPercent } from '../../../lib/format';
import type { Quote, WatchlistItem } from '../../../lib/types';

interface WatchlistModalProps {
  open: boolean;
  onClose: () => void;
  items: WatchlistItem[];
  quotes: Record<string, Quote>;
  onChanged: () => Promise<void> | void;
}

export default function WatchlistModal({ open, onClose, items, quotes, onChanged }: WatchlistModalProps) {
  const [symbol, setSymbol] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const modalRef = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const preferred = modalRef.current?.querySelector<HTMLElement>('.home-watch-add input');
      const firstField =
        preferred ??
        modalRef.current?.querySelector<HTMLElement>(
          'input, button, [href], [tabindex]:not([tabindex="-1"])',
        );
      firstField?.focus();
    }, 0);

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !modalRef.current) return;
      const focusable = Array.from(
        modalRef.current.querySelectorAll<HTMLElement>(
          'input, button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      restoreFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  async function add(candidate?: string) {
    const next = (candidate ?? symbol).trim().toUpperCase();
    if (!next) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/watchlist', { symbol: next });
      setSymbol('');
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add symbol');
    } finally {
      setBusy(false);
    }
  }

  async function remove(value: string) {
    setBusy(true);
    setError('');
    try {
      await api.del(`/watchlist/${encodeURIComponent(value)}`);
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove symbol');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="modal home-watchlist-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="watchlist-modal-title"
        ref={modalRef}
      >
        <div className="modal-head">
          <div>
            <h2 id="watchlist-modal-title">Manage watchlist</h2>
            <p className="muted">Add NSE/BSE instruments and open any symbol&apos;s live chart.</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close watchlist manager">
            ×
          </button>
        </div>

        <div className="modal-content">
          <form
            className="home-watch-add"
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            <StockSearchInput
              value={symbol}
              onChange={setSymbol}
              onSelect={(item) => void add(item.symbol)}
              placeholder="Search that stock or company (e.g. ITC, Tata)"
              ariaLabel="Add symbol to watchlist"
              watchlistSymbols={items.map((item) => item.symbol)}
            />
            <button type="submit" disabled={busy || !symbol.trim()}>
              Add
            </button>
          </form>

          {error && <p className="error">{error}</p>}

          {items.length === 0 ? (
            <div className="home-empty compact">
              <strong>No symbols yet</strong>
              <p>Search above to add your first instrument to the watchlist.</p>
            </div>
          ) : (
            <ul className="home-manage-list">
              {items.map((item) => {
                const quote = quotes[item.symbol] ?? { symbol: item.symbol };
                const unavailable = Boolean(quote.error);
                return (
                  <li key={item.symbol} className="home-manage-row">
                    <div className="home-manage-ident">
                      <strong>{item.symbol}</strong>
                      <small>
                        {item.displayName ||
                          [item.alertsEnabled ? 'Price alerts on' : 'Price alerts off', item.newsAlertsEnabled ? 'news alerts on' : null]
                            .filter(Boolean)
                            .join(' · ')}
                      </small>
                    </div>
                    <div className="home-manage-quote">
                      <strong>{unavailable || quote.price == null ? '—' : money(quote.price)}</strong>
                      <span className={changeClass(quote.change_pct)}>
                        {quote.change != null ? `${Number(quote.change) > 0 ? '+' : ''}${money(quote.change)}` : '—'}
                        {quote.change_pct != null ? ` (${signedPercent(quote.change_pct)})` : ''}
                      </span>
                    </div>
                    <div className="home-manage-actions">
                      <Link className="button secondary small" to={`/charts/${encodeURIComponent(item.symbol)}`} onClick={onClose}>
                        Chart
                      </Link>
                      <button
                        type="button"
                        className="secondary small"
                        disabled={busy}
                        onClick={() => void remove(item.symbol)}
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="modal-foot">
          <button type="button" className="secondary" onClick={onClose}>
            Done
          </button>
        </div>
      </section>
    </div>
  );
}
