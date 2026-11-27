import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiGet } from '../lib/api';
import { money } from '../lib/format';

interface Candle {
  t: string;
  c: number;
}

const ranges = [
  { key: '1d', label: '1D', interval: '5m' },
  { key: '5d', label: '5D', interval: '15m' },
  { key: '1mo', label: '1M', interval: '1d' },
  { key: '6mo', label: '6M', interval: '1d' },
  { key: '1y', label: '1Y', interval: '1d' },
];

export default function PriceChart({ symbol }: { symbol: string }) {
  const [range, setRange] = useState('6mo');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState<Record<string, unknown> | null>(null);

  const interval = useMemo(() => ranges.find((item) => item.key === range)?.interval ?? '1d', [range]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    apiGet<{ candles: Candle[] } & Record<string, unknown>>(
      `/market/quotes/${encodeURIComponent(symbol)}/candles?interval=${interval}&range=${range}`,
    )
      .then((payload) => {
        if (!alive) return;
        setCandles(payload.candles ?? []);
        setMeta(payload);
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [symbol, range, interval]);

  const data = useMemo(
    () =>
      candles.map((candle) => {
        const date = new Date(candle.t);
        return {
          t: candle.t,
          label:
            range === '1d' || range === '5d'
              ? date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
              : date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
          close: candle.c,
        };
      }),
    [candles, range],
  );

  return (
    <section className="chart-card">
      <div className="section-head">
        <div>
          <h3>Price history</h3>
          <p className="muted">
            {meta?.provider ? String(meta.provider) : 'Yahoo Finance via yfinance'}
            {meta?.delay_seconds ? ` · delayed ~${Math.round(Number(meta.delay_seconds) / 60)} min` : ''}
          </p>
        </div>
        <div className="segmented">
          {ranges.map((item) => (
            <button
              key={item.key}
              className={range === item.key ? 'active' : ''}
              onClick={() => setRange(item.key)}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {loading && <p className="muted">Loading candles…</p>}
      {!loading && !error && data.length === 0 && <p className="muted">No candles available for this range.</p>}
      {data.length > 0 && (
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563eb" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e6ecf5" vertical={false} />
              <XAxis dataKey="label" minTickGap={28} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis
                domain={['auto', 'auto']}
                width={64}
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(value: number) => `₹${Math.round(value)}`}
              />
              <Tooltip
                formatter={(value: any) => money(value)}
                labelFormatter={(label: any) => String(label)}
                contentStyle={{ borderRadius: 10, borderColor: '#dbe4f0', fontSize: 12 }}
              />
              <Area type="monotone" dataKey="close" stroke="#2563eb" strokeWidth={2} fill="url(#priceFill)" dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
