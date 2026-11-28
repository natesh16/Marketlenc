import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { AlertEvent, AlertRule } from '../../models/Alert.js';
import { QuoteSnapshot } from '../../models/QuoteSnapshot.js';
import { ResearchRun } from '../../models/ResearchRun.js';
import { Watchlist } from '../../models/Watchlist.js';
import { logger } from '../../utils/logger.js';

export interface CleanupSummary {
  cutoff: string;
  retentionHours: number;
  deleted: {
    researchRuns: number;
    alertEvents: number;
    alertRules: number;
    quoteSnapshots: number;
    watchlistItems: number;
    uploadFiles: number;
  };
}

let timer: NodeJS.Timeout | null = null;
let running = false;

async function cleanupExpiredUploads(uploadDir: string, cutoffMs: number): Promise<number> {
  let entries;
  try {
    entries = await fs.readdir(uploadDir, { withFileTypes: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return 0;
    throw error;
  }

  let deletedCount = 0;
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(uploadDir, entry.name);
    if (entry.isDirectory()) {
      deletedCount += await cleanupExpiredUploads(fullPath, cutoffMs);
      const remaining = await fs.readdir(fullPath).catch(() => []);
      if (remaining.length === 0) {
        await fs.rmdir(fullPath).catch(() => undefined);
      }
      continue;
    }
    if (!entry.isFile()) continue;
    const stat = await fs.stat(fullPath).catch(() => null);
    if (stat && stat.mtimeMs < cutoffMs) {
      await fs.unlink(fullPath).catch(() => undefined);
      deletedCount += 1;
    }
  }
  return deletedCount;
}

/**
 * Deletes application records and uploaded files older than `retentionHours` (default 24h).
 * User accounts are preserved so authentication continues to work.
 */
export async function cleanupExpiredData(options?: {
  retentionHours?: number;
  now?: Date;
  uploadDir?: string;
}): Promise<CleanupSummary> {
  const retentionHours = options?.retentionHours ?? env.DATA_RETENTION_HOURS;
  const now = options?.now ?? new Date();
  const uploadDir = options?.uploadDir ?? env.uploadRoot;
  const cutoffMs = now.getTime() - retentionHours * 60 * 60 * 1000;
  const cutoff = new Date(cutoffMs);

  const [researchRes, eventRes, ruleRes, snapshotRes, watchlistRes, uploadFiles] = await Promise.all([
    ResearchRun.deleteMany({ createdAt: { $lt: cutoff } }),
    AlertEvent.deleteMany({ createdAt: { $lt: cutoff } }),
    AlertRule.deleteMany({ createdAt: { $lt: cutoff } }),
    QuoteSnapshot.deleteMany({
      $or: [
        { updatedAt: { $lt: cutoff } },
        { updatedAt: { $exists: false }, createdAt: { $lt: cutoff } },
      ],
    }),
    Watchlist.deleteMany({ createdAt: { $lt: cutoff } }),
    cleanupExpiredUploads(uploadDir, cutoffMs),
  ]);

  const deleted = {
    researchRuns: researchRes.deletedCount ?? 0,
    alertEvents: eventRes.deletedCount ?? 0,
    alertRules: ruleRes.deletedCount ?? 0,
    quoteSnapshots: snapshotRes.deletedCount ?? 0,
    watchlistItems: watchlistRes.deletedCount ?? 0,
    uploadFiles,
  };

  const totalDeleted = Object.values(deleted).reduce((sum, count) => sum + count, 0);
  if (totalDeleted > 0) {
    logger.info('data_retention_cleanup', {
      cutoff: cutoff.toISOString(),
      retentionHours,
      deleted,
    });
  } else {
    logger.debug('data_retention_cleanup_noop', {
      cutoff: cutoff.toISOString(),
      retentionHours,
    });
  }

  return {
    cutoff: cutoff.toISOString(),
    retentionHours,
    deleted,
  };
}

async function runScheduledCleanup() {
  if (running) return;
  running = true;
  try {
    await cleanupExpiredData();
  } catch (error) {
    logger.error('data_retention_cleanup_failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    running = false;
  }
}

export function startDataCleanupScheduler() {
  if (timer) return;
  void runScheduledCleanup();
  timer = setInterval(() => {
    void runScheduledCleanup();
  }, env.DATA_CLEANUP_INTERVAL_MS);
  timer.unref();
  logger.info('data_cleanup_scheduler_started', {
    retentionHours: env.DATA_RETENTION_HOURS,
    intervalMs: env.DATA_CLEANUP_INTERVAL_MS,
  });
}

export function stopDataCleanupScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
