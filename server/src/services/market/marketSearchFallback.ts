import type { StockSearchResult } from '../pythonClient.js';

const LOCAL_STOCK_DIRECTORY: StockSearchResult[] = [
  { symbol: '^NSEI', name: 'NIFTY 50 Index', exchange: 'NSE', sector: 'Index' },
  { symbol: '^BSESN', name: 'BSE SENSEX Index', exchange: 'BSE', sector: 'Index' },
  { symbol: '^NSEBANK', name: 'NIFTY BANK Index', exchange: 'NSE', sector: 'Index' },
  { symbol: '^CNXIT', name: 'NIFTY IT Index', exchange: 'NSE', sector: 'Index' },
  { symbol: '^INDIAVIX', name: 'India VIX Volatility Index', exchange: 'NSE', sector: 'Index' },
  { symbol: 'RELIANCE', name: 'Reliance Industries Limited', exchange: 'NSE', sector: 'Energy & Telecom' },
  { symbol: 'TCS', name: 'Tata Consultancy Services Limited', exchange: 'NSE', sector: 'Information Technology' },
  { symbol: 'HDFCBANK', name: 'HDFC Bank Limited', exchange: 'NSE', sector: 'Banking & Finance' },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel Limited', exchange: 'NSE', sector: 'Telecom' },
  { symbol: 'ICICIBANK', name: 'ICICI Bank Limited', exchange: 'NSE', sector: 'Banking & Finance' },
  { symbol: 'INFY', name: 'Infosys Limited', exchange: 'NSE', sector: 'Information Technology' },
  { symbol: 'SBIN', name: 'State Bank of India', exchange: 'NSE', sector: 'Banking & Finance' },
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever Limited', exchange: 'NSE', sector: 'Consumer Staples' },
  { symbol: 'ITC', name: 'ITC Limited', exchange: 'NSE', sector: 'Consumer Staples' },
  { symbol: 'LT', name: 'Larsen & Toubro Limited', exchange: 'NSE', sector: 'Infrastructure & Engineering' },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank Limited', exchange: 'NSE', sector: 'Banking & Finance' },
  { symbol: 'AXISBANK', name: 'Axis Bank Limited', exchange: 'NSE', sector: 'Banking & Finance' },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance Limited', exchange: 'NSE', sector: 'Financial Services' },
  { symbol: 'HCLTECH', name: 'HCL Technologies Limited', exchange: 'NSE', sector: 'Information Technology' },
  { symbol: 'MARUTI', name: 'Maruti Suzuki India Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'SUNPHARMA', name: 'Sun Pharmaceutical Industries Limited', exchange: 'NSE', sector: 'Healthcare & Pharma' },
  { symbol: 'ASIANPAINT', name: 'Asian Paints Limited', exchange: 'NSE', sector: 'Materials' },
  { symbol: 'NTPC', name: 'NTPC Limited', exchange: 'NSE', sector: 'Utilities' },
  { symbol: 'ONGC', name: 'Oil and Natural Gas Corporation Limited', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'TITAN', name: 'Titan Company Limited', exchange: 'NSE', sector: 'Consumer Discretionary' },
  { symbol: 'ULTRACEMCO', name: 'UltraTech Cement Limited', exchange: 'NSE', sector: 'Materials' },
  { symbol: 'WIPRO', name: 'Wipro Limited', exchange: 'NSE', sector: 'Information Technology' },
  { symbol: 'ADANIENT', name: 'Adani Enterprises Limited', exchange: 'NSE', sector: 'Conglomerate' },
  { symbol: 'ADANIPORTS', name: 'Adani Ports and Special Economic Zone Limited', exchange: 'NSE', sector: 'Infrastructure' },
  { symbol: 'POWERGRID', name: 'Power Grid Corporation of India Limited', exchange: 'NSE', sector: 'Utilities' },
  { symbol: 'M&M', name: 'Mahindra & Mahindra Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'TATAMOTORS', name: 'Tata Motors Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'TATASTEEL', name: 'Tata Steel Limited', exchange: 'NSE', sector: 'Metals & Mining' },
  { symbol: 'JSWSTEEL', name: 'JSW Steel Limited', exchange: 'NSE', sector: 'Metals & Mining' },
  { symbol: 'COALINDIA', name: 'Coal India Limited', exchange: 'NSE', sector: 'Metals & Mining' },
  { symbol: 'BAJAJFINSV', name: 'Bajaj Finserv Limited', exchange: 'NSE', sector: 'Financial Services' },
  { symbol: 'BAJAJ-AUTO', name: 'Bajaj Auto Limited', exchange: 'NSE', sector: 'Automobiles' },
  { symbol: 'TECHM', name: 'Tech Mahindra Limited', exchange: 'NSE', sector: 'Information Technology' },
  { symbol: 'BEL', name: 'Bharat Electronics Limited', exchange: 'NSE', sector: 'Defence & Aerospace' },
  { symbol: 'HAL', name: 'Hindustan Aeronautics Limited', exchange: 'NSE', sector: 'Defence & Aerospace' },
  { symbol: 'TRENT', name: 'Trent Limited', exchange: 'NSE', sector: 'Retail' },
  { symbol: 'DMART', name: 'Avenue Supermarts Limited', exchange: 'NSE', sector: 'Retail' },
  { symbol: 'ZOMATO', name: 'Eternal Limited (Zomato)', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'ETERNAL', name: 'Eternal Limited (Zomato)', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'SWIGGY', name: 'Swiggy Limited', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'JIOFIN', name: 'Jio Financial Services Limited', exchange: 'NSE', sector: 'Financial Services' },
  { symbol: 'IRFC', name: 'Indian Railway Finance Corporation Limited', exchange: 'NSE', sector: 'Financial Services' },
  { symbol: 'RVNL', name: 'Rail Vikas Nigam Limited', exchange: 'NSE', sector: 'Infrastructure & Railways' },
  { symbol: 'SUZLON', name: 'Suzlon Energy Limited', exchange: 'NSE', sector: 'Renewables' },
  { symbol: 'MAZDOCK', name: 'Mazagon Dock Shipbuilders Limited', exchange: 'NSE', sector: 'Defence & Shipbuilding' },
  { symbol: 'BSE', name: 'BSE Limited', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'CDSL', name: 'Central Depository Services (India) Limited', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'DIXON', name: 'Dixon Technologies (India) Limited', exchange: 'NSE', sector: 'Electronics Manufacturing' },
  { symbol: 'POLYCAB', name: 'Polycab India Limited', exchange: 'NSE', sector: 'Capital Goods' },
];

export function normalizeSearchInput(raw: string): { cleanTerm: string; preferredExchange?: 'NSE' | 'BSE' } {
  let text = (raw ?? '').trim();
  let preferredExchange: 'NSE' | 'BSE' | undefined;
  const up = text.toUpperCase();
  if (up.startsWith('NSE:')) {
    preferredExchange = 'NSE';
    text = text.slice(4).trim();
  } else if (up.startsWith('BSE:') || up.startsWith('BOM:')) {
    preferredExchange = 'BSE';
    text = text.slice(4).trim();
  }
  const upAfter = text.toUpperCase();
  if (upAfter.endsWith('.NS')) {
    preferredExchange ??= 'NSE';
    text = text.slice(0, -3).trim();
  } else if (upAfter.endsWith('.BO')) {
    preferredExchange ??= 'BSE';
    text = text.slice(0, -3).trim();
  }
  return { cleanTerm: text, preferredExchange };
}

function scoreCandidate(
  item: StockSearchResult,
  cleanTerm: string,
  tokens: string[],
  preferredExchange?: 'NSE' | 'BSE',
): number | null {
  const sym = item.symbol.toUpperCase();
  const nameLow = item.name.toLowerCase();
  const sectorLow = (item.sector ?? '').toLowerCase();
  const exch = (item.exchange ?? 'NSE').toUpperCase();
  const upper = cleanTerm.toUpperCase();
  const lower = cleanTerm.toLowerCase();
  const haystack = `${sym.toLowerCase()} ${nameLow} ${sectorLow}`;

  if (tokens.length > 0 && !tokens.every((t) => haystack.includes(t)) && !haystack.includes(lower)) {
    return null;
  }

  let score = 0;
  if (sym === upper) score = 1000;
  else if (sym.startsWith(upper)) score = 800 - Math.min(sym.length, 30);
  else if (nameLow.startsWith(lower)) score = 650;
  else if (sym.includes(upper)) score = 450;
  else if (nameLow.includes(lower)) score = 350;
  else if (tokens.length > 0 && tokens.every((t) => haystack.includes(t))) score = 260;
  else return null;

  if (preferredExchange && exch === preferredExchange) score += 40;
  else if (exch === 'NSE') score += 15;
  return score;
}

async function queryTradingViewSearch(term: string, exchange: 'NSE' | 'BSE'): Promise<StockSearchResult[]> {
  try {
    const url = new URL('https://symbol-search.tradingview.com/symbol_search/v3/');
    url.searchParams.set('text', term);
    url.searchParams.set('hl', '0');
    url.searchParams.set('exchange', exchange);
    url.searchParams.set('lang', 'en');
    url.searchParams.set('domain', 'production');
    const resp = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
        Origin: 'https://www.tradingview.com',
        Referer: 'https://www.tradingview.com/',
      },
      signal: AbortSignal.timeout(3500),
    });
    if (!resp.ok) return [];
    const json = (await resp.json()) as { symbols?: Array<Record<string, unknown>> };
    const out: StockSearchResult[] = [];
    for (const row of json.symbols ?? []) {
      const sym = String(row.symbol ?? '').replace(/<[^>]+>/g, '').trim().toUpperCase();
      const desc = String(row.description ?? sym).replace(/<[^>]+>/g, '').trim();
      const ex = String(row.exchange ?? exchange).trim().toUpperCase();
      if (!sym || (ex !== 'NSE' && ex !== 'BSE')) continue;
      out.push({
        symbol: sym,
        name: desc || sym,
        exchange: ex,
        sector: String(row.type ?? 'Equity'),
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function queryYahooIndiaSearch(term: string): Promise<StockSearchResult[]> {
  try {
    const url = new URL('https://query2.finance.yahoo.com/v1/finance/search');
    url.searchParams.set('q', term);
    url.searchParams.set('quotesCount', '25');
    url.searchParams.set('newsCount', '0');
    url.searchParams.set('region', 'IN');
    url.searchParams.set('lang', 'en-IN');
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'MarketLensResearch/14.0' },
      signal: AbortSignal.timeout(3500),
    });
    if (!resp.ok) return [];
    const json = (await resp.json()) as { quotes?: Array<Record<string, unknown>> };
    const out: StockSearchResult[] = [];
    for (const row of json.quotes ?? []) {
      const rawSym = String(row.symbol ?? '').toUpperCase();
      const isIndex = ['^NSEI', '^BSESN', '^NSEBANK', '^CNXIT', '^INDIAVIX'].includes(rawSym);
      if (!isIndex && !rawSym.endsWith('.NS') && !rawSym.endsWith('.BO')) continue;
      const base = isIndex ? rawSym : rawSym.slice(0, rawSym.lastIndexOf('.'));
      if (!base) continue;
      out.push({
        symbol: base,
        name: String(row.longname ?? row.shortname ?? base),
        exchange: rawSym.endsWith('.BO') || rawSym === '^BSESN' ? 'BSE' : 'NSE',
        sector: String(row.sectorDisp ?? row.industryDisp ?? row.quoteType ?? 'Equity'),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchStocksFallback(query: string, limit = 20): Promise<{ results: StockSearchResult[] }> {
  const { cleanTerm, preferredExchange } = normalizeSearchInput(query);
  if (!cleanTerm) {
    return { results: LOCAL_STOCK_DIRECTORY.slice(5, 20) };
  }
  const tokens = cleanTerm.toLowerCase().split(/\s+/).filter(Boolean);

  const localScored: Array<{ score: number; item: StockSearchResult }> = [];
  for (const item of LOCAL_STOCK_DIRECTORY) {
    const s = scoreCandidate(item, cleanTerm, tokens, preferredExchange);
    if (s !== null) localScored.push({ score: s, item });
  }
  localScored.sort((a, b) => b.score - a.score || a.item.symbol.localeCompare(b.item.symbol));

  const external: StockSearchResult[] = [];
  if (cleanTerm.length >= 2) {
    const [yahooRows, tvNseRows, tvBseRows] = await Promise.all([
      queryYahooIndiaSearch(cleanTerm),
      queryTradingViewSearch(cleanTerm, 'NSE'),
      queryTradingViewSearch(cleanTerm, 'BSE'),
    ]);
    external.push(...yahooRows, ...tvNseRows, ...tvBseRows);
  }

  const bySymbol = new Map<string, StockSearchResult>();
  for (const candidate of [...localScored.map((x) => x.item), ...external]) {
    const sym = candidate.symbol.toUpperCase();
    const exch = (candidate.exchange ?? 'NSE').toUpperCase();
    const prev = bySymbol.get(sym);
    if (prev) {
      if (preferredExchange === 'BSE' && exch === 'BSE' && prev.exchange !== 'BSE') bySymbol.set(sym, candidate);
      else if (preferredExchange !== 'BSE' && exch === 'NSE' && prev.exchange !== 'NSE') bySymbol.set(sym, candidate);
      continue;
    }
    bySymbol.set(sym, candidate);
  }

  const ranked = [...bySymbol.values()]
    .map((item) => ({ score: scoreCandidate(item, cleanTerm, tokens, preferredExchange) ?? 180, item }))
    .sort((a, b) => b.score - a.score || a.item.symbol.localeCompare(b.item.symbol))
    .slice(0, limit)
    .map((x) => x.item);

  return { results: ranked };
}
