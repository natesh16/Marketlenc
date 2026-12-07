import { AppError } from '../../middleware/errors.js';

const NIFTY_100: Array<[string, string]> = [
  ['RELIANCE','Reliance Industries Ltd'],['TCS','Tata Consultancy Services Ltd'],['HDFCBANK','HDFC Bank Ltd'],['BHARTIARTL','Bharti Airtel Ltd'],['ICICIBANK','ICICI Bank Ltd'],['INFY','Infosys Ltd'],['SBIN','State Bank of India'],['HINDUNILVR','Hindustan Unilever Ltd'],['ITC','ITC Ltd'],['LT','Larsen & Toubro Ltd'],
  ['KOTAKBANK','Kotak Mahindra Bank Ltd'],['AXISBANK','Axis Bank Ltd'],['BAJFINANCE','Bajaj Finance Ltd'],['HCLTECH','HCL Technologies Ltd'],['MARUTI','Maruti Suzuki India Ltd'],['SUNPHARMA','Sun Pharmaceutical Industries Ltd'],['ASIANPAINT','Asian Paints Ltd'],['NTPC','NTPC Ltd'],['ONGC','Oil & Natural Gas Corporation Ltd'],['TITAN','Titan Company Ltd'],
  ['ULTRACEMCO','UltraTech Cement Ltd'],['WIPRO','Wipro Ltd'],['ADANIENT','Adani Enterprises Ltd'],['ADANIPORTS','Adani Ports & Special Economic Zone Ltd'],['POWERGRID','Power Grid Corporation of India Ltd'],['M&M','Mahindra & Mahindra Ltd'],['TATAMOTORS','Tata Motors Ltd'],['TATASTEEL','Tata Steel Ltd'],['JSWSTEEL','JSW Steel Ltd'],['COALINDIA','Coal India Ltd'],
  ['BAJAJFINSV','Bajaj Finserv Ltd'],['BAJAJ-AUTO','Bajaj Auto Ltd'],['NESTLEIND','Nestle India Ltd'],['TECHM','Tech Mahindra Ltd'],['GRASIM','Grasim Industries Ltd'],['HINDALCO','Hindalco Industries Ltd'],['INDUSINDBK','IndusInd Bank Ltd'],['CIPLA','Cipla Ltd'],['DRREDDY',"Dr. Reddy's Laboratories Ltd"],['APOLLOHOSP','Apollo Hospitals Enterprise Ltd'],
  ['EICHERMOT','Eicher Motors Ltd'],['HEROMOTOCO','Hero MotoCorp Ltd'],['BRITANNIA','Britannia Industries Ltd'],['BPCL','Bharat Petroleum Corporation Ltd'],['IOC','Indian Oil Corporation Ltd'],['TATACONSUM','Tata Consumer Products Ltd'],['DIVISLAB',"Divi's Laboratories Ltd"],['SHRIRAMFIN','Shriram Finance Ltd'],['TRENT','Trent Ltd'],['BEL','Bharat Electronics Ltd'],
  ['HAL','Hindustan Aeronautics Ltd'],['DMART','Avenue Supermarts Ltd'],['SIEMENS','Siemens Ltd'],['ABB','ABB India Ltd'],['DLF','DLF Ltd'],['PIDILITIND','Pidilite Industries Ltd'],['GODREJCP','Godrej Consumer Products Ltd'],['DABUR','Dabur India Ltd'],['MARICO','Marico Ltd'],['COLPAL','Colgate-Palmolive (India) Ltd'],
  ['HAVELLS','Havells India Ltd'],['ICICIGI','ICICI Lombard General Insurance Co Ltd'],['ICICIPRULI','ICICI Prudential Life Insurance Co Ltd'],['SBILIFE','SBI Life Insurance Company Ltd'],['HDFCLIFE','HDFC Life Insurance Company Ltd'],['LICI','Life Insurance Corporation of India'],['CHOLAFIN','Cholamandalam Investment & Finance Co Ltd'],['BANKBARODA','Bank of Baroda'],['PNB','Punjab National Bank'],['CANBK','Canara Bank'],
  ['INDIGO','InterGlobe Aviation Ltd'],['GAIL','GAIL (India) Ltd'],['VEDL','Vedanta Ltd'],['AMBUJACEM','Ambuja Cements Ltd'],['SHREECEM','Shree Cement Ltd'],['TORNTPHARM','Torrent Pharmaceuticals Ltd'],['LUPIN','Lupin Ltd'],['ZYDUSLIFE','Zydus Lifesciences Ltd'],['BOSCHLTD','Bosch Ltd'],['MOTHERSON','Samvardhana Motherson International Ltd'],
  ['TVSMOTOR','TVS Motor Company Ltd'],['TIINDIA','Tube Investments of India Ltd'],['JINDALSTEL','Jindal Steel & Power Ltd'],['ADANIGREEN','Adani Green Energy Ltd'],['ADANIPOWER','Adani Power Ltd'],['ATGL','Adani Total Gas Ltd'],['TATAPOWER','Tata Power Company Ltd'],['RECLTD','REC Ltd'],['PFC','Power Finance Corporation Ltd'],['IRCTC','Indian Railway Catering & Tourism Corp Ltd'],
  ['IRFC','Indian Railway Finance Corporation Ltd'],['VBL','Varun Beverages Ltd'],['UNITDSPR','United Spirits Ltd'],['NAUKRI','Info Edge (India) Ltd'],['ZOMATO','Eternal Ltd'],['JIOFIN','Jio Financial Services Ltd'],['LODHA','Macrotech Developers Ltd'],['CGPOWER','CG Power & Industrial Solutions Ltd'],['POLYCAB','Polycab India Ltd'],['LTIM','LTIMindtree Ltd'],
];

type Candle = { t: string; c: number };
const instrumentCache = new Map<string, { at: number; key: string }>();
const scanCache = new Map<string, { at: number; value: Record<string, unknown> }>();

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const output = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      output[i] = await fn(items[i]);
    }
  }));
  return output;
}

async function getInstrumentKey(symbol: string, token: string) {
  const cached = instrumentCache.get(symbol);
  if (cached && Date.now() - cached.at < 86_400_000) return cached.key;
  const url = new URL('https://api.upstox.com/v2/instruments/search');
  url.search = new URLSearchParams({ query: symbol, exchanges: 'NSE', segments: 'EQ', records: '30' }).toString();
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`instrument lookup HTTP ${response.status}`);
  const body = await response.json() as { data?: Array<Record<string, any>> };
  const match = body.data?.find((row) => row.segment === 'NSE_EQ' && String(row.trading_symbol).toUpperCase() === symbol.toUpperCase());
  if (!match?.instrument_key) throw new Error('NSE instrument not found');
  instrumentCache.set(symbol, { at: Date.now(), key: match.instrument_key });
  return match.instrument_key as string;
}

async function getDailyCandles(key: string, from: string, to: string, token: string): Promise<Candle[]> {
  const url = `https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/days/1/${to}/${from}`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`daily candle request HTTP ${response.status}`);
  const body = await response.json() as { data?: { candles?: unknown[][] } };
  return (body.data?.candles ?? []).map((row) => ({ t: String(row[0] ?? '').slice(0, 10), c: Number(row[4]) }))
    .filter((bar) => bar.t && Number.isFinite(bar.c) && bar.c > 0).sort((a, b) => a.t.localeCompare(b.t));
}

export async function runUpstoxSmaScanner(input: { shortSma: number; longSma: number; lookbackDays: number; maxStocks: number }) {
  const token = process.env.UPSTOX_ACCESS_TOKEN?.trim();
  if (!token) throw new AppError(503, 'upstox_not_configured', 'Set UPSTOX_ACCESS_TOKEN to run the Signals scanner without the processing service');
  const symbols = NIFTY_100.slice(0, input.maxStocks);
  const cacheKey = `${input.shortSma}:${input.longSma}:${input.lookbackDays}:${input.maxStocks}`;
  const cached = scanCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 120_000) return { ...cached.value, cache: 'hit' };

  const today = new Date();
  const from = new Date(today.getTime() - 370 * 86_400_000).toISOString().slice(0, 10);
  const to = today.toISOString().slice(0, 10);
  let failed = 0;
  const signals: Array<Record<string, unknown>> = [];
  await mapLimit(symbols, 8, async ([ticker, company]) => {
    try {
      const key = await getInstrumentKey(ticker, token);
      const bars = await getDailyCandles(key, from, to, token);
      if (bars.length < input.longSma + 2) { failed += 1; return; }
      const closes = bars.map((bar) => bar.c);
      const smaAt = (end: number, size: number) => closes.slice(end - size + 1, end + 1).reduce((sum, close) => sum + close, 0) / size;
      const latest = closes.length - 1;
      const shortValue = smaAt(latest, input.shortSma);
      const longValue = smaAt(latest, input.longSma);
      const previousClose = closes[latest - 1];
      const start = Math.max(input.longSma, closes.length - input.lookbackDays);
      let found: Record<string, unknown> | null = null;
      for (let index = start; index <= latest; index += 1) {
        const prevShort = smaAt(index - 1, input.shortSma);
        const prevLong = smaAt(index - 1, input.longSma);
        const currShort = smaAt(index, input.shortSma);
        const currLong = smaAt(index, input.longSma);
        const bullish = prevShort <= prevLong && currShort > currLong;
        const bearish = prevShort >= prevLong && currShort < currLong;
        if (!bullish && !bearish) continue;
        const crossoverPrice = closes[index];
        found = {
          ticker, company, crossover_type: bullish ? 'BULLISH' : 'BEARISH', crossover_date: bars[index].t,
          close: Number(closes[latest].toFixed(2)), crossover_price: Number(crossoverPrice.toFixed(2)),
          sma_short: Number(shortValue.toFixed(2)), sma_long: Number(longValue.toFixed(2)),
          spread_pct: Number(((shortValue - longValue) / longValue * 100).toFixed(2)),
          day_change_pct: previousClose ? Number(((closes[latest] - previousClose) / previousClose * 100).toFixed(2)) : 0,
          since_crossover_pct: crossoverPrice ? Number(((closes[latest] - crossoverPrice) / crossoverPrice * 100).toFixed(2)) : 0,
          bars_ago: latest - index,
        };
      }
      if (found) signals.push(found);
    } catch {
      failed += 1;
    }
  });
  signals.sort((a, b) => String(b.crossover_date).localeCompare(String(a.crossover_date)) || Math.abs(Number(b.spread_pct)) - Math.abs(Number(a.spread_pct)));
  signals.forEach((row, index) => { row.rank = index + 1; });
  const bullishCount = signals.filter((row) => row.crossover_type === 'BULLISH').length;
  const result = {
    short_sma: input.shortSma, long_sma: input.longSma, lookback_days: input.lookbackDays, max_stocks: input.maxStocks,
    stocks_scanned: symbols.length - failed, failed_symbols: failed, bullish_count: bullishCount,
    bearish_count: signals.length - bullishCount, total_signals: signals.length, signals,
    scanned_at: new Date().toISOString(), provider: 'Upstox Historical Candle API',
    disclaimer: 'Technical SMA crossover screen for research and educational analysis only; not investment advice.',
  };
  scanCache.set(cacheKey, { at: Date.now(), value: result });
  return result;
}
