import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import ChangePasswordModal from '../features/auth/ChangePasswordModal';
import { formatAlertEvent } from '../lib/alerts';
import { api } from '../lib/api';
import { formatTime, relativeTime } from '../lib/format';
import { useAlertsLive, useMarketStatus } from '../hooks/useMarket';
import IndiaTickerBar from './IndiaTickerBar';
import { useToast } from './ToastContext';

const stateLabel: Record<string, string> = {
  OPEN: 'Market Open',
  PRE_OPEN: 'Pre-open',
  CLOSED: 'Market Closed',
  HOLIDAY: 'Holiday',
};

type IconName =
  | 'overview'
  | 'watch'
  | 'chart'
  | 'fundamental'
  | 'research'
  | 'signals'
  | 'inplay'
  | 'news'
  | 'gold'
  | 'alerts'
  | 'algo'
  | 'builder'
  | 'library'
  | 'backtest'
  | 'paper'
  | 'history'
  | 'risk'
  | 'broker'
  | 'settings'
  | 'profile';

const ICONS: Record<IconName, ReactNode> = {
  overview: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" />
    </>
  ),
  watch: (
    <>
      <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  chart: (
    <>
      <path d="M4 4v15.5a.5.5 0 0 0 .5.5H20" />
      <path d="m7.5 15 3.5-4.2 3 2.4 4.5-6.2" />
    </>
  ),
  fundamental: (
    <>
      <path d="M6 2.8h7.4L18.5 8v13.2H6z" />
      <path d="M13.2 2.8V8h5.3" />
      <path d="M9 12.5h6M9 16.5h6" />
    </>
  ),
  research: (
    <>
      <path d="M9 2.8h6M10 2.8v6l-4.8 8.7a2 2 0 0 0 1.7 3h10.2a2 2 0 0 0 1.7-3L14 8.8v-6" />
      <path d="M8 15h8" />
    </>
  ),
  signals: (
    <>
      <path d="M3.5 17.5 8.5 11l4 3.5 7.5-9" />
      <path d="M16 5.5h4v4" />
      <circle cx="8.5" cy="11" r="1.4" />
      <circle cx="12.5" cy="14.5" r="1.4" />
    </>
  ),
  inplay: <path d="M13.2 2.5 4.6 13.4h6.2l-.9 8.1 8.5-11.2h-6z" />,
  news: (
    <>
      <path d="M4 4.5h12.5v15H4z" />
      <path d="M16.5 8.5h3v9a2 2 0 0 1-2 2h-1" />
      <path d="M7 8h6.5M7 11.5h6.5M7 15h4" />
    </>
  ),
  gold: <><circle cx="12" cy="12" r="8.5" /><path d="m8.5 14 3.5-6 3.5 6M9.7 12h4.6M8.8 16h6.4" /></>,
  alerts: (
    <>
      <path d="M18 8.5a6 6 0 1 0-12 0c0 6.4-2.5 8-2.5 8h17s-2.5-1.6-2.5-8" />
      <path d="M13.7 20.2a2 2 0 0 1-3.4 0" />
    </>
  ),
  algo: (
    <>
      <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
      <path d="M9.5 2.5v4M14.5 2.5v4M9.5 17.5v4M14.5 17.5v4M2.5 9.5h4M2.5 14.5h4M17.5 9.5h4M17.5 14.5h4" />
    </>
  ),
  builder: (
    <>
      <path d="m12 2.8 9 4.8-9 4.8-9-4.8z" />
      <path d="m3 12 9 4.8 9-4.8" />
      <path d="m3 16.6 9 4.8 9-4.8" />
    </>
  ),
  library: (
    <>
      <path d="M4 19.2A2.2 2.2 0 0 1 6.2 17H20" />
      <path d="M6.2 2.8H20v18H6.2A2.2 2.2 0 0 1 4 18.6V5a2.2 2.2 0 0 1 2.2-2.2Z" />
    </>
  ),
  backtest: (
    <>
      <path d="M4 6h16M7 12h10M10 18h4" />
      <circle cx="7" cy="6" r="1.6" />
      <circle cx="15" cy="12" r="1.6" />
      <circle cx="12" cy="18" r="1.6" />
    </>
  ),
  paper: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V2.5h6V4M8.5 9.5h7M8.5 13.5h7M8.5 17.5h4" />
    </>
  ),
  history: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 7v5.3l3.4 2" />
    </>
  ),
  risk: (
    <>
      <path d="M12 21.5s7.6-3.8 7.6-9.6V5.6L12 2.6 4.4 5.6v6.3c0 5.8 7.6 9.6 7.6 9.6Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  broker: (
    <>
      <path d="M9 2.5v5M15 2.5v5" />
      <path d="M6.5 7.5h11v3a5.5 5.5 0 0 1-11 0z" />
      <path d="M12 16v5.5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
    </>
  ),
  profile: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 21c0-4.1 3.4-6.5 7.5-6.5s7.5 2.4 7.5 6.5" />
    </>
  ),
};

function NavIcon({ name }: { name: IconName }) {
  return (
    <span className="sidebar-icon" aria-hidden>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {ICONS[name]}
      </svg>
    </span>
  );
}

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
  badge?: number;
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [zerodhaStatus, setZerodhaStatus] = useState<string>('DISCONNECTED');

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

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!location.hash) return;
    const id = decodeURIComponent(location.hash.slice(1));
    let timer: number | null = null;
    const scrollToTarget = () => {
      const target = document.getElementById(id);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    // Wait for lazy route content to paint so the target has its final
    // position before we scroll, then repeat once in case a panel settles.
    timer = window.setTimeout(scrollToTarget, 90);
    const second = window.setTimeout(scrollToTarget, 420);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.clearTimeout(second);
    };
  }, [location.pathname, location.hash]);

  useEffect(() => {
    let alive = true;
    api
      .get<{ brokers: Array<{ brokerName: string; connectionStatus: string }> }>('/algo-trading/brokers')
      .then((res) => {
        if (!alive) return;
        const kite = res.brokers?.find((b) => b.brokerName === 'ZERODHA_KITE');
        if (kite) setZerodhaStatus(kite.connectionStatus);
      })
      .catch(() => {
        // Non-critical status indicator.
      });
    return () => {
      alive = false;
    };
  }, [location.pathname]);

  const state = status?.state ?? 'CLOSED';
  const isHome = location.pathname === '/';

  const marketNav: NavItem[] = [
    { to: '/', label: 'Overview', icon: 'overview', end: true },
    { to: '/watchlist', label: 'Market Watch', icon: 'watch' },
    { to: '/charts', label: 'Charts', icon: 'chart' },
    { to: '/fundamental', label: 'Fundamentals', icon: 'fundamental' },
    { to: '/research', label: 'Research', icon: 'research' },
    { to: '/signals', label: 'Signals', icon: 'signals' },
    { to: '/in-play', label: 'In Play', icon: 'inplay' },
    { to: '/news', label: 'News', icon: 'news' },
    { to: '/gold', label: 'Gold Intelligence', icon: 'gold' },
    { to: '/alerts', label: 'Alerts', icon: 'alerts', badge: unread },
  ];

  const algoNav: NavItem[] = [
    { to: '/algo-trading', label: 'Algo Dashboard', icon: 'algo', end: true },
    { to: '/algo-trading/strategy-builder', label: 'Strategy Builder', icon: 'builder' },
    { to: '/algo-trading/strategies', label: 'Strategy Library', icon: 'library' },
    { to: '/algo-trading?tab=backtest', label: 'Backtesting', icon: 'backtest' },
    { to: '/algo-trading?tab=paper', label: 'Paper Trading', icon: 'paper' },
    { to: '/algo-trading/history', label: 'Algo History', icon: 'history' },
    { to: '/algo-trading?tab=risk', label: 'Risk Management', icon: 'risk' },
  ];

  const isNavItemActive = (item: NavItem) => {
    const hashIndex = item.to.indexOf('#');
    const itemHash = hashIndex >= 0 ? item.to.slice(hashIndex) : '';
    const withoutHash = hashIndex >= 0 ? item.to.slice(0, hashIndex) : item.to;
    const [itemPath, itemQuery] = withoutHash.split('?');
    if (itemHash) {
      return location.pathname === itemPath && location.hash === itemHash;
    }
    if (itemQuery) {
      return location.pathname === itemPath && location.search === `?${itemQuery}`;
    }
    if (item.end) {
      return location.pathname === itemPath && !location.search && !location.hash;
    }
    return location.pathname === itemPath || location.pathname.startsWith(`${itemPath}/`);
  };

  const initials = user?.loginId ? user.loginId.slice(0, 2).toUpperCase() : 'ML';

  const renderNavItem = (item: NavItem) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      title={collapsed ? item.label : undefined}
      className={() => `sidebar-link ${isNavItemActive(item) ? 'active' : ''}`}
    >
      <NavIcon name={item.icon} />
      {!collapsed && <span className="sidebar-label">{item.label}</span>}
      {item.badge != null && item.badge > 0 && (
        <span className="badge-count">{item.badge > 99 ? '99+' : item.badge}</span>
      )}
    </NavLink>
  );

  return (
    <div className={`app-layout ${collapsed ? 'sidebar-collapsed' : ''}`}>
      {mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-hidden />}

      <aside className={`left-sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="sidebar-brand-row">
          <Link to="/" className="brand brand-lockup" aria-label="MarketLens home" title="MarketLens">
            <span className="brand-mark" aria-hidden>
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M5 17.5 10 9l3.4 4.6L19 5.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M14.6 5.5H19v4.4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            {!collapsed && (
              <span className="brand-text">
                Market<span>Lens</span>
              </span>
            )}
          </Link>
          <button
            type="button"
            className="sidebar-toggle-btn"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {collapsed ? <path d="m9 6 6 6-6 6" /> : <path d="m15 6-6 6 6 6" />}
            </svg>
          </button>
        </div>

        <nav className="sidebar-scroll" aria-label="Primary navigation" data-testid="sidebar-nav">
          <div className="sidebar-group">
            {!collapsed && <div className="sidebar-group-title">Market</div>}
            {marketNav.map(renderNavItem)}
          </div>

          <div className="sidebar-group">
            {!collapsed && <div className="sidebar-group-title">Algo Trading</div>}
            {algoNav.map(renderNavItem)}
          </div>

          <div className="sidebar-group">
            {!collapsed && <div className="sidebar-group-title">Account</div>}
            <NavLink
              to="/algo-trading?tab=risk&broker=1"
              title={collapsed ? 'Broker Connection' : undefined}
              className={() =>
                `sidebar-link ${location.pathname === '/algo-trading' && location.search === '?tab=risk&broker=1' ? 'active' : ''}`
              }
            >
              <NavIcon name="broker" />
              {!collapsed && <span className="sidebar-label">Broker Connection</span>}
            </NavLink>
            <button
              type="button"
              className="sidebar-link sidebar-btn-link"
              title={collapsed ? 'Settings / Password' : undefined}
              onClick={() => setPasswordModalOpen(true)}
            >
              <NavIcon name="settings" />
              {!collapsed && <span className="sidebar-label">Settings</span>}
            </button>
            <button
              type="button"
              className="sidebar-link sidebar-btn-link"
              title={collapsed ? 'Profile' : undefined}
              onClick={() => setProfileOpen(true)}
            >
              <NavIcon name="profile" />
              {!collapsed && <span className="sidebar-label">Profile</span>}
            </button>
          </div>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-status-row" title={`Market: ${stateLabel[state] ?? state}`}>
            <span className={`market-dot ${state.toLowerCase()}`} aria-hidden />
            {!collapsed && (
              <div className="sidebar-status-text">
                <strong>{stateLabel[state] ?? state}</strong>
                <small>
                  {status?.now_ist ? `${formatTime(status.now_ist)} IST` : 'IST'}
                  {alertsConnected ? ' · Live' : ''}
                </small>
              </div>
            )}
          </div>

          <div className="sidebar-status-row" title={`Zerodha Kite: ${zerodhaStatus}`}>
            <span
              className={`market-dot ${zerodhaStatus === 'CONNECTED' ? 'open' : zerodhaStatus === 'CONFIGURED' ? 'pre_open' : 'closed'}`}
              aria-hidden
            />
            {!collapsed && (
              <div className="sidebar-status-text">
                <strong>Zerodha Kite</strong>
                <small>{zerodhaStatus}</small>
              </div>
            )}
          </div>

          {user && (
            <div className="sidebar-account-row">
              {!collapsed && (
                <span className="sidebar-user-id" data-testid="sidebar-user" title={`Signed in as ${user.loginId}`}>
                  {user.loginId}
                </span>
              )}
              <button type="button" className="secondary small" title="Sign out" onClick={logout}>
                {collapsed ? '⎋' : 'Sign out'}
              </button>
            </div>
          )}
        </div>
      </aside>

      <div className="main-workspace">
        <header className="mobile-topbar">
          <button
            type="button"
            className="secondary small"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
          >
            ☰ Menu
          </button>
          <Link to="/" className="brand">
            Market<span>Lens</span>
          </Link>
          <span className="muted small">{stateLabel[state] ?? state}</span>
        </header>

        <ChangePasswordModal open={passwordModalOpen} onClose={() => setPasswordModalOpen(false)} />

        {profileOpen && user && (
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(event) => event.target === event.currentTarget && setProfileOpen(false)}
          >
            <section className="modal profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-modal-title">
              <div className="modal-head">
                <div>
                  <h2 id="profile-modal-title">Account Profile</h2>
                  <p className="muted">Session, feed and broker details for this workstation.</p>
                </div>
                <button className="icon-button" onClick={() => setProfileOpen(false)} aria-label="Close dialog">
                  ×
                </button>
              </div>
              <div className="modal-content stack">
                <div className="profile-hero">
                  <span className="profile-avatar" aria-hidden>{initials}</span>
                  <div>
                    <strong>{user.loginId}</strong>
                    <small>{user.role || 'Analyst'}</small>
                  </div>
                  <span className={`market-dot ${state.toLowerCase()}`} aria-hidden />
                </div>
                <div className="profile-meta">
                  <div>
                    <small>Market state</small>
                    <strong>{stateLabel[state] ?? state}</strong>
                  </div>
                  <div>
                    <small>Data provider</small>
                    <strong>{status?.market_data?.provider ?? 'yfinance'}</strong>
                  </div>
                  <div>
                    <small>Broker</small>
                    <strong>{zerodhaStatus}</strong>
                  </div>
                  <div>
                    <small>Last sign-in</small>
                    <strong>{user.lastLoginAt ? relativeTime(user.lastLoginAt) : 'This session'}</strong>
                  </div>
                </div>
              </div>
              <div className="modal-foot" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setProfileOpen(false);
                    logout();
                  }}
                >
                  Sign out
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    setPasswordModalOpen(true);
                  }}
                >
                  Change password
                </button>
              </div>
            </section>
          </div>
        )}

        {!isHome && <IndiaTickerBar />}

        <main className={`page-shell${isHome ? ' home-page-shell' : ''}`}>
          <Outlet />
        </main>

        <footer className="footer">
          <span>MarketLens · evidence-first Indian equity research &amp; algo workstation</span>
          <span>Not investment advice. Market data may be delayed — check every source label.</span>
          <span>
            Designed &amp; developed by{' '}
            <a href="https://natesh.online" target="_blank" rel="noreferrer">
              natesh.online
            </a>
          </span>
        </footer>
      </div>
    </div>
  );
}
