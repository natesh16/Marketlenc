import { env } from '../../config/env.js';
import { ResearchRun } from '../../models/ResearchRun.js';
import { logger } from '../../utils/logger.js';
import { executeRun } from './researchExecutor.js';

class ResearchQueue {
  private timer: NodeJS.Timeout | null = null;
  private active = new Set<string>();
  private stopped = false;

  async start() {
    // Single-instance deployment: any run marked "running" when the process
    // starts was interrupted. Requeue it; attempts are preserved.
    const recovered = await ResearchRun.updateMany(
      { status: 'running' },
      { $set: { status: 'queued' } },
    );
    if (recovered.modifiedCount) logger.info('research_runs_requeued', { count: recovered.modifiedCount });

    this.timer = setInterval(() => void this.tick(), 2500);
    this.timer.unref?.();
    void this.tick();
    logger.info('research_queue_started', { concurrency: env.RESEARCH_CONCURRENCY });
  }

  kick() {
    void this.tick();
  }

  private async tick() {
    if (this.stopped) return;
    while (this.active.size < env.RESEARCH_CONCURRENCY) {
      const run = await ResearchRun.findOneAndUpdate(
        { status: 'queued' },
        {
          $set: { status: 'running', startedAt: new Date() },
          $inc: { attempts: 1 },
        },
        { sort: { createdAt: 1 }, new: true },
      )
        .lean()
        .catch((error: unknown) => {
          logger.error('research_claim_failed', { error: String(error) });
          return null;
        });
      if (!run) return;
      const runId = String(run._id);
      this.active.add(runId);
      void executeRun(run as Record<string, any>)
        .catch((error) => logger.error('research_execute_crashed', { runId, error: String(error) }))
        .finally(() => {
          this.active.delete(runId);
          this.kick();
        });
    }
  }

  async stop(timeoutMs = 20_000) {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const deadline = Date.now() + timeoutMs;
    while (this.active.size && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (this.active.size) logger.warn('research_queue_stop_timeout', { active: [...this.active] });
  }
}

export const researchQueue = new ResearchQueue();
