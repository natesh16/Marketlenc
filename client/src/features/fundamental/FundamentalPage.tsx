import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import PriceChart from '../../components/PriceChart';
import StatGrid from '../../components/StatGrid';
import StockSearchInput from '../../components/StockSearchInput';
import { useModal } from '../../hooks/useModal';
import { api, apiUrl } from '../../lib/api';
import { changeClass, compactNumber, formatDateTime, money, number, percent, signedPercent } from '../../lib/format';

interface FundamentalPayload {
  symbol: string;
  generated_at_utc?: string;
  formula_version?: string;
  cache?: string;
  company: Record<string, any>;
  scorecard: {
    total_score: number;
    max_score: number;
    assessment: string;
    data_completeness_pct: number;
    categories: Array<{
      category: string;
      weight: number;
      score: number;
      available: boolean;
      reason: string;
    }>;
    disclaimer?: string;
  };
  ratios: {
    growth: Record<string, number | null>;
    profitability: Record<string, number | null>;
    valuation: Record<string, number | null>;
    financial_health: Record<string, number | null>;
    cash_flow: Record<string, number | null>;
  };
  statements: {
    annual_pnl: Array<Record<string, any>>;
    quarterly_results: Array<Record<string, any>>;
  };
  shareholding: Record<string, any>;
  risks: Array<{
    id: string;
    severity: string;
    metric: string;
    period: string;
    reason: string;
  }>;
}

const PIE_COLORS = [
  '#2563eb',
  '#047857',
  '#d97706',
  '#64748b',
  '#7c3aed',
  '#dc2626',
  '#0891b2',
  '#65a30d',
];

function fmtNum(val: number | null | undefined, suffix = ''): string {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return `${Number(val).toFixed(2)}${suffix}`;
}

export interface ShareholdingSlice {
  name: string;
  value: number;
}

function toPct(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Build a non-overlapping shareholding pie.
 *
 * Two data shapes are supported:
 *  - Official NSE/BSE split (`fii_pct`/`dii_pct`/`foreign_direct_investment_pct`
 *    present): Promoters, FII/FPI, FDI, DII, Mutual Funds, Public/Others. Mutual
 *    Funds is a child category inside domestic institutions (DII), so it is
 *    carved out of DII instead of being added on top. FDI is reported separately
 *    from FPI, and the parent "foreign institutions including FDI" total is used
 *    so no foreign holding is dropped.
 *  - Provider summary (Yahoo): Promoters/Insiders, Institutions, Public/Others.
 */
export function buildShareholdingPie(sh: Record<string, any>): { slices: ShareholdingSlice[]; hasOfficialSplit: boolean } {
  const promoters = toPct(sh.promoters_pct);
  const fii = toPct(sh.fii_pct);
  const fdi = toPct(sh.foreign_direct_investment_pct);
  const foreignParent = toPct(sh.foreign_institutions_including_fdi_pct);
  const dii = toPct(sh.dii_pct);
  const mutualFunds = toPct(sh.mutual_funds_pct);
  const providedPublic = toPct(sh.public_pct);

  const hasOfficialSplit = fii > 0 || dii > 0 || fdi > 0 || foreignParent > 0;

  let raw: ShareholdingSlice[];
  if (hasOfficialSplit) {
    // The parent total already contains FPI/FII and FDI. Fall back to the
    // components when a filing only exposes the detail rows.
    const foreignReported = Math.max(foreignParent, fii + fdi);
    const otherForeign = Math.max(0, foreignReported - fii - fdi);
    // DII total already includes mutual funds; carve MF out to avoid double counting.
    const diiExclMf = Math.max(0, dii - mutualFunds);
    const usedBeforePublic = promoters + foreignReported + dii;
    const remainingPublic = Math.max(0, 100 - usedBeforePublic);
    // Prefer an explicit public figure only when it keeps the total from exceeding 100%.
    const publicOthers =
      providedPublic > 0 && usedBeforePublic + providedPublic <= 100.5 ? providedPublic : remainingPublic;

    raw = [
      { name: 'Promoters', value: promoters },
      { name: 'FII / FPI', value: fii },
      { name: 'FDI', value: fdi },
      { name: fii > 0 || fdi > 0 ? 'Other foreign' : 'Foreign institutions', value: otherForeign },
      { name: 'DII', value: diiExclMf },
      { name: 'Mutual Funds', value: Math.min(mutualFunds, dii) },
      { name: 'Public / Others', value: publicOthers },
    ];
  } else {
    raw = [
      { name: 'Promoters / Insiders', value: promoters },
      { name: 'Institutions', value: toPct(sh.institutions_pct) },
      { name: 'Public / Others', value: providedPublic },
    ];
  }

  const slices = raw
    .map((d) => ({ ...d, value: round2(d.value) }))
    .filter((d) => Number.isFinite(d.value) && d.value > 0);

  return { slices, hasOfficialSplit };
}

/**
 * Shareholding pie with labels that only appear when the chart is wide enough.
 * On narrow screens the outside labels were clipped by the card, so the legend
 * and the value chips below carry the same information instead.
 */
function ShareholdingChart({ slices }: { slices: ShareholdingSlice[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const showLabels = width >= 520;

  return (
    <div ref={ref} style={{ width: '100%', height: 270 }}>
      <ResponsiveContainer>
        <PieChart>
          <Pie
            data={slices}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            outerRadius={84}
            isAnimationActive={false}
            label={showLabels ? ({ name, value }) => `${name} (${Number(value).toFixed(1)}%)` : false}
            labelLine={showLabels}
          >
            {slices.map((entry, idx) => (
              <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(val: unknown, name: string) => [`${Number(val).toFixed(2)}%`, name]} />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

function formatStatementCell(column: string, value: unknown): string {
  if (value == null || value === '') return '—';
  if (column === 'period') return String(value);
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  if (column.includes('eps')) return number(numeric, 2);
  if (column.includes('shares')) return compactNumber(numeric);
  return `₹${compactNumber(numeric)}`;
}

export default function FundamentalPage() {
  const { symbol: routeSymbol } = useParams();
  const navigate = useNavigate();
  const [input, setInput] = useState(routeSymbol?.toUpperCase() ?? 'ITC');
  const [data, setData] = useState<FundamentalPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { modal, open, close } = useModal();

  const load = useCallback(async (sym: string, refresh = false) => {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setError('');
    try {
      const payload = await api.get<FundamentalPayload>(
        `/fundamental/${encodeURIComponent(clean)}${refresh ? '?refresh=true' : ''}`,
      );
      setData(payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load fundamental analysis');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const target = routeSymbol?.toUpperCase() ?? '';
    if (target) {
      setInput(target);
      void load(target);
    }
  }, [routeSymbol, load]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const target = input.trim().toUpperCase();
    if (!target) return;
    if (routeSymbol?.toUpperCase() !== target) {
      navigate(`/fundamental/${encodeURIComponent(target)}`);
    } else {
      void load(target);
    }
  }

  const sc = data?.scorecard;
  const ratios = data?.ratios;
  const company = data?.company ?? {};
  const annualPnl = data?.statements?.annual_pnl ?? [];
  const quarters = data?.statements?.quarterly_results ?? [];
  const sh = data?.shareholding ?? {};
  const { slices: shareholdingPie, hasOfficialSplit } = buildShareholdingPie(sh);

  const scoreTone =
    !sc ? 'neutral' : sc.total_score >= 65 ? 'positive' : sc.total_score >= 50 ? 'neutral' : 'negative';

  return (
    <div className="stack">
      <section className="card">
        <p className="eyebrow">Fundamental stock analysis</p>
        <h1>Financials, ratios &amp; scorecard</h1>
        <p className="muted">
          Deterministic ratio engine, 3-year &amp; quarterly financial trends, rule-based 100-point scorecard, and risk
          signals for NSE/BSE equities.
        </p>

        <form className="research-form" onSubmit={submit}>
          <label>
            Stock symbol
            <StockSearchInput
              value={input}
              onChange={setInput}
              onSelect={(item) => {
                setInput(item.symbol);
                navigate(`/fundamental/${encodeURIComponent(item.symbol)}`);
              }}
              placeholder="Search NSE/BSE stock (e.g. ITC, TCS, RELIANCE)"
              required
            />
          </label>
          <button disabled={loading}>{loading ? 'Analyzing…' : 'Analyze fundamentals'}</button>
          {data && (
            <button
              type="button"
              className="secondary"
              disabled={loading}
              onClick={() => void load(data.symbol, true)}
            >
              Refresh data
            </button>
          )}
        </form>
        {error && <p className="error">{error}</p>}
      </section>

      {loading && !data && (
        <section className="card">
          <p className="muted">Fetching financial statements and computing ratios for {routeSymbol || input}…</p>
        </section>
      )}

      {data && sc && ratios && (
        <>
          <section className="card result-header">
            <div>
              <p className="eyebrow">
                {[company.sector, company.industry, company.stock_type].filter(Boolean).join(' · ') || 'NSE / BSE Equity'}
              </p>
              <h1>
                {company.name || data.symbol} <span className="muted">{data.symbol}</span>
              </h1>
              <p className="muted">
                Generated {formatDateTime(data.generated_at_utc)} · Formula {data.formula_version ?? 'v1.0'} · Data
                completeness {sc.data_completeness_pct}%
              </p>
            </div>
            <div className="result-actions">
              <Link className="button secondary" to={`/charts/${encodeURIComponent(data.symbol)}`}>
                Live Chart
              </Link>
              <a className="button secondary" href={apiUrl(`/fundamental/${data.symbol}/export?format=csv`)}>
                Export CSV
              </a>
              <a className="button secondary" href={apiUrl(`/fundamental/${data.symbol}/export?format=json`)}>
                Export JSON
              </a>
            </div>
          </section>

          <StatGrid
            items={[
              {
                label: 'Fundamental Score',
                value: `${sc.total_score} / ${sc.max_score}`,
                hint: sc.assessment,
                className: scoreTone,
              },
              {
                label: 'Latest Price',
                value: money(company.price, company.currency ?? 'INR'),
                hint: signedPercent(company.change_pct),
                className: changeClass(company.change_pct),
              },
              { label: 'Market Cap', value: money(company.market_cap, company.currency ?? 'INR') },
              { label: 'P/E Ratio', value: fmtNum(ratios.valuation.pe), hint: ratios.valuation.industry_pe ? `Ind P/E ${fmtNum(ratios.valuation.industry_pe)}` : undefined },
              { label: 'ROE %', value: percent(ratios.profitability.roe_pct) },
              { label: 'ROCE %', value: percent(ratios.profitability.roce_pct) },
              { label: 'Debt / Equity', value: fmtNum(ratios.financial_health.debt_to_equity) },
              { label: 'Free Cash Flow', value: money(ratios.cash_flow.free_cash_flow, company.currency ?? 'INR') },
            ]}
          />

          <PriceChart
            key={data.symbol}
            symbol={data.symbol}
            title={`${data.symbol} Price Action (Candlesticks)`}
            height={320}
            defaultRange="6mo"
            defaultInterval="1d"
            defaultEngine="ohlcv"
          />

          <div className="two-col">
            <section className="card">
              <div className="section-head">
                <div>
                  <h2>Fundamental Scorecard</h2>
                  <p className="muted">Rule-based, explainable scoring across 7 dimensions ({sc.assessment}).</p>
                </div>
                <span className={`health-pill ${sc.total_score >= 65 ? 'good' : 'warn'}`}>
                  {sc.total_score}/100
                </span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Score</th>
                      <th>Explanation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sc.categories.map((cat) => (
                      <tr key={cat.category} className={cat.available ? '' : 'muted-row'}>
                        <td><strong>{cat.category}</strong></td>
                        <td>{cat.score} / {cat.weight}</td>
                        <td>{cat.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {sc.disclaimer && <p className="disclaimer">{sc.disclaimer}</p>}
            </section>

            <section className="card">
              <h2>Risk Assessment</h2>
              <p className="muted">Automated warning signals backed by observed financial metrics.</p>
              {data.risks.length === 0 ? (
                <p className="success">No major fundamental risk flags triggered from available metrics.</p>
              ) : (
                <ul className="event-list detailed">
                  {data.risks.map((risk) => (
                    <li key={risk.id}>
                      <span
                        className={`severity ${
                          risk.severity.includes('Critical') || risk.severity.includes('High') ? 'critical' : 'warning'
                        }`}
                      />
                      <div>
                        <strong>{risk.severity} · {risk.metric}</strong>
                        <p>{risk.reason}</p>
                        <small className="muted">Period: {risk.period}</small>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="two-col">
            <section className="card">
              <h2>3-Year Annual Performance</h2>
              <p className="muted">Revenue vs. Net Income across recent annual periods.</p>
              {annualPnl.length === 0 ? (
                <p className="muted">Annual P&amp;L history unavailable.</p>
              ) : (
                <div style={{ width: '100%', height: 270 }}>
                  <ResponsiveContainer>
                    <BarChart data={annualPnl}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 11 }} width={76} tickFormatter={(val) => compactNumber(val)} />
                      <Tooltip formatter={(val: unknown) => [`₹${compactNumber(val)}`, undefined]} />
                      <Legend />
                      <Bar dataKey="revenue" name="Revenue" fill="#2563eb" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="net_income" name="Net Income" fill="#047857" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="card">
              <h2>Quarterly Revenue &amp; Profit Trend</h2>
              <p className="muted">Recent quarterly trajectory.</p>
              {quarters.length === 0 ? (
                <p className="muted">Quarterly performance history unavailable.</p>
              ) : (
                <div style={{ width: '100%', height: 270 }}>
                  <ResponsiveContainer>
                    <LineChart data={quarters}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} width={76} tickFormatter={(val) => compactNumber(val)} />
                      <Tooltip formatter={(val: unknown) => [`₹${compactNumber(val)}`, undefined]} />
                      <Legend />
                      <Line type="monotone" dataKey="revenue" name="Revenue" stroke="#2563eb" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="net_income" name="Net Income" stroke="#047857" strokeWidth={2} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          <div className="two-col">
            <section className="card">
              <h2>Financial Ratios</h2>
              <DataTable
                rows={[
                  { group: 'Growth', ratio: 'Revenue Growth (YoY)', value: percent(ratios.growth.revenue_growth_yoy_pct) },
                  { group: 'Growth', ratio: 'Net Profit Growth (YoY)', value: percent(ratios.growth.net_profit_growth_yoy_pct) },
                  { group: 'Growth', ratio: 'Quarterly Revenue Growth', value: percent(ratios.growth.quarterly_revenue_growth_pct) },
                  { group: 'Growth', ratio: 'EPS Growth (YoY)', value: percent(ratios.growth.eps_growth_yoy_pct) },
                  { group: 'Profitability', ratio: 'Operating Margin', value: percent(ratios.profitability.operating_margin_pct) },
                  { group: 'Profitability', ratio: 'Net Profit Margin', value: percent(ratios.profitability.net_profit_margin_pct) },
                  { group: 'Profitability', ratio: 'ROE / ROCE / ROA', value: `${percent(ratios.profitability.roe_pct)} / ${percent(ratios.profitability.roce_pct)} / ${percent(ratios.profitability.roa_pct)}` },
                  { group: 'Valuation', ratio: 'P/E / P/B', value: `${fmtNum(ratios.valuation.pe)} / ${fmtNum(ratios.valuation.pb)}` },
                  { group: 'Valuation', ratio: 'Earnings Yield / Div Yield', value: `${percent(ratios.valuation.earnings_yield_pct)} / ${percent(ratios.valuation.dividend_yield_pct)}` },
                  { group: 'Health', ratio: 'Debt-to-Equity', value: fmtNum(ratios.financial_health.debt_to_equity) },
                  { group: 'Health', ratio: 'Total Debt / Net Debt', value: `${money(ratios.financial_health.total_debt)} / ${money(ratios.financial_health.net_debt)}` },
                  { group: 'Cash Flow', ratio: 'Operating Cash Flow', value: money(ratios.cash_flow.operating_cash_flow) },
                  { group: 'Cash Flow', ratio: 'OCF / Net Profit', value: fmtNum(ratios.cash_flow.ocf_to_net_profit, 'x') },
                ]}
                onOpen={open}
              />
            </section>

            <section className="card">
              <h2>Shareholding Distribution</h2>
              <p className="muted">Source: {sh.source ?? 'Provider data'}</p>
              {shareholdingPie.length === 0 ? (
                <p className="muted">Shareholding breakdown unavailable for this ticker.</p>
              ) : (
                <>
                  <ShareholdingChart slices={shareholdingPie} />
                  <div className="toast-details" style={{ marginTop: 10 }}>
                    {shareholdingPie.map((item) => (
                      <span key={item.name} className="toast-detail">
                        <span className="toast-detail-label">{item.name}:</span> {item.value.toFixed(2)}%
                      </span>
                    ))}
                    {sh.institutions_count != null && (
                      <span className="toast-detail">
                        <span className="toast-detail-label">Institutions:</span> {sh.institutions_count}
                      </span>
                    )}
                  </div>
                  {!hasOfficialSplit && (
                    <p className="muted small" style={{ marginTop: 8 }}>
                      Detailed FII/DII split is not provided by Yahoo Finance; summary reflects Insiders, Institutions, and derived Public/Other holding.
                    </p>
                  )}
                </>
              )}
            </section>
          </div>

          <section className="card">
            <h2>3-Year Annual Financial Summary</h2>
            <DataTable
              rows={annualPnl}
              formatCell={formatStatementCell}
              onOpen={open}
              empty="No annual statement rows available."
            />
          </section>

          <section className="card">
            <h2>Quarterly Financial Performance</h2>
            <DataTable
              rows={quarters}
              formatCell={formatStatementCell}
              onOpen={open}
              empty="No quarterly statement rows available."
            />
          </section>
        </>
      )}

      <Modal data={modal} onClose={close} />
    </div>
  );
}
