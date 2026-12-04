import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import ChangePasswordModal from '../features/auth/ChangePasswordModal';
import { formatAlertEvent } from '../lib/alerts';
import { formatTime, relativeTime } from '../lib/format';
import { useAlertsLive, useMarketStatus } from '../hooks/useMarket';
import IndiaTickerBar from './IndiaTickerBar';
import { useToast } from './ToastContext';

const stateLabel: Record<string, string> = {
  OPEN: 'Market open',
  PRE_OPEN: 'Pre-open',
  CLOSED: 'Market closed',
  HOLIDAY: 'Holiday',
};

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const { status } = useMarketStatus();
  const { pushToast } = useToast();
  const { unread, connected: alertsConnected } = useAlertsLive((event) => {
    const formatted = formatAlertEvent(event);
    pushToast({
      badge: formatted.badge,
      title: formatted.title,
      body: formatted.message,
      tone: formatted.tone,
      sentiment: formatted.sentiment,
      details: formatted.details,
      actionHref: formatted.url ?? undefined,
      actionLabel: 'Read article ↗',
      secondaryLabel: 'View alerts →',
      onAction: () => navigate('/alerts'),
      timestamp: event.createdAt ? relativeTime(event.createdAt) : 'Just now',
    });
  });
  const state = status?.state ?? 'CLOSED';

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link to="/" className="brand" aria-label="MarketLens home">
          Market<span>Lens</span>
        </Link>
        <nav className="nav">
          <NavLink to="/" end>
            Watchlist
          </NavLink>
          <NavLink to="/charts">Charts</NavLink>
          <NavLink to="/fundamental">Fundamentals</NavLink>
          <NavLink to="/research">Research</NavLink>
          <NavLink to="/in-play">In Play</NavLink>
          <NavLink to="/news">News</NavLink>
          <NavLink to="/alerts">
            Alerts
            {unread > 0 && <span className="badge-count">{unread > 99 ? '99+' : unread}</span>}
          </NavLink>
        </nav>
        <div className="session-meta">
          <span className={`market-dot ${state.toLowerCase()}`} aria-hidden />
          <div>
            <strong>{stateLabel[state] ?? state}</strong>
            <small>
              {status?.now_ist ? `${formatTime(status.now_ist)} IST` : 'IST'}
              {alertsConnected ? ' · Live' : ''}
            </small>
          </div>
          {user && (
            <div className="user-controls">
              <span className="user-pill" title={`Signed in as ${user.loginId}`}>
                {user.loginId}
              </span>
              <button
                type="button"
                className="secondary small"
                onClick={() => setPasswordModalOpen(true)}
              >
                Password
              </button>
              <button type="button" className="secondary small" onClick={logout}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </header>

      <ChangePasswordModal open={passwordModalOpen} onClose={() => setPasswordModalOpen(false)} />

      <IndiaTickerBar />

      <main className="page-shell">
        <Outlet />
      </main>

      <footer className="footer">
        <span>MarketLens · evidence-first Indian equity research</span>
        <span>Not investment advice. Market data may be delayed — check every source label.</span>
        <span>
          Designed &amp; developed by{' '}
          <a href="https://natesh.online" target="_blank" rel="noreferrer">
            natesh.online
          </a>
        </span>
      </footer>
    </div>
  );
}
