import { useEffect } from 'react';
import type { ModalData } from '../hooks/useModal';

export default function Modal({ data, onClose }: { data: ModalData | null; onClose: () => void }) {
  useEffect(() => {
    if (!data) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, onClose]);

  if (!data) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-head">
          <div>
            <h2 id="modal-title">{data.title}</h2>
            {data.meta && <p className="muted">{data.meta}</p>}
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog">×</button>
        </div>
        <div className="modal-content">
          {data.text && <pre>{data.text}</pre>}
          {data.url && (
            <p>
              <a href={data.url} target="_blank" rel="noreferrer">Open original source ↗</a>
            </p>
          )}
        </div>
        <div className="modal-foot">
          <button className="secondary" onClick={onClose}>Close</button>
        </div>
      </section>
    </div>
  );
}
