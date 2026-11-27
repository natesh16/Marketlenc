import { Router } from 'express';
import { asyncHandler } from '../../middleware/errors.js';
import { normalizeSymbol, providerSymbol } from '../../utils/symbols.js';
import { fetchFundamentalAnalysis } from '../pythonClient.js';

const router = Router();

const cache = new Map<string, { at: number; data: Record<string, any> }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

async function getFundamental(rawSymbol: string, refresh = false) {
  const base = normalizeSymbol(rawSymbol);
  const now = Date.now();
  if (!refresh) {
    const hit = cache.get(base);
    if (hit && now - hit.at < CACHE_TTL_MS) {
      return { ...hit.data, api_cache: 'hit' };
    }
  }
  const data = await fetchFundamentalAnalysis(providerSymbol(base), refresh);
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
