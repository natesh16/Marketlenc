import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errors.js';
import { Filing } from '../../models/Filing.js';
import { ResearchRun } from '../../models/ResearchRun.js';
import { normalizeSymbol } from '../../utils/symbols.js';
import { logger } from '../../utils/logger.js';
import { readExtracted, reportingPeriod } from '../filings/filingRepository.js';
import { eventBus } from '../events.js';
import { researchQueue } from './researchQueue.js';

export const RUN_STEPS = [
  { key: 'queued', label: 'Queued' },
  { key: 'evidence', label: 'Assembling filing evidence' },
  { key: 'agents', label: 'Running five research agents' },
  { key: 'persist', label: 'Persisting research result' },
  { key: 'completed', label: 'Completed' },
];

const MAX_EVIDENCE_BYTES = Number(process.env.MAX_EVIDENCE_BYTES || 1_500_000);

function compactShareholding(extracted: unknown) {
  const data = (extracted ?? {}) as Record<string, unknown>;
  return {
    promoters_pct: data.promoters_pct ?? null,
    dii_pct: data.dii_pct ?? null,
    fii_pct: data.fii_pct ?? null,
    mutual_funds_pct: data.mutual_funds_pct ?? null,
    insurance_companies_pct: data.insurance_companies_pct ?? null,
    foreign_institutions_including_fdi_pct: data.foreign_institutions_including_fdi_pct ?? null,
    foreign_direct_investment_pct: data.foreign_direct_investment_pct ?? null,
    fpi_category_i_pct: data.fpi_category_i_pct ?? null,
    fpi_category_ii_pct: data.fpi_category_ii_pct ?? null,
    categories: data.categories ?? null,
    dii_components: data.dii_components ?? null,
    rows: Array.isArray(data.rows) ? data.rows.slice(0, 60) : null,
  };
}

function compactFinancial(extracted: unknown) {
  const documents = Array.isArray(extracted) ? extracted : [extracted];
  const primary = (documents[0] ?? {}) as Record<string, unknown>;
  const periods = Array.isArray(primary.periods) ? (primary.periods as Array<Record<string, unknown>>) : [];
  return {
    source_file: primary.source_file ?? null,
    parser_version: primary.parser_version ?? null,
    facts_count: primary.facts_count ?? null,
    mapped_facts_count: primary.mapped_facts_count ?? null,
    unmapped_facts_count: primary.unmapped_facts_count ?? null,
    source_hash_sha256: primary.source_hash_sha256 ?? null,
    documents_count: documents.length,
    periods: periods.slice(0, 6).map((period) => {
      const metrics = (period.metrics ?? {}) as Record<string, unknown>;
      return {
        period_end: period.period_end ?? period.instant ?? null,
        period_type: period.period_type ?? null,
        context_id: period.context_id ?? null,
        metrics: Object.fromEntries(Object.entries(metrics).slice(0, 80)),
      };
    }),
  };
}

function boundPacket(packet: { symbol: string; filings: Array<Record<string, any>> }) {
  const size = () => Buffer.byteLength(JSON.stringify(packet));
  if (size() <= MAX_EVIDENCE_BYTES) return packet;

  for (const filing of packet.filings) {
    if (filing.financial?.periods) {
      filing.financial.periods = filing.financial.periods.slice(0, 3).map((period: Record<string, any>) => ({
        ...period,
        metrics: Object.fromEntries(Object.entries(period.metrics ?? {}).slice(0, 30)),
      }));
    }
    if (filing.shareholding?.rows) filing.shareholding.rows = filing.shareholding.rows.slice(0, 20);
  }
  if (size() <= MAX_EVIDENCE_BYTES) return packet;

  // Keep XBRL detail only for the newest three financial filings; older ones
  // remain as metadata evidence so the auditor can still trace them.
  let financialSeen = 0;
  for (const filing of packet.filings) {
    if (filing.type !== 'financial-xbrl') continue;
    financialSeen += 1;
    if (financialSeen > 3) filing.financial = null;
  }
  if (size() <= MAX_EVIDENCE_BYTES) return packet;

  for (const filing of packet.filings) {
    if (filing.shareholding) {
      delete filing.shareholding.categories;
      delete filing.shareholding.dii_components;
      delete filing.shareholding.rows;
    }
  }
  if (size() <= MAX_EVIDENCE_BYTES) return packet;

  packet.filings = packet.filings.slice(0, 8);
  return packet;
}

export async function buildEvidencePacket(baseSymbol: string) {
  const docs = await Filing.find({ symbol: baseSymbol, status: 'parsed' })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();

  const filings: Array<Record<string, any>> = [];
  for (const doc of docs as unknown as Array<Record<string, any>>) {
    let extracted: unknown = null;
    try {
      extracted = await readExtracted(doc as never);
    } catch (error) {
      logger.warn('filing_extract_read_failed', { filingId: String(doc._id), error: String(error) });
      continue;
    }
    const filing: Record<string, any> = {
      id: String(doc._id),
      symbol: doc.symbol,
      type: doc.filingType,
      original_name: doc.originalName,
      sha256: doc.sha256,
      parser_version: doc.parserVersion ?? null,
      created_at: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
      period: doc.reportingPeriod ?? reportingPeriod(doc.filingType, extracted),
      basis: doc.basis ?? 'unspecified',
    };
    if (doc.filingType === 'shareholding') filing.shareholding = compactShareholding(extracted);
    if (doc.filingType === 'financial-xbrl') filing.financial = compactFinancial(extracted);
    filings.push(filing);
  }

  const packet = boundPacket({ symbol: baseSymbol, filings });
  const evidenceHash = createHash('sha256').update(JSON.stringify(packet)).digest('hex');
  return { packet, evidenceHash, filingIds: filings.map((filing) => filing.id) };
}

export async function createResearchRun(input: { symbol: string; refresh?: boolean }) {
  const base = normalizeSymbol(input.symbol);
  const refresh = Boolean(input.refresh);

  const active = await ResearchRun.findOne({ symbol: base, status: { $in: ['queued', 'running'] } })
    .sort({ createdAt: -1 })
    .lean();
  if (active) return { run: active as Record<string, any>, deduped: true, cached: false };

  if (!refresh && env.RESEARCH_CACHE_MINUTES > 0) {
    const cutoff = new Date(Date.now() - env.RESEARCH_CACHE_MINUTES * 60_000);
    const recent = await ResearchRun.findOne({
      symbol: base,
      status: 'completed',
      createdAt: { $gte: cutoff },
    })
      .sort({ createdAt: -1 })
      .lean();
    if (recent) {
      const newestFiling = await Filing.findOne({ symbol: base }).sort({ createdAt: -1 }).select('createdAt').lean();
      const filingIsNewer =
        newestFiling?.createdAt && new Date(newestFiling.createdAt).getTime() > new Date(recent.createdAt).getTime();
      if (!filingIsNewer) return { run: recent as Record<string, any>, deduped: false, cached: true };
    }
  }

  const { packet, evidenceHash, filingIds } = await buildEvidencePacket(base);
  const run = await ResearchRun.create({
    symbol: base,
    providerSymbol: `${base}.NS`,
    status: 'queued',
    requestedRefresh: refresh,
    evidencePacket: packet,
    evidenceHash,
    evidenceFilings: filingIds,
    progress: [{ step: 'queued', status: 'done', message: 'Research run queued', at: new Date() }],
  });
  researchQueue.kick();
  return { run: run.toObject() as Record<string, any>, deduped: false, cached: false };
}

export async function getRun(runId: string) {
  const run = await ResearchRun.findById(runId).lean();
  if (!run) throw new AppError(404, 'run_not_found', 'Research run not found');
  return run as Record<string, any>;
}

export async function listRuns(symbol?: string, limit = 25) {
  const filter: Record<string, unknown> = {};
  if (symbol) filter.symbol = normalizeSymbol(symbol);
  return ResearchRun.find(filter).sort({ createdAt: -1 }).limit(Math.min(100, Math.max(1, limit))).lean();
}

export async function latestRun(symbol: string) {
  const base = normalizeSymbol(symbol);
  const run = await ResearchRun.findOne({ symbol: base, status: 'completed' })
    .sort({ createdAt: -1 })
    .lean();
  if (!run) throw new AppError(404, 'run_not_found', `No completed research run for ${base}`);
  return run as Record<string, any>;
}

/** Wait for a run to reach a terminal state (used by the synchronous compatibility API). */
export async function waitForRun(runId: string, timeoutMs = env.RESEARCH_TIMEOUT_MS + 30_000) {
  const deadline = Date.now() + timeoutMs;
  let latest = await getRun(runId);
  while (latest.status !== 'completed' && latest.status !== 'failed') {
    if (Date.now() > deadline) {
      throw new AppError(504, 'research_timeout', 'Research run is still in progress. Poll the run status endpoint.');
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
    latest = await getRun(runId);
  }
  return latest;
}

export function subscribeToRun(runId: string, listener: (payload: Record<string, unknown>) => void) {
  return eventBus.onRun(runId, listener);
}
