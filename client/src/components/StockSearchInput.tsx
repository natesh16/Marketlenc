import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { StockSearchResult } from '../lib/types';

interface StockSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  onSelect?: (item: StockSearchResult) => void;
  placeholder?: string;
  ariaLabel?: string;
  required?: boolean;
  watchlistSymbols?: string[];
}

export default function StockSearchInput({
  value,
  onChange,
  onSelect,
  placeholder = 'Search stock symbol or company (e.g. ITC, Tata)',
  ariaLabel,
  required,
  watchlistSymbols = [],
}: StockSearchInputProps) {
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<StockSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const payload = await api.get<{ results: StockSearchResult[] }>(
          `/market/search?q=${encodeURIComponent(value.trim())}`,
        );
        if (!cancelled) {
          setResults(payload.results ?? []);
          setActiveIndex(-1);
        }
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, open]);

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

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || !results.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (event.key === 'Enter' && activeIndex >= 0 && results[activeIndex]) {
      event.preventDefault();
      pick(results[activeIndex]);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  }

  const watchlistSet = new Set(watchlistSymbols.map((s) => s.toUpperCase()));

  return (
    <div className="stock-search" ref={wrapRef}>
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
        required={required}
        autoComplete="off"
      />
      {open && (loading || results.length > 0) && (
        <div className="stock-dropdown" role="listbox">
          {loading && results.length === 0 ? (
            <div className="stock-option muted">Searching stocks…</div>
          ) : (
            results.map((item, idx) => {
              const inWatchlist = watchlistSet.has(item.symbol.toUpperCase());
              return (
                <button
                  type="button"
                  key={`${item.symbol}-${item.exchange ?? 'NSE'}`}
                  className={`stock-option${idx === activeIndex ? ' active' : ''}`}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    pick(item);
                  }}
                >
                  <div className="stock-option-main">
                    <strong>{item.symbol}</strong>
                    <span className="stock-option-name">{item.name}</span>
                  </div>
                  <div className="stock-option-meta">
                    <span>{[item.exchange, item.sector].filter(Boolean).join(' · ')}</span>
                    {inWatchlist && <span className="stock-badge">Watchlist</span>}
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
