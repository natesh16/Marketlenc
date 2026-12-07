import { useEffect, useState } from 'react';

const TIME_FORMAT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const WEEKDAY_FORMAT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  weekday: 'long',
});

const DATE_FORMAT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
});

interface MarketClockProps {
  state?: string;
}

export default function MarketClock({ state = 'CLOSED' }: MarketClockProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const parts = TIME_FORMAT.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  const time = `${part('hour')}:${part('minute')}:${part('second')}`;
  const period = part('dayPeriod').toUpperCase();

  return (
    <div className="home-clock" aria-label="Current time in India">
      <div className="home-clock-time">
        <strong>{time}</strong>
        <span>{period}</span>
      </div>
      <div className="home-clock-weekday">{WEEKDAY_FORMAT.format(now)}</div>
      <div className="home-clock-date">{DATE_FORMAT.format(now)}</div>
      <div className="home-clock-zone">
        <span className={`market-dot ${state.toLowerCase()}`} aria-hidden />
        <span>IST — India</span>
      </div>
    </div>
  );
}
