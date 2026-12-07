import { env, nseHolidays } from '../../config/env.js';

export type MarketState = 'PRE_OPEN' | 'OPEN' | 'CLOSED' | 'HOLIDAY';

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

function parts(date: Date) {
  const values: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') values[part.type] = part.value;
  }
  return values;
}

export function istNow(date = new Date()) {
  const value = parts(date);
  const hour = Number(value.hour ?? 0);
  const minute = Number(value.minute ?? 0);
  const isoDate = `${value.year}-${value.month}-${value.day}`;
  const minutes = hour * 60 + minute;
  const weekend = ['Sat', 'Sun'].includes(value.weekday ?? '');
  const holiday = nseHolidays().has(isoDate);
  let state: MarketState = 'CLOSED';
  if (weekend || holiday) state = 'HOLIDAY';
  else if (minutes >= 9 * 60 && minutes < 9 * 60 + 15) state = 'PRE_OPEN';
  else if (minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30) state = 'OPEN';

  return {
    state,
    isOpen: state === 'OPEN',
    isTradingDay: !weekend && !holiday,
    isoDate,
    hour,
    minute,
    weekday: value.weekday ?? null,
    timeLabel: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} IST`,
    nowIst: `${isoDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${value.second ?? '00'}+05:30`,
  };
}

export function quoteTtlMs(): number {
  const { state } = istNow();
  if (state === 'OPEN') return Math.max(1000, Math.min(2000, env.QUOTE_POLL_INTERVAL_MS));
  if (state === 'PRE_OPEN') return 15_000;
  return 60_000;
}

export function screenerTtlMs(): number {
  return istNow().isOpen ? 15_000 : 300_000;
}
