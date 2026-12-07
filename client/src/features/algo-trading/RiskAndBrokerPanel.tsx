import GlassSelect from '../../components/GlassSelect';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { BrokerStatusItem, TradingAuditItem, TradingRiskConfig } from './types';

interface RiskAndBrokerPanelProps {
  riskConfig: TradingRiskConfig | null;
  brokers: BrokerStatusItem[];
  audits: TradingAuditItem[];
  onRefresh: () => Promise<void>;
}

export default function RiskAndBrokerPanel({
  riskConfig,
  brokers,
  audits,
  onRefresh,
}: RiskAndBrokerPanelProps) {
  const [form, setForm] = useState({
    maximumCapital: '500000',
    maximumPositionSize: '125000',
    maximumDailyLoss: '15000',
    maximumOpenPositions: '5',
    maximumTradesPerDay: '20',
    maximumStrategyAllocation: '150000',
    riskPerTradePct: '1.5',
    consecutiveLossLimit: '4',
    tradingSessionOnly: false,
  });

  const [selectedBroker, setSelectedBroker] = useState<'ZERODHA_KITE' | 'UPSTOX' | 'ANGEL_ONE'>('ZERODHA_KITE');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [clientId, setClientId] = useState('');
  const [authPhrase, setAuthPhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!riskConfig) return;
    setForm({
      maximumCapital: String(riskConfig.maximumCapital),
      maximumPositionSize: String(riskConfig.maximumPositionSize),
      maximumDailyLoss: String(riskConfig.maximumDailyLoss),
      maximumOpenPositions: String(riskConfig.maximumOpenPositions),
      maximumTradesPerDay: String(riskConfig.maximumTradesPerDay),
      maximumStrategyAllocation: String(riskConfig.maximumStrategyAllocation),
      riskPerTradePct: String(riskConfig.riskPerTradePct),
      consecutiveLossLimit: String(riskConfig.consecutiveLossLimit),
      tradingSessionOnly: Boolean(riskConfig.tradingSessionOnly),
    });
  }, [riskConfig]);

  async function saveRisk(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.patch('/algo-trading/risk', {
        maximumCapital: Number(form.maximumCapital),
        maximumPositionSize: Number(form.maximumPositionSize),
        maximumDailyLoss: Number(form.maximumDailyLoss),
        maximumOpenPositions: Number(form.maximumOpenPositions),
        maximumTradesPerDay: Number(form.maximumTradesPerDay),
        maximumStrategyAllocation: Number(form.maximumStrategyAllocation),
        riskPerTradePct: Number(form.riskPerTradePct),
        consecutiveLossLimit: Number(form.consecutiveLossLimit),
        tradingSessionOnly: form.tradingSessionOnly,
      });
      setNotice('Portfolio risk constraints saved.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save risk config');
    } finally {
      setBusy(false);
    }
  }

  async function toggleKillSwitch(enabled: boolean) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.post('/algo-trading/risk/kill-switch', {
        enabled,
        reason: enabled ? 'Activated from Risk & Kill Switch panel' : 'Operator reset',
      });
      setNotice(enabled ? 'EMERGENCY KILL SWITCH ACTIVATED.' : 'Kill switch cleared.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kill switch update failed');
    } finally {
      setBusy(false);
    }
  }

  async function saveBroker(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api.post<{ message: string }>('/algo-trading/brokers/connect', {
        brokerName: selectedBroker,
        apiKey,
        apiSecret,
        accessToken,
        clientId,
      });
      setApiKey('');
      setApiSecret('');
      setAccessToken('');
      setNotice(res.message);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to store broker credentials');
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(brokerName: string) {
    setBusy(true);
    setError('');
    try {
      await api.del(`/algo-trading/brokers/${brokerName}`);
      setNotice(`Disconnected ${brokerName} and paused live strategies.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleLiveAuth(brokerName: BrokerStatusItem['brokerName'], authorize: boolean) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.post('/algo-trading/brokers/authorize-live', {
        brokerName,
        authorize,
        confirmationPhrase: authorize ? authPhrase : 'REVOKE',
      });
      setAuthPhrase('');
      setNotice(authorize ? `Live trading authorization recorded for ${brokerName}.` : `Revoked live authorization for ${brokerName}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authorization update failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Independent Capital Protection</p>
            <h2>Risk Management &amp; Emergency Kill Switch</h2>
            <p className="muted">
              Evaluated independently of strategy signals. Orders violating any limit are rejected and logged.
            </p>
          </div>
          <button
            type="button"
            className={riskConfig?.killSwitchEnabled ? 'secondary' : 'algo-kill-btn'}
            disabled={busy}
            onClick={() => void toggleKillSwitch(!riskConfig?.killSwitchEnabled)}
          >
            {riskConfig?.killSwitchEnabled ? 'Reset Kill Switch' : 'ACTIVATE KILL SWITCH'}
          </button>
        </div>

        {riskConfig?.killSwitchEnabled && (
          <p className="error">
            KILL SWITCH ACTIVE: All new entry orders are blocked ({riskConfig.killSwitchReason}).
          </p>
        )}

        <form className="stack" onSubmit={saveRisk}>
          <div className="planner-grid">
            <label>
              Max Portfolio Capital (₹)
              <input type="number" value={form.maximumCapital} onChange={(e) => setForm({ ...form, maximumCapital: e.target.value })} />
            </label>
            <label>
              Max Position Size (₹)
              <input type="number" value={form.maximumPositionSize} onChange={(e) => setForm({ ...form, maximumPositionSize: e.target.value })} />
            </label>
            <label>
              Max Daily Loss (₹)
              <input type="number" value={form.maximumDailyLoss} onChange={(e) => setForm({ ...form, maximumDailyLoss: e.target.value })} />
            </label>
            <label>
              Max Strategy Allocation (₹)
              <input type="number" value={form.maximumStrategyAllocation} onChange={(e) => setForm({ ...form, maximumStrategyAllocation: e.target.value })} />
            </label>
            <label>
              Max Open Positions
              <input type="number" value={form.maximumOpenPositions} onChange={(e) => setForm({ ...form, maximumOpenPositions: e.target.value })} />
            </label>
            <label>
              Max Trades / Day
              <input type="number" value={form.maximumTradesPerDay} onChange={(e) => setForm({ ...form, maximumTradesPerDay: e.target.value })} />
            </label>
            <label>
              Risk Per Trade (%)
              <input type="number" step="0.1" value={form.riskPerTradePct} onChange={(e) => setForm({ ...form, riskPerTradePct: e.target.value })} />
            </label>
            <label>
              Consecutive Loss Lockout
              <input type="number" value={form.consecutiveLossLimit} onChange={(e) => setForm({ ...form, consecutiveLossLimit: e.target.value })} />
            </label>
          </div>

          <label className="checkbox">
            <input
              type="checkbox"
              checked={form.tradingSessionOnly}
              onChange={(e) => setForm({ ...form, tradingSessionOnly: e.target.checked })}
            />
            Restrict order execution strictly to active NSE/BSE market hours (09:15–15:30 IST)
          </label>

          {error && <p className="error">{error}</p>}
          {notice && <p className="success">{notice}</p>}

          <div>
            <button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save Risk Limits'}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Live Broker Integration Architecture (Disabled by Default)</p>
            <h2>Indian Broker API Gateways</h2>
            <p className="muted">
              Credentials are AES-256-GCM encrypted at rest and never exposed to the browser. Verify SEBI/NSE/BSE algo compliance before enabling live execution.
            </p>
          </div>
        </div>

        <div className="algo-template-grid">
          {brokers.map((b) => (
            <div key={b.brokerName} className="algo-template-card">
              <div className="algo-tpl-head">
                <strong>{b.displayName}</strong>
                <span className={`algo-status-pill ${b.connectionStatus.toLowerCase()}`}>{b.connectionStatus}</span>
              </div>
              <small className="muted">Auth: {b.authFlow}</small>
              <small className="muted">Orders: {b.supportedOrderTypes.join(', ')} ({b.supportedExchanges.join('/')})</small>
              <p className="warn-inline small">{b.regulatoryNotes}</p>
              <div className="chart-action-btns">
                {b.hasCredentials && (
                  <button type="button" className="secondary small" onClick={() => void disconnect(b.brokerName)}>
                    Disconnect
                  </button>
                )}
                {b.liveTradingAuthorized && (
                  <button type="button" className="secondary small" onClick={() => void handleLiveAuth(b.brokerName, false)}>
                    Revoke Live Auth
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="two-col" style={{ marginTop: 14 }}>
          <form className="stack" onSubmit={saveBroker}>
            <h4>Configure Encrypted Broker Credentials</h4>
            <label>
              Broker
              <GlassSelect value={selectedBroker} onChange={(e) => setSelectedBroker(e.target.value as typeof selectedBroker)}>
                <option value="ZERODHA_KITE">Zerodha Kite Connect</option>
                <option value="UPSTOX">Upstox API v2</option>
                <option value="ANGEL_ONE">Angel One SmartAPI</option>
              </GlassSelect>
            </label>
            <label>
              API Key
              <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} required placeholder="Stored encrypted in backend vault" />
            </label>
            <label>
              API Secret
              <input type="password" value={apiSecret} onChange={(e) => setApiSecret(e.target.value)} required />
            </label>
            <label>
              Access / Session Token (optional)
              <input type="password" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} />
            </label>
            <label>
              Client ID (optional)
              <input value={clientId} onChange={(e) => setClientId(e.target.value)} />
            </label>
            <button type="submit" disabled={busy}>
              Store Encrypted Credentials
            </button>
          </form>

          <div className="stack">
            <h4>Explicit Live Trading Authorization Gate</h4>
            <p className="muted small">
              Live execution remains disabled by default. Type <code>ENABLE LIVE TRADING</code> below only after verifying official broker API credentials, daily session token, and exchange/SEBI regulatory approvals.
            </p>
            <label>
              Confirmation Phrase
              <input
                value={authPhrase}
                onChange={(e) => setAuthPhrase(e.target.value)}
                placeholder="Type ENABLE LIVE TRADING"
              />
            </label>
            <button
              type="button"
              className="secondary"
              disabled={busy || !authPhrase.trim()}
              onClick={() => void handleLiveAuth(selectedBroker, true)}
            >
              Authorize Live Mode for {selectedBroker}
            </button>
          </div>
        </div>
      </section>

      <section className="card">
        <h3>Trading &amp; Risk Audit Trail ({audits.length})</h3>
        {audits.length === 0 ? (
          <p className="muted">No audit events logged yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Category</th>
                  <th>Action</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {audits.slice(0, 30).map((log) => (
                  <tr key={log._id}>
                    <td>{formatDateTime(log.createdAt)}</td>
                    <td>{log.category}</td>
                    <td>{log.action}</td>
                    <td className={log.severity === 'critical' ? 'negative' : ''}>{log.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
