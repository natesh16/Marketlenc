import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../../lib/api';
import { useAuth } from './AuthContext';

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: { pathname?: string; search?: string } } | null)?.from;
  const redirectTarget = from?.pathname ? `${from.pathname}${from.search ?? ''}` : '/';

  const [loginId, setLoginId] = useState('marketlenc@5553');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!loading && user) {
    return <Navigate to={redirectTarget} replace />;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (!loginId.trim() || !password) {
      setError('Please enter both Login ID and Password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(loginId, password);
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the authentication server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-panel">
        <div className="auth-header">
          <div className="brand auth-brand">
            Market<span>Lens</span>
          </div>
          <p className="eyebrow">Secure Workspace Access</p>
          <h1>Sign in to MarketLens</h1>
          <p className="muted">
            Access live NSE/BSE watchlists, fundamental XBRL parsing, AI equity research, and price alerts.
          </p>
        </div>

        <form className="card auth-card" data-testid="login-form" onSubmit={handleSubmit} noValidate>
          {error && (
            <div className="error" role="alert" data-testid="login-error">
              {error}
            </div>
          )}

          <label>
            Login ID
            <input
              type="text"
              name="loginId"
              autoComplete="username"
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              placeholder="marketlenc@5553"
              disabled={submitting}
              required
            />
          </label>

          <label>
            Password
            <div className="password-field">
              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                disabled={submitting}
                required
              />
              <button
                type="button"
                className="secondary small password-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </label>

          <button type="submit" className="auth-submit" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>

          <div className="auth-hint">
            <small className="muted block">
              Need login details or access? Contact{' '}
              <a href="https://natesh.online" target="_blank" rel="noreferrer">
                natesh.online
              </a>
              .
            </small>
            <small className="muted block">
              Credentials are verified against salted <code>scrypt</code> password hashes.
            </small>
          </div>
        </form>
      </div>
    </div>
  );
}
