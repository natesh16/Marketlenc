import { env } from '../../config/env.js';
import { ResearchRun } from '../../models/ResearchRun.js';
import { logger } from '../../utils/logger.js';
import { providerSymbol } from '../../utils/symbols.js';
import { eventBus } from '../events.js';
import { runResearch } from '../pythonClient.js';

export async function pushProgress(
  runId: string,
  step: string,
  status: 'running' | 'done' | 'failed',
  message?: string,
) {
  const entry = { step, status, message, at: new Date() };
  await ResearchRun.updateOne({ _id: runId }, { $push: { progress: entry } });
  eventBus.emitRun(runId, { type: 'progress', runId, ...entry });
}

export async function executeRun(run: Record<string, any>) {
  const runId = String(run._id);
  const started = Date.now();
  try {
    await pushProgress(runId, 'evidence', 'done', `Evidence packet prepared from ${run.evidenceFilings?.length ?? 0} filing(s)`);
    await pushProgress(runId, 'agents', 'running', 'Running fundamental, technical, news, risk and synthesis agents');

    const response = await runResearch(
      providerSymbol(run.symbol),
      run.evidencePacket ?? { symbol: run.symbol, filings: [] },
      Boolean(run.requestedRefresh),
    );

    await pushProgress(runId, 'persist', 'running', 'Persisting research result');
    const durationMs = Date.now() - started;
    await ResearchRun.updateOne(
      { _id: run._id },
      {
        $set: {
          status: 'completed',
          result: response.research,
          durationMs,
          completedAt: new Date(),
          error: null,
        },
        $push: { progress: { step: 'completed', status: 'done', message: 'Research completed', at: new Date() } },
      },
    );
    eventBus.emitRun(runId, { type: 'completed', runId, status: 'completed', durationMs });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const attempts = Number(run.attempts ?? 1);
    const willRetry = attempts < env.RESEARCH_MAX_ATTEMPTS;
    logger.warn('research_run_failed', { runId, attempts, willRetry, error: message });
    await ResearchRun.updateOne(
      { _id: run._id },
      {
        $set: willRetry
          ? { status: 'queued', error: message }
          : { status: 'failed', error: message, completedAt: new Date(), durationMs: Date.now() - started },
        $push: {
          progress: {
            step: 'failed',
            status: 'failed',
            message: willRetry ? `Attempt ${attempts} failed; retrying` : message,
            at: new Date(),
          },
        },
      },
    );
    eventBus.emitRun(runId, {
      type: willRetry ? 'retrying' : 'failed',
      runId,
      status: willRetry ? 'queued' : 'failed',
      error: message,
      attempts,
    });
  }
}
