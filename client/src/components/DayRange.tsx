import { changeClass, money, percent } from '../lib/format';
import type { Quote } from '../lib/types';

export default function DayRange({ quote }: { quote: Quote }) {
  const low = Number(quote.day_low);
  const high = Number(quote.day_high);
  const price = Number(quote.price);
  if (!Number.isFinite(low) || !Number.isFinite(high) || !Number.isFinite(price) || high <= low) {
    return <span className="muted">—</span>;
  }
  const position = Math.min(100, Math.max(0, ((price - low) / (high - low)) * 100));
  return (
    <div className="day-range">
      <div className="range-track">
        <span className="range-marker" style={{ left: `${position}%` }} />
      </div>
      <div className="range-labels">
        <small>{money(low)}</small>
        <small className={changeClass(quote.change_pct)}>{percent(quote.change_pct)}</small>
        <small>{money(high)}</small>
      </div>
    </div>
  );
}
