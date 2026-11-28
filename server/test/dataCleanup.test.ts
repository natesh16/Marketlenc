import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertEvent, AlertRule } from '../src/models/Alert.js';
import { QuoteSnapshot } from '../src/models/QuoteSnapshot.js';
import { ResearchRun } from '../src/models/ResearchRun.js';
import { Watchlist } from '../src/models/Watchlist.js';
import { cleanupExpiredData } from '../src/services/retention/dataCleanup.js';

describe('24-hour automatic data cleanup', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'marketlens-cleanup-'));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('deletes database records and upload files older than 24 hours while preserving newer files', async () => {
    const now = new Date('2026-11-28T12:00:00.000Z');
    const expectedCutoff = new Date('2026-11-27T12:00:00.000Z');

    const researchSpy = vi.spyOn(ResearchRun, 'deleteMany').mockResolvedValue({ acknowledged: true, deletedCount: 3 } as never);
    const eventSpy = vi.spyOn(AlertEvent, 'deleteMany').mockResolvedValue({ acknowledged: true, deletedCount: 5 } as never);
    const ruleSpy = vi.spyOn(AlertRule, 'deleteMany').mockResolvedValue({ acknowledged: true, deletedCount: 2 } as never);
    const snapshotSpy = vi.spyOn(QuoteSnapshot, 'deleteMany').mockResolvedValue({ acknowledged: true, deletedCount: 4 } as never);
    const watchlistSpy = vi.spyOn(Watchlist, 'deleteMany').mockResolvedValue({ acknowledged: true, deletedCount: 1 } as never);

    const oldFile = path.join(tmpDir, 'expired-report.pdf');
    const freshFile = path.join(tmpDir, 'recent-report.pdf');
    const gitkeep = path.join(tmpDir, '.gitkeep');
    await fs.writeFile(oldFile, 'old');
    await fs.writeFile(freshFile, 'fresh');
    await fs.writeFile(gitkeep, '');

    const oldTime = new Date(now.getTime() - 25 * 60 * 60 * 1000);
    const freshTime = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    await fs.utimes(oldFile, oldTime, oldTime);
    await fs.utimes(freshFile, freshTime, freshTime);
    await fs.utimes(gitkeep, oldTime, oldTime);

    const summary = await cleanupExpiredData({
      retentionHours: 24,
      now,
      uploadDir: tmpDir,
    });

    expect(summary.cutoff).toBe(expectedCutoff.toISOString());
    expect(summary.retentionHours).toBe(24);
    expect(summary.deleted).toEqual({
      researchRuns: 3,
      alertEvents: 5,
      alertRules: 2,
      quoteSnapshots: 4,
      watchlistItems: 1,
      uploadFiles: 1,
    });

    expect(researchSpy).toHaveBeenCalledWith({ createdAt: { $lt: expectedCutoff } });
    expect(eventSpy).toHaveBeenCalledWith({ createdAt: { $lt: expectedCutoff } });
    expect(ruleSpy).toHaveBeenCalledWith({ createdAt: { $lt: expectedCutoff } });
    expect(watchlistSpy).toHaveBeenCalledWith({ createdAt: { $lt: expectedCutoff } });
    expect(snapshotSpy).toHaveBeenCalledWith({
      $or: [
        { updatedAt: { $lt: expectedCutoff } },
        { updatedAt: { $exists: false }, createdAt: { $lt: expectedCutoff } },
      ],
    });

    const remaining = await fs.readdir(tmpDir);
    expect(remaining.sort()).toEqual(['.gitkeep', 'recent-report.pdf']);
  });
});
