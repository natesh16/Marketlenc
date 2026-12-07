import { eventBus } from '../../services/events.js';
import { logger } from '../../utils/logger.js';
import { TradingAuditLog } from '../models/TradingAuditLog.js';

export type AuditCategory =
  | 'STRATEGY'
  | 'BACKTEST'
  | 'PAPER_ORDER'
  | 'LIVE_ORDER'
  | 'RISK'
  | 'KILL_SWITCH'
  | 'BROKER';

export async function recordTradingAudit(params: {
  userId: string;
  category: AuditCategory;
  action: string;
  severity?: 'info' | 'warning' | 'critical';
  message: string;
  details?: Record<string, unknown>;
  sseEvent?: string;
}) {
  const severity = params.severity ?? 'info';
  try {
    const doc = await TradingAuditLog.create({
      userId: params.userId,
      category: params.category,
      action: params.action,
      severity,
      message: params.message,
      details: params.details ?? {},
    });
    eventBus.emit('algo', {
      type: params.sseEvent ?? params.action,
      userId: params.userId,
      category: params.category,
      severity,
      message: params.message,
      details: params.details ?? {},
      createdAt: doc.createdAt,
    });
    return doc;
  } catch (err) {
    logger.warn('trading_audit_write_failed', { error: String(err), action: params.action });
    return null;
  }
}

export async function listTradingAudits(userId: string, limit = 50) {
  return TradingAuditLog.find({ userId })
    .sort({ createdAt: -1 })
    .limit(Math.min(200, Math.max(1, limit)))
    .lean();
}
