import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../lib/api';
import { changeClass, money, signedPercent } from '../lib/format';
import type { Quote, StockSearchResult } from '../lib/types';

interface StockSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  onSelect?: (item: StockSearchResult) => void;
  placeholder?: string;
  ariaLabel?: string;
  required?: boolean;
  watchlistSymbols?: string[];
  /** Fetch and render the latest available quote for each result. */
  showQuotes?: boolean;
  /** Large, centred search treatment used on the home screen. */
  variant?: 'default' | 'hero';
  maxResults?: number;
  className?: string;
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  );
}

export default function StockSearchInput({
  value,
  onChange,
  onSelect,
  placeholder = 'Search stock symbol or company (e.g. ITC, Tata)',
  ariaLabel,
  required,
  watchlistSymbols = [],
  showQuotes = false,
  variant = 'default',
  maxResults = 12,
  className,
}: StockSearchInputProps) {
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<StockSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [quotesLoading, setQuotesLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();
  const query = value.trim();

  useEffect(() => {
    if (!open) return;
    if (!query) {
      setResults([]);
      setLoading(false);
      setSearchError('');
      setActiveIndex(-1);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setSearchError('');
      try {
        const payload = await api.get<{ results: StockSearchResult[] }>(
          `/market/search?q=${encodeURIComponent(query)}`,
        );
        if (!cancelled) {
          setResults((payload.results ?? []).slice(0, maxResults));
          setActiveIndex(-1);
        }
      } catch (e) {
        if (!cancelled) {
          setResults([]);
          setSearchError(e instanceof Error ? e.message : 'Stock search is temporarily unavailable');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, maxResults]);

  useEffect(() => {
    if (!showQuotes || results.length === 0) return;
    const symbols = [...new Set(results.map((item) => item.symbol).filter(Boolean))].slice(0, maxResults);
    if (symbols.length === 0) return;

    let cancelled = false;
    setQuotesLoading(true);
    const timer = setTimeout(async () => {
      try {
        const payload = await api.get<{ quotes?: Quote[] }>(
          `/market/quotes?symbols=${encodeURIComponent(symbols.join(','))}`,
        );
        if (!cancelled) {
          setQuotes((previous) => {
            const next = { ...previous };
            for (const quote of payload.quotes ?? []) next[quote.symbol] = quote;
            return next;
          });
        }
      } catch {
        // Quote enrichment is non-critical; results remain usable without it.
      } finally {
        if (!cancelled) setQuotesLoading(false);
      }
    }, 140);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [results, showQuotes, maxResults]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  function pick(item: StockSearchResult) {
    onChange(item.symbol);
    onSelect?.(item);
    setOpen(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!open) {
      if (event.key === 'ArrowDown' && query) {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (!results.length) {
      if (event.key === 'Escape') setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (event.key === 'Enter') {
      const target = results[activeIndex >= 0 ? activeIndex : 0];
      if (target) {
        event.preventDefault();
        pick(target);
      }
    } else if (event.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  const watchlistSet = new Set(watchlistSymbols.map((symbol) => symbol.toUpperCase()));
  const showDropdown =
    open && (Boolean(query) || loading || Boolean(searchError) || (variant === 'hero' && !query));

  return (
    <div className={`stock-search ${variant === 'hero' ? 'stock-search-hero' : ''} ${className ?? ''}`.trim()} ref={wrapRef}>
      {variant === 'hero' && (
        <span className="stock-search-icon" aria-hidden>
          {loading ? <span className="stock-search-spinner" /> : <SearchIcon />}
        </span>
      )}
      <input
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          onChange(event.target.value.toUpperCase());
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        aria-controls={listboxId}
        aria-activedescendant={
          activeIndex >= 0 && results[activeIndex] ? `${listboxId}-option-${activeIndex}` : undefined
        }
        required={required}
        autoComplete="off"
        spellCheck={false}
      />
      {showDropdown && (
        <div className="stock-dropdown" role="listbox" id={listboxId}>
          {!query ? (
            <div className="stock-hint-row">
              Search NSE &amp; BSE by company name or ticker — arrow keys to browse, Enter to open.
            </div>
          ) : loading && results.length === 0 ? (
            <div className="stock-option muted" aria-live="polite">
              Searching stocks…
            </div>
          ) : searchError ? (
            <div className="stock-option stock-option-state" role="alert">
              <strong>Search unavailable</strong>
              <span className="muted">Check the API connection and try again.</span>
            </div>
          ) : results.length === 0 ? (
            <div className="stock-option stock-option-state">
              <strong>No matching instruments</strong>
              <span className="muted">Try a ticker such as RELIANCE or a company name.</span>
            </div>
          ) : (
            results.map((item, idx) => {
              const inWatchlist = watchlistSet.has(item.symbol.toUpperCase());
              const quote = quotes[item.symbol];
              const unavailable = Boolean(quote?.error);
              const priceLabel = unavailable
                ? '—'
                : quote?.price != null
                  ? money(quote.price)
                  : quotesLoading
                    ? '…'
                    : '—';
              return (
                <button
                  type="button"
                  key={`${item.symbol}-${item.exchange ?? 'NSE'}`}
                  id={`${listboxId}-option-${idx}`}
                  role="option"
                  aria-selected={idx === activeIndex}
                  tabIndex={-1}
                  className={`stock-option${idx === activeIndex ? ' active' : ''}`}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    pick(item);
                  }}
                >
                  <div className="stock-option-main">
                    <strong>{item.symbol}</strong>
                    <span className="stock-option-name">{item.name}</span>
                    {showQuotes && (
                      <span className={`stock-option-price ${changeClass(quote?.change_pct)}`}>{priceLabel}</span>
                    )}
                  </div>
                  <div className="stock-option-meta">
                    <span>{[item.exchange, item.sector].filter(Boolean).join(' · ') || 'NSE'}</span>
                    <span className="stock-option-meta-right">
                      {showQuotes && quote?.change_pct != null && (
                        <span className={changeClass(quote.change_pct)}>{signedPercent(quote.change_pct)}</span>
                      )}
                      {inWatchlist && <span className="stock-badge">Watchlist</span>}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
