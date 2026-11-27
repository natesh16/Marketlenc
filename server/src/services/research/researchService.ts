import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errors.js';
import { ResearchRun } from '../../models/ResearchRun.js';
import { normalizeSymbol } from '../../utils/symbols.js';
import { eventBus } from '../events.js';
import { researchQueue } from './researchQueue.js';

export const RUN_STEPS = [
  { key: 'queued', label: 'Queued' },
  { key: 'evidence', label: 'Assembling market evidence' },
  { key: 'agents', label: 'Running five research agents' },
  { key: 'persist', label: 'Persisting research result' },
  { key: 'completed', label: 'Completed' },
];

export async function buildEvidencePacket(baseSymbol: string) {
  const packet = { symbol: baseSymbol, filings: [] as Array<Record<string, any>> };
  const evidenceHash = createHash('sha256').update(JSON.stringify(packet)).digest('hex');
  return { packet, evidenceHash, filingIds: [] as string[] };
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
      return { run: recent as Record<string, any>, deduped: false, cached: true };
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
