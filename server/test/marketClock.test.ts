import { describe, expect, it } from 'vitest';
import { istNow } from '../src/services/market/marketClock.js';

describe('IST market clock', () => {
  it('marks a normal weekday session open between 09:15 and 15:30 IST', () => {
    const clock = istNow(new Date('2026-11-25T05:00:00.000Z')); // 10:30 IST Wednesday
    expect(clock.state).toBe('OPEN');
    expect(clock.isOpen).toBe(true);
    expect(clock.isTradingDay).toBe(true);
    expect(clock.isoDate).toBe('2026-11-25');
    expect(clock.timeLabel).toBe('10:30 IST');
  });

  it('recognises the pre-open auction window', () => {
    const clock = istNow(new Date('2026-11-25T03:35:00.000Z')); // 09:05 IST
    expect(clock.state).toBe('PRE_OPEN');
    expect(clock.isOpen).toBe(false);
  });

  it('closes after 15:30 IST', () => {
    const clock = istNow(new Date('2026-11-25T10:30:00.000Z')); // 16:00 IST
    expect(clock.state).toBe('CLOSED');
    expect(clock.isTradingDay).toBe(true);
  });

  it('does not trade on weekends', () => {
    const clock = istNow(new Date('2026-11-28T05:00:00.000Z')); // Saturday
    expect(clock.state).toBe('HOLIDAY');
    expect(clock.isTradingDay).toBe(false);
  });

  it('honours the configured NSE holiday list', () => {
    const clock = istNow(new Date('2026-12-25T05:00:00.000Z'));
    expect(clock.state).toBe('HOLIDAY');
    expect(clock.isTradingDay).toBe(false);
  });
});
