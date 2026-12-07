import { logger } from '../../utils/logger.js';
import { GoldAlertRule } from '../../models/GoldIntelligence.js';
import { fetchPythonGoldOverview } from '../pythonClient.js';
import { evaluateRules, persistOverview } from './goldRoutes.js';

let timer: NodeJS.Timeout | null = null;
let running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const users = await GoldAlertRule.distinct('userId', { enabled: true });
    if (!users.length) return;
    const payload = await fetchPythonGoldOverview('1m', true);
    await persistOverview(payload);
    for (const userId of users) await evaluateRules(String(userId), payload);
    logger.info('gold_alert_sweep_completed', { users: users.length, instruments: Object.keys(payload.instruments ?? {}).length });
  } catch (error) {
    logger.warn('gold_alert_sweep_failed', { error: error instanceof Error ? error.message : String(error) });
  } finally { running = false; }
}

export function startGoldAlertScheduler() {
  if (timer) return;
  timer = setInterval(() => void tick(), 60_000);
  timer.unref?.();
  void tick();
}

export function stopGoldAlertScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
