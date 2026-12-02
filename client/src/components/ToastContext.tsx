import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { safeUrl } from '../lib/format';
import { sentimentGlyph } from '../lib/newsSentiment';
import type { NewsSentiment } from '../lib/types';

export interface ToastDetail {
  label: string;
  value: string;
  tone?: 'positive' | 'negative' | 'neutral';
}

export interface ToastItem {
  id: number;
  badge?: string;
  title: string;
  body?: string;
  tone?: 'info' | 'success' | 'warning' | 'error';
  sentiment?: NewsSentiment;
  details?: ToastDetail[];
  actionHref?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  timestamp?: string;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue>({ pushToast: () => undefined });

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = nextId++;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => dismiss(id), 7000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((item) => {
            const href = safeUrl(item.actionHref);
            return (
              <div key={item.id} className={`toast toast-${item.tone ?? 'info'}`}>
                <div className="toast-body">
                  {(item.badge || item.sentiment || item.timestamp) && (
                    <div className="toast-meta">
                      <div className="toast-meta-badges">
                        {item.badge && <span className={`toast-badge ${item.tone ?? 'info'}`}>{item.badge}</span>}
                        {item.sentiment && (
                          <span className={`sentiment-tag ${item.sentiment.label}`} title={item.sentiment.reason}>
                            {sentimentGlyph(item.sentiment.label)} {item.sentiment.tag}
                          </span>
                        )}
                      </div>
                      {item.timestamp && <small className="toast-time">{item.timestamp}</small>}
                    </div>
                  )}
                  <strong>{item.title}</strong>
                  {item.body && <p>{item.body}</p>}
                  {item.details && item.details.length > 0 && (
                    <div className="toast-details">
                      {item.details.map((detail) => (
                        <span key={detail.label} className="toast-detail">
                          <span className="toast-detail-label">{detail.label}:</span>{' '}
                          <span className={detail.tone ?? ''}>{detail.value}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  {(href || item.onAction) && (
                    <div className="toast-actions">
                      {href && (
                        <a className="toast-link" href={href} target="_blank" rel="noreferrer">
                          {item.actionLabel ?? 'Read article ↗'}
                        </a>
                      )}
                      {item.onAction && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => {
                            item.onAction?.();
                            dismiss(item.id);
                          }}
                        >
                          {item.secondaryLabel ?? 'View alerts →'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="toast-close"
                  aria-label="Dismiss notification"
                  onClick={() => dismiss(item.id)}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
