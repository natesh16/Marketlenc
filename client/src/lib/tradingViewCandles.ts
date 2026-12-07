import { toTradingViewSymbol } from '../components/TradingViewChart';
import type { ChartInterval, ChartRange } from '../components/PriceChart';

const WS_URL = 'wss://data.tradingview.com/socket.io/websocket';
const INTERVALS: Record<ChartInterval, string> = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '1d': '1D' };
const RANGE_DAYS: Record<ChartRange, number> = { '1d': 1, '5d': 7, '1mo': 32, '3mo': 95, '6mo': 186, '1y': 370 };
const BARS_PER_DAY: Record<ChartInterval, number> = { '1m': 375, '5m': 75, '15m': 25, '30m': 13, '1h': 7, '1d': 1 };

interface Candle { t: string; o: number; h: number; l: number; c: number; v: number | null }

function id(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 12)}`;
}

function packet(method: string, params: unknown[]) {
  const body = JSON.stringify({ m: method, p: params });
  return `~m~${body.length}~m~${body}`;
}

function decode(raw: string): string[] {
  const packets: string[] = [];
  let index = 0;
  while (raw.startsWith('~m~', index)) {
    const end = raw.indexOf('~m~', index + 3);
    if (end < 0) break;
    const length = Number(raw.slice(index + 3, end));
    if (!Number.isFinite(length)) break;
    const start = end + 3;
    const next = start + length;
    if (next > raw.length) break;
    packets.push(raw.slice(start, next));
    index = next;
  }
  return packets;
}

function requestBars(symbol: string, interval: ChartInterval, count: number, timeoutMs: number) {
  return new Promise<{ bars: Map<number, Candle>; delay: number | null }>((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const session = id('cs');
    const bars = new Map<number, Candle>();
    let delay: number | null = null;
    let settled = false;
    const timer = window.setTimeout(() => finish(new Error('TradingView data request timed out')), timeoutMs);
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try { ws.close(); } catch { /* already closed */ }
      if (error) reject(error);
      else resolve({ bars, delay });
    };

    ws.onopen = () => {
      ws.send(packet('set_auth_token', ['unauthorized_user_token']));
      ws.send(packet('chart_create_session', [session, '']));
      ws.send(packet('switch_timezone', [session, 'Asia/Kolkata']));
      const spec = JSON.stringify({ symbol, adjustment: 'splits', session: 'regular' });
      ws.send(packet('resolve_symbol', [session, 'sds_sym_1', `=${spec}`]));
      ws.send(packet('create_series', [session, 'sds_1', 's1', 'sds_sym_1', INTERVALS[interval], count, '']));
    };
    ws.onerror = () => finish(new Error('Could not connect to the TradingView data feed'));
    ws.onclose = () => { if (!settled) finish(bars.size ? undefined : new Error('TradingView closed the data connection')); };
    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      for (const rawPacket of decode(event.data)) {
        if (rawPacket.startsWith('~h~')) {
          ws.send(`~m~${rawPacket.length}~m~${rawPacket}`);
          continue;
        }
        let message: { m?: string; p?: any[] };
        try { message = JSON.parse(rawPacket); } catch { continue; }
        const params = message.p ?? [];
        if (message.m === 'symbol_resolved' && params[2] && typeof params[2].delay === 'number') {
          delay = Math.max(0, params[2].delay);
        } else if ((message.m === 'timescale_update' || message.m === 'du') && params[1]?.sds_1?.s) {
          for (const item of params[1].sds_1.s) {
            const values = item?.v;
            if (!Array.isArray(values) || values.length < 5) continue;
            const timestamp = Number(values[0]);
            const [o, h, l, c] = values.slice(1, 5).map(Number);
            if (![timestamp, o, h, l, c].every(Number.isFinite) || Math.min(o, h, l, c) <= 0) continue;
            const v = values.length > 5 && Number.isFinite(Number(values[5])) ? Number(values[5]) : null;
            bars.set(timestamp, { t: new Date(timestamp * 1000).toISOString(), o, h, l, c, v });
          }
        } else if (message.m === 'series_completed') {
          finish();
        } else if (message.m === 'symbol_error' || message.m === 'critical_error') {
          finish(new Error(`TradingView has no data for ${symbol}`));
        }
      }
    };
  });
}

export async function fetchTradingViewCandles(symbol: string, interval: ChartInterval, range: ChartRange) {
  const days = RANGE_DAYS[range];
  const count = Math.max(60, Math.min(800, (interval === '1d' ? days : Math.min(days, 35)) * BARS_PER_DAY[interval] + 20));
  const tvSymbol = toTradingViewSymbol(symbol, 'NSE');
  const { bars, delay } = await requestBars(tvSymbol, interval, count, 12_000);
  const entries = [...bars.entries()].sort(([a], [b]) => a - b);
  if (!entries.length) throw new Error(`No TradingView candles returned for ${symbol}`);
  const lastTimestamp = entries[entries.length - 1][0];
  const cutoff = lastTimestamp - days * 86400;
  const ranged = entries.filter(([timestamp]) => timestamp >= cutoff);
  const candles = (ranged.length >= 10 ? ranged : entries).map(([, candle]) => candle);
  return {
    symbol, interval, range, candles, count: candles.length,
    provider: 'TradingView Chart API', delay_seconds: delay ?? 0,
    as_of: new Date().toISOString(), is_stale: false,
  };
}
