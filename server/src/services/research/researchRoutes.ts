import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { asyncHandler } from '../../middleware/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { openSse } from '../sse.js';
import {
  createResearchRun,
  getRun,
  latestRun,
  listRuns,
  subscribeToRun,
  waitForRun,
} from './researchService.js';

const router = Router();

const researchLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: env.RATE_LIMIT_RESEARCH_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'rate_limited', message: 'Research rate limit reached. Try again later.' } },
});

const bodySchema = z
  .object({
    refresh: z.boolean().optional().default(false),
    wait: z.boolean().optional().default(false),
  })
  .default({ refresh: false, wait: false });

router.post(
  '/:symbol',
  researchLimiter,
  validateBody(bodySchema),
  asyncHandler(async (req, res) => {
    const body = req.body as { refresh: boolean; wait: boolean };
    const { run, deduped, cached } = await createResearchRun({
      symbol: req.params.symbol,
      refresh: body.refresh,
    });
    const runId = String(run._id);

    if (body.wait) {
      const finished = await waitForRun(runId);
      return res.status(finished.status === 'completed' ? 200 : 502).json({
        status: finished.status,
        runId,
        run: finished,
        research: finished.result ?? null,
        deduped,
        cached,
      });
    }

    return res.status(cached ? 200 : 202).json({
      status: run.status,
      runId,
      deduped,
      cached,
      run: {
        _id: run._id,
        symbol: run.symbol,
        status: run.status,
        createdAt: run.createdAt,
        progress: run.progress ?? [],
      },
    });
  }),
);

router.get(
  '/runs',
  asyncHandler(async (req, res) => {
    const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : undefined;
    const limit = Number(req.query.limit ?? 25);
    const runs = await listRuns(symbol, Number.isFinite(limit) ? limit : 25);
    res.json({
      runs: runs.map((run: any) => ({
        _id: run._id,
        symbol: run.symbol,
        status: run.status,
        attempts: run.attempts,
        durationMs: run.durationMs,
        error: run.error,
        createdAt: run.createdAt,
        completedAt: run.completedAt,
      })),
    });
  }),
);

router.get(
  '/runs/:id',
  asyncHandler(async (req, res) => {
    const run = await getRun(req.params.id);
    res.json({ run });
  }),
);

router.get(
  '/runs/:id/stream',
  asyncHandler(async (req, res) => {
    const run = await getRun(req.params.id);
    const runId = String(run._id);
    const sse = openSse(req, res);
    sse.send('run', { type: 'snapshot', runId, status: run.status, progress: run.progress ?? [], error: run.error ?? null });

    if (run.status === 'completed' || run.status === 'failed') {
      sse.send('run', { type: 'terminal', runId, status: run.status });
      sse.close();
      return;
    }

    const unsubscribe = subscribeToRun(runId, (payload) => {
      sse.send('run', payload);
      const status = String(payload.status ?? '');
      if (payload.type === 'completed' || payload.type === 'failed' || status === 'failed') {
        setTimeout(() => sse.close(), 50);
      }
    });
    res.on('close', unsubscribe);
  }),
);

router.get(
  '/:symbol/latest',
  asyncHandler(async (req, res) => {
    const run = await latestRun(req.params.symbol);
    res.json({ run });
  }),
);

router.get(
  '/:symbol/history',
  asyncHandler(async (req, res) => {
    const runs = await listRuns(req.params.symbol, 10);
    res.json({ runs });
  }),
);

export default router;
