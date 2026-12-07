import { Router } from 'express';
import { AppError, asyncHandler } from '../../middleware/errors.js';
import { normalizeSymbol, providerSymbol } from '../../utils/symbols.js';
import { fetchFundamentalAnalysis } from '../pythonClient.js';

const router = Router();

const cache = new Map<string, { at: number; data: Record<string, any> }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

async function getUpstoxMarketDetails(symbol: string) {
  const token = process.env.UPSTOX_ACCESS_TOKEN?.trim();
  if (!token) throw new AppError(503, 'upstox_not_configured', 'Set UPSTOX_ACCESS_TOKEN to load market details from Upstox');
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  const searchUrl = new URL('https://api.upstox.com/v2/instruments/search');
  searchUrl.search = new URLSearchParams({ query: symbol, exchanges: 'NSE', segments: 'EQ', records: '30' }).toString();
  const search = await fetch(searchUrl, { headers, signal: AbortSignal.timeout(12_000) });
  if (!search.ok) throw new AppError(502, 'upstox_error', `Upstox instrument lookup returned HTTP ${search.status}`);
  const searchBody = await search.json() as { data?: Array<Record<string, any>> };
  const instrument = (searchBody.data ?? []).find((row) =>
    String(row.trading_symbol ?? '').toUpperCase() === symbol && row.segment === 'NSE_EQ');
  if (!instrument?.instrument_key || !instrument.isin) throw new AppError(404, 'upstox_instrument_not_found', `Upstox has no NSE equity/ISIN listing for ${symbol}`);

  const api = async (path: string, query: Record<string, string> = {}) => {
    const url = new URL(`https://api.upstox.com/v2/${path}`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error(`Upstox ${path} returned HTTP ${response.status}`);
    return response.json() as Promise<{ data?: any }>;
  };
  const quoteUrl = new URL('https://api.upstox.com/v2/market-quote/quotes');
  quoteUrl.searchParams.set('instrument_key', instrument.instrument_key);
  const [quoteResult, profileResult, annualResult, quarterlyResult, balanceResult, cashResult, ratiosResult, holdersResult, actionsResult, competitorsResult] = await Promise.allSettled([
    api(`market-quote/quotes?${quoteUrl.searchParams.toString()}`),
    api(`fundamentals/${instrument.isin}/profile`),
    api(`fundamentals/${instrument.isin}/income-statement`, { type: 'consolidated', time_period: 'yearly', fs: 'true' }),
    api(`fundamentals/${instrument.isin}/income-statement`, { type: 'consolidated', time_period: 'quarterly' }),
    api(`fundamentals/${instrument.isin}/balance-sheet`, { type: 'consolidated', fs: 'true' }),
    api(`fundamentals/${instrument.isin}/cash-flow`, { type: 'consolidated', fs: 'true' }),
    api(`fundamentals/${instrument.isin}/key-ratios`),
    api(`fundamentals/${instrument.isin}/share-holdings`),
    api(`fundamentals/${instrument.isin}/corporate-actions`),
    api(`fundamentals/${instrument.instrument_key}/competitors`),
  ]);
  if (quoteResult.status !== 'fulfilled') throw new AppError(502, 'upstox_error', 'Upstox quote request failed');
  const quoteBody = quoteResult.value as { data?: Record<string, Record<string, any>> };
  const quote = Object.values(quoteBody.data ?? {}).find((item) => item.instrument_token === instrument.instrument_key);
  if (!quote) throw new AppError(502, 'upstox_quote_missing', `Upstox returned no quote for ${symbol}`);
  const ohlc = quote.ohlc ?? {};
  const price = Number(quote.last_price);
  const previousClose = Number(ohlc.close);
  const valueOf = (result: PromiseSettledResult<{ data?: any }>) => result.status === 'fulfilled' ? result.value.data : undefined;
  const profile = valueOf(profileResult) ?? {};
  const annualData = valueOf(annualResult) ?? {};
  const quarterlyData = valueOf(quarterlyResult) ?? {};
  const balanceData = valueOf(balanceResult) ?? {};
  const cashData = valueOf(cashResult) ?? {};
  const actionRows: any[] = valueOf(actionsResult) ?? [];
  const competitorRows: any[] = valueOf(competitorsResult) ?? [];
  const ratioRows: Array<{ name: string; company_value?: string; sector_value?: string }> = valueOf(ratiosResult) ?? [];
  const ratioValue = (name: string) => {
    const raw = ratioRows.find((row) => row.name.toLowerCase() === name.toLowerCase())?.company_value;
    const parsed = Number(String(raw ?? '').replace(/[%x,]/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  };
  const sectorValue = (name: string) => {
    const raw = ratioRows.find((row) => row.name.toLowerCase() === name.toLowerCase())?.sector_value;
    const parsed = Number(String(raw ?? '').replace(/[%x,]/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  };
  const series = (rows: any[], category: string) => rows.find((row) => row.category === category)?.history ?? [];
  const toRupees = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) * 10_000_000 : null;
  const revAnnual = series(annualData.income_statement ?? [], 'revenue');
  const opAnnual = series(annualData.income_statement ?? [], 'operating_profit');
  const profitAnnual = series(annualData.income_statement ?? [], 'net_profit');
  const epsStatement = annualData.full_statement?.find((row: any) => /eps\s*-\s*basic/i.test(row.particular))?.history ?? [];
  const statementRowsByPeriod = (rows: any[], monetary: boolean) => {
    const out = new Map<string, Record<string, unknown>>();
    for (const row of rows ?? []) {
      const key = String(row.particular ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      for (const item of row.history ?? []) {
        const record = out.get(item.period) ?? {};
        record[key] = monetary ? toRupees(item.value) : item.value;
        out.set(item.period, record);
      }
    }
    return out;
  };
  const annualStatementRows = statementRowsByPeriod(annualData.full_statement, true);
  const annualPnl = revAnnual.map((row: any) => ({
    period: row.period, revenue: toRupees(row.value),
    operating_income: toRupees(opAnnual.find((item: any) => item.period === row.period)?.value),
    net_income: toRupees(profitAnnual.find((item: any) => item.period === row.period)?.value),
    eps: epsStatement.find((item: any) => item.period === row.period)?.value ?? null,
    ...(annualStatementRows.get(row.period) ?? {}),
  }));
  const revQuarterly = series(quarterlyData.income_statement ?? [], 'revenue');
  const profitQuarterly = series(quarterlyData.income_statement ?? [], 'net_profit');
  const quarterlyResults = revQuarterly.map((row: any) => ({
    period: row.period, revenue: toRupees(row.value),
    net_income: toRupees(profitQuarterly.find((item: any) => item.period === row.period)?.value),
  }));
  const balanceHistory = balanceData.history ?? [];
  const balanceStatementRows = statementRowsByPeriod(balanceData.full_statement, true);
  const annualBalance = balanceHistory.map((row: any) => ({
    period: row.period, total_assets: toRupees(row.total_asset), total_liabilities: toRupees(row.total_liability),
    ...(balanceStatementRows.get(row.period) ?? {}),
  }));
  const cashOperating = series(cashData.cash_flow ?? [], 'operating');
  const cashStatementRows = statementRowsByPeriod(cashData.full_statement, true);
  const cashFlowStatements = cashOperating.map((row: any) => ({ period: row.period, operating_cash_flow: toRupees(row.value), ...(cashStatementRows.get(row.period) ?? {}) }));
  const latestRevenue = Number(revAnnual[0]?.value);
  const previousRevenue = Number(revAnnual[1]?.value);
  const latestProfit = Number(profitAnnual[0]?.value);
  const previousProfit = Number(profitAnnual[1]?.value);
  const revenueGrowth = Number.isFinite(latestRevenue) && Number.isFinite(previousRevenue) && previousRevenue !== 0 ? (latestRevenue - previousRevenue) / Math.abs(previousRevenue) * 100 : null;
  const profitGrowth = Number.isFinite(latestProfit) && Number.isFinite(previousProfit) && previousProfit !== 0 ? (latestProfit - previousProfit) / Math.abs(previousProfit) * 100 : null;
  const pe = ratioValue('P/E');
  const pb = ratioValue('P/B');
  const roe = ratioValue('ROE');
  const roce = ratioValue('ROCE');
  const roa = ratioValue('ROA');
  const operatingCashFlow = toRupees(cashOperating[0]?.value);
  const latestEps = Number(epsStatement.find((item: any) => item.period === revAnnual[0]?.period)?.value);
  const latestProfitCrore = Number(profitAnnual[0]?.value);
  const sharesOutstanding = Number.isFinite(latestProfitCrore) && Number.isFinite(latestEps) && latestEps !== 0
    ? Math.abs(latestProfitCrore * 10_000_000 / latestEps) : null;
  const latestBalance = balanceHistory[0];
  const netWorth = latestBalance && Number.isFinite(Number(latestBalance.total_asset)) && Number.isFinite(Number(latestBalance.total_liability))
    ? toRupees(Number(latestBalance.total_asset) - Number(latestBalance.total_liability)) : null;
  const bookValuePerShare = netWorth != null && sharesOutstanding ? netWorth / sharesOutstanding : null;
  const marketCap = Number.isFinite(price) && sharesOutstanding ? price * sharesOutstanding : null;
  const latestPeriod = String(latestBalance?.period ?? '');
  const statementItem = (rows: any[], pattern: RegExp, period: string) => {
    const line = (rows ?? []).find((row) => pattern.test(String(row.particular ?? '')));
    const item = (line?.history ?? []).find((row: any) => row.period === period);
    return item ? Number(item.value) : null;
  };
  const totalDebtCrore = statementItem(balanceData.full_statement, /total borrowings|total debt/i, latestPeriod);
  const shortDebtCrore = statementItem(balanceData.full_statement, /short.?term borrowings|current borrowings/i, latestPeriod);
  const longDebtCrore = statementItem(balanceData.full_statement, /long.?term borrowings|non.?current borrowings/i, latestPeriod);
  const debtCrore = totalDebtCrore ?? (shortDebtCrore != null || longDebtCrore != null ? (shortDebtCrore ?? 0) + (longDebtCrore ?? 0) : null);
  const totalDebt = debtCrore == null ? null : toRupees(debtCrore);
  const debtToEquity = totalDebt != null && netWorth ? totalDebt / netWorth : ratioValue('Debt/Equity');
  const capexCrore = statementItem(cashData.full_statement, /capital expenditure|purchase of (property|fixed) assets|purchase of property, plant/i, String(cashOperating[0]?.period ?? ''));
  const freeCashFlow = operatingCashFlow != null && capexCrore != null
    ? operatingCashFlow - Math.abs(toRupees(capexCrore) ?? 0) : null;
  const holderRows: any[] = valueOf(holdersResult) ?? [];
  const latestHolding = (key: string) => Number(holderRows.find((row) => row.category === key)?.history?.[0]?.value) || null;
  const category = (name: string, value: number | null, weight: number, predicate?: (n: number) => boolean) => ({
    category: name, weight, score: value == null ? 0 : predicate?.(value) === false ? 0 : weight,
    available: value != null, reason: value == null ? `${name} unavailable from Upstox.` : `${name}: ${value.toFixed(2)}.`,
  });
  const categories = [category('Revenue Growth', revenueGrowth, 20, (n) => n >= 0), category('Profit Growth', profitGrowth, 20, (n) => n >= 0), category('Return on Equity', roe, 20, (n) => n >= 12), category('Return on Capital', roce, 15, (n) => n >= 12), category('Operating Cash Flow', operatingCashFlow, 15, (n) => n >= 0), category('Valuation', pe, 10, (n) => n > 0)];
  const availableWeight = categories.filter((item) => item.available).reduce((sum, item) => sum + item.weight, 0);
  const score = categories.reduce((sum, item) => sum + item.score, 0);
  const risks = [
    ...(revenueGrowth != null && revenueGrowth < 0 ? [{ id: 'declining_revenue', severity: 'Moderate Risk', metric: `${revenueGrowth.toFixed(1)}%`, period: String(revAnnual[0]?.period ?? 'Latest annual'), reason: 'Annual revenue declined year over year.' }] : []),
    ...(profitGrowth != null && profitGrowth < 0 ? [{ id: 'declining_profit', severity: 'Moderate Risk', metric: `${profitGrowth.toFixed(1)}%`, period: String(profitAnnual[0]?.period ?? 'Latest annual'), reason: 'Annual net profit declined year over year.' }] : []),
    ...(operatingCashFlow != null && operatingCashFlow < 0 ? [{ id: 'negative_ocf', severity: 'High Risk', metric: String(operatingCashFlow), period: String(cashOperating[0]?.period ?? 'Latest annual'), reason: 'Operating cash flow is negative.' }] : []),
    ...(roe != null && roe < 10 ? [{ id: 'low_roe', severity: 'Moderate Risk', metric: `${roe.toFixed(1)}%`, period: 'Latest reported', reason: 'Return on equity is below 10%.' }] : []),
    ...(roce != null && roce < 10 ? [{ id: 'low_roce', severity: 'Moderate Risk', metric: `${roce.toFixed(1)}%`, period: 'Latest reported', reason: 'Return on capital employed is below 10%.' }] : []),
  ];
  return {
    symbol, generated_at_utc: new Date().toISOString(), formula_version: 'upstox-fundamentals-v1',
    company: {
      name: instrument.name || instrument.short_name || symbol, sector: profile.sector, currency: 'INR',
      description: profile.company_profile ?? null,
      sector_market_cap_inr: profile.sector_market_cap_inr ?? null,
      sector_market_cap_usd: profile.sector_market_cap_usd ?? null,
      price: Number.isFinite(price) ? price : null,
      previous_close: Number.isFinite(previousClose) ? previousClose : null,
      change_pct: Number.isFinite(price) && Number.isFinite(previousClose) && previousClose !== 0
        ? ((price - previousClose) / previousClose) * 100 : null,
      day_open: ohlc.open ?? null, day_high: ohlc.high ?? null, day_low: ohlc.low ?? null,
      volume: quote.volume ?? null, market_data_provider: 'Upstox API', eps: annualPnl[0]?.eps ?? null,
      eps_source: latestEps ? 'Reported basic EPS (Upstox)' : null,
      market_cap: marketCap, market_cap_source: sharesOutstanding ? 'Current price × shares estimated from reported net profit / basic EPS' : null,
      net_worth: netWorth, net_worth_source: netWorth != null ? `Total assets less total liabilities (${latestPeriod})` : null,
      shares_outstanding: sharesOutstanding, shares_outstanding_source: sharesOutstanding ? 'Reported net profit / basic EPS' : null,
      book_value_per_share: bookValuePerShare,
      book_value_source: bookValuePerShare != null ? 'Net worth / shares estimated from reported EPS' : null,
      debt_to_equity_source: debtToEquity != null ? (debtCrore != null ? 'Upstox reported borrowings / net worth' : 'Upstox reported ratio') : null,
      free_cash_flow_source: freeCashFlow != null ? 'Operating cash flow less reported capital expenditure' : null,
    },
    scorecard: { total_score: score, max_score: 100, assessment: 'Upstox fundamentals screening', data_completeness_pct: availableWeight, categories, disclaimer: 'Fallback score uses available Upstox growth, profitability, cash-flow and valuation data. It is a screening indicator, not investment advice.' },
    ratios: {
      growth: { revenue_growth_yoy_pct: revenueGrowth, net_profit_growth_yoy_pct: profitGrowth },
      profitability: { roe_pct: roe, roce_pct: roce, roa_pct: roa, operating_margin_pct: Number.isFinite(latestRevenue) && latestRevenue ? Number(opAnnual[0]?.value) / latestRevenue * 100 : null, net_profit_margin_pct: Number.isFinite(latestRevenue) && latestRevenue ? latestProfit / latestRevenue * 100 : null },
      valuation: { pe, pb, industry_pe: sectorValue('P/E'), ev_to_ebitda: ratioValue('EV/EBITDA'), earnings_yield_pct: pe && pe > 0 ? 100 / pe : null },
      financial_health: { debt_to_equity: debtToEquity, total_debt: totalDebt },
      cash_flow: { operating_cash_flow: operatingCashFlow, free_cash_flow: freeCashFlow, ocf_to_net_profit: operatingCashFlow != null && latestProfit ? (cashOperating[0].value / latestProfit) : null },
    },
    statements: { annual_pnl: annualPnl, annual_balance_sheet: annualBalance, quarterly_results: quarterlyResults },
    cash_flow_statements: cashFlowStatements,
    shareholding: {
      promoters_pct: latestHolding('promoters'), fii_pct: latestHolding('fii'), dii_pct: latestHolding('other_dii'),
      mutual_funds_pct: latestHolding('mutual_funds'), public_pct: latestHolding('retail_and_other'),
      source: 'Upstox Company Fundamentals API',
    },
    corporate_actions: actionRows.map((action) => ({
      type: action.name, date: action.expiry_date, amount: action.amount ?? null, ratio: action.ratio ?? null,
      details: (action.event_details ?? []).map((item: any) => `${item.name}: ${item.value}`).join(' · '),
    })),
    competitors: competitorRows.map((item) => ({
      instrument_key: item.instrument_key, isin: String(item.instrument_key ?? '').split('|')[1] ?? null,
      sector: item.sector, description: item.company_profile,
      sector_market_cap_inr: item.sector_market_cap_inr?.formatted ?? null,
    })),
    provider_resources: {
      profile: profileResult.status === 'fulfilled', annual_income_statement: annualResult.status === 'fulfilled',
      quarterly_income_statement: quarterlyResult.status === 'fulfilled', balance_sheet: balanceResult.status === 'fulfilled',
      cash_flow: cashResult.status === 'fulfilled', key_ratios: ratiosResult.status === 'fulfilled',
      share_holdings: holdersResult.status === 'fulfilled', corporate_actions: actionsResult.status === 'fulfilled',
      competitors: competitorsResult.status === 'fulfilled', market_quote: true,
    },
    risks, data_quality: {
      primary_market_source: 'Upstox Full Market Quotes API', financial_statement_source: 'Upstox Company Fundamentals API',
      financial_data_units: 'INR (Upstox statement values converted from crore)',
    },
  };
}

async function getFundamental(rawSymbol: string, refresh = false) {
  const base = normalizeSymbol(rawSymbol);
  const now = Date.now();
  if (!refresh) {
    const hit = cache.get(base);
    if (hit && now - hit.at < CACHE_TTL_MS) {
      return { ...hit.data, api_cache: 'hit' };
    }
  }
  let data: Record<string, any>;
  try {
    data = await getUpstoxMarketDetails(base);
  } catch (error) {
    try {
      data = await fetchFundamentalAnalysis(providerSymbol(base), refresh);
    } catch (pythonError) {
      const upstoxConfigured = Boolean(process.env.UPSTOX_ACCESS_TOKEN?.trim());
      if (upstoxConfigured && error instanceof AppError && error.code !== 'upstox_not_configured') throw error;
      throw pythonError;
    }
  }
  cache.set(base, { at: now, data });
  return { ...data, api_cache: 'miss' };
}

function toCsv(data: Record<string, any>): string {
  const rows: string[][] = [['Section', 'Metric', 'Value', 'Notes']];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  const sc = data.scorecard ?? {};
  rows.push(['Scorecard', 'Total Score', `${sc.total_score ?? ''}/${sc.max_score ?? 100}`, sc.assessment ?? '']);
  rows.push(['Scorecard', 'Data Completeness', `${sc.data_completeness_pct ?? ''}%`, '']);
  for (const cat of sc.categories ?? []) {
    rows.push(['Scorecard Category', cat.category, `${cat.score}/${cat.weight}`, cat.reason]);
  }

  const ratios = data.ratios ?? {};
  for (const [group, metrics] of Object.entries(ratios)) {
    for (const [key, val] of Object.entries((metrics ?? {}) as Record<string, unknown>)) {
      rows.push([`Ratio:${group}`, key, String(val ?? ''), '']);
    }
  }

  for (const risk of data.risks ?? []) {
    rows.push(['Risk', `${risk.severity}: ${risk.id}`, risk.metric, `${risk.period} - ${risk.reason}`]);
  }

  return rows.map((row) => row.map(esc).join(',')).join('\n');
}

router.get(
  '/:symbol',
  asyncHandler(async (req, res) => {
    const refresh = req.query.refresh === 'true';
    const data = await getFundamental(req.params.symbol, refresh);
    res.json(data);
  }),
);

router.get(
  '/:symbol/export',
  asyncHandler(async (req, res) => {
    const base = normalizeSymbol(req.params.symbol);
    const format = String(req.query.format ?? 'json').toLowerCase();
    const data = await getFundamental(base, false);
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="MarketLens_${base}_fundamentals.csv"`);
      return res.send(toCsv(data));
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="MarketLens_${base}_fundamentals.json"`);
    return res.send(JSON.stringify(data, null, 2));
  }),
);

export default router;
