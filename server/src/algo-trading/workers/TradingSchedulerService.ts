import { logger } from '../../utils/logger.js';
import { AlgoStrategy } from '../models/AlgoStrategy.js';
import { evaluateAndExecuteStrategy } from '../services/StrategyExecutionService.js';

let timer: NodeJS.Timeout | null = null;
let running = false;

async function sweepActivePaperStrategies() {
  if (running) return;
  running = true;
  try {
    const activeUsers = await AlgoStrategy.distinct('userId', {
      status: 'ACTIVE',
      executionMode: 'PAPER',
    });
    for (const userId of activeUsers) {
      await evaluateAndExecuteStrategy(String(userId));
    }
  } catch (err) {
    logger.warn('algo_scheduler_sweep_failed', { error: err instanceof Error ? err.message : String(err) });
  } finally {
    running = false;
  }
}

export function startTradingScheduler(intervalMs = 20_000) {
  if (timer) return;
  timer = setInterval(() => {
    void sweepActivePaperStrategies();
  }, Math.max(10_000, intervalMs));
  timer.unref?.();
  logger.info('algo_trading_scheduler_started', { intervalMs: Math.max(10_000, intervalMs) });
}

export function stopTradingScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
