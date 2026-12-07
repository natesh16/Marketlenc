import { istNow } from '../../services/market/marketClock.js';
import { TradingOrder } from '../models/TradingOrder.js';
import { TradingPosition } from '../models/TradingPosition.js';
import { TradingRiskConfiguration } from '../models/TradingRiskConfiguration.js';
import { recordTradingAudit } from './TradingAuditService.js';

export async function getOrCreateRiskConfig(userId: string) {
  let doc = await TradingRiskConfiguration.findOne({ userId }).lean();
  if (!doc) {
    const created = await TradingRiskConfiguration.create({ userId });
    doc = created.toObject();
  }
  return doc;
}

export async function updateRiskConfig(
  userId: string,
  updates: {
    maximumCapital: number;
    maximumPositionSize: number;
    maximumDailyLoss: number;
    maximumOpenPositions: number;
    maximumTradesPerDay: number;
    maximumStrategyAllocation: number;
    riskPerTradePct: number;
    consecutiveLossLimit: number;
    tradingSessionOnly: boolean;
  },
) {
  const updated = await TradingRiskConfiguration.findOneAndUpdate(
    { userId },
    { $set: updates },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();

  await recordTradingAudit({
    userId,
    category: 'RISK',
    action: 'RISK_CONFIG_UPDATED',
    message: 'Updated portfolio risk limits',
    details: updates,
  });
  return updated;
}

export async function setKillSwitch(userId: string, enabled: boolean, reason: string) {
  const updated = await TradingRiskConfiguration.findOneAndUpdate(
    { userId },
    {
      $set: {
        killSwitchEnabled: enabled,
        killSwitchReason: enabled ? reason : null,
        killSwitchActivatedAt: enabled ? new Date() : null,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();

  await recordTradingAudit({
    userId,
    category: 'KILL_SWITCH',
    action: enabled ? 'KILL_SWITCH_ACTIVATED' : 'KILL_SWITCH_CLEARED',
    severity: enabled ? 'critical' : 'info',
    message: enabled ? `Emergency kill switch activated: ${reason}` : 'Emergency kill switch reset',
    details: { enabled, reason },
    sseEvent: enabled ? 'kill_switch_activated' : 'kill_switch_cleared',
  });
  return updated;
}

export async function validateOrderRisk(params: {
  userId: string;
  strategyId?: string | null;
  symbol: string;
  orderValue: number;
  isClosingOrder?: boolean;
}): Promise<{ allowed: boolean; reason?: string; config: Awaited<ReturnType<typeof getOrCreateRiskConfig>> }> {
  const config = await getOrCreateRiskConfig(params.userId);

  // Closing orders are allowed even when kill-switch or new-entry limits are active, so risk can be reduced.
  if (params.isClosingOrder) {
    return { allowed: true, config };
  }

  if (config.killSwitchEnabled) {
    const reason = `Emergency kill switch is active (${config.killSwitchReason || 'operator lock'}).`;
    await recordRiskRejection(params.userId, params.symbol, reason);
    return { allowed: false, reason, config };
  }

  if (config.tradingSessionOnly && !istNow().isOpen) {
    const reason = `Trading session restriction enabled (market state is ${istNow().state}).`;
    await recordRiskRejection(params.userId, params.symbol, reason);
    return { allowed: false, reason, config };
  }

  if (params.orderValue > config.maximumPositionSize) {
    const reason = `Order value ₹${params.orderValue.toFixed(0)} exceeds max position size ₹${config.maximumPositionSize.toFixed(0)}.`;
    await recordRiskRejection(params.userId, params.symbol, reason);
    return { allowed: false, reason, config };
  }

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [openPositions, todayOrdersCount, closedToday, recentClosed] = await Promise.all([
    TradingPosition.find({ userId: params.userId, positionStatus: 'OPEN' }).lean(),
    TradingOrder.countDocuments({
      userId: params.userId,
      createdAt: { $gte: startOfDay },
      orderStatus: { $in: ['EXECUTED', 'PENDING'] },
    }),
    TradingPosition.find({
      userId: params.userId,
      positionStatus: 'CLOSED',
      closedAt: { $gte: startOfDay },
    }).lean(),
    TradingPosition.find({ userId: params.userId, positionStatus: 'CLOSED' })
      .sort({ closedAt: -1 })
      .limit(config.consecutiveLossLimit)
      .lean(),
  ]);

  if (openPositions.length >= config.maximumOpenPositions) {
    const reason = `Maximum open positions limit reached (${openPositions.length}/${config.maximumOpenPositions}).`;
    await recordRiskRejection(params.userId, params.symbol, reason);
    return { allowed: false, reason, config };
  }

  if (todayOrdersCount >= config.maximumTradesPerDay) {
    const reason = `Maximum daily trades limit reached (${todayOrdersCount}/${config.maximumTradesPerDay}).`;
    await recordRiskRejection(params.userId, params.symbol, reason);
    return { allowed: false, reason, config };
  }

  const usedCapital = openPositions.reduce(
    (sum, p) => sum + Number(p.averageEntryPrice) * Number(p.quantity),
    0,
  );
  if (usedCapital + params.orderValue > config.maximumCapital) {
    const reason = `Portfolio capital limit exceeded (used ₹${usedCapital.toFixed(0)} + order ₹${params.orderValue.toFixed(0)} > max ₹${config.maximumCapital.toFixed(0)}).`;
    await recordRiskRejection(params.userId, params.symbol, reason);
    return { allowed: false, reason, config };
  }

  if (params.strategyId) {
    const stratUsed = openPositions
      .filter((p) => String(p.strategyId) === String(params.strategyId))
      .reduce((sum, p) => sum + Number(p.averageEntryPrice) * Number(p.quantity), 0);
    if (stratUsed + params.orderValue > config.maximumStrategyAllocation) {
      const reason = `Strategy allocation limit exceeded (used ₹${stratUsed.toFixed(0)} + order ₹${params.orderValue.toFixed(0)} > max ₹${config.maximumStrategyAllocation.toFixed(0)}).`;
      await recordRiskRejection(params.userId, params.symbol, reason);
      return { allowed: false, reason, config };
    }
  }

  const realizedToday = closedToday.reduce((sum, p) => sum + Number(p.realizedPnL ?? 0), 0);
  const openUnrealized = openPositions.reduce((sum, p) => sum + Number(p.unrealizedPnL ?? 0), 0);
  const dailyNet = realizedToday + openUnrealized;
  if (dailyNet <= -Math.abs(config.maximumDailyLoss)) {
    const reason = `Maximum daily loss limit breached (today P&L ₹${dailyNet.toFixed(2)} <= -₹${config.maximumDailyLoss.toFixed(0)}).`;
    await recordRiskRejection(params.userId, params.symbol, reason, 'daily_loss_limit_reached');
    return { allowed: false, reason, config };
  }

  if (
    recentClosed.length >= config.consecutiveLossLimit &&
    recentClosed.every((p) => Number(p.realizedPnL ?? 0) < 0)
  ) {
    const reason = `Consecutive loss protection triggered after ${config.consecutiveLossLimit} straight losing trades.`;
    await recordRiskRejection(params.userId, params.symbol, reason);
    return { allowed: false, reason, config };
  }

  return { allowed: true, config };
}

async function recordRiskRejection(userId: string, symbol: string, reason: string, sseEvent = 'risk_rejected') {
  await recordTradingAudit({
    userId,
    category: 'RISK',
    action: 'ORDER_RISK_REJECTED',
    severity: 'warning',
    message: `Rejected order for ${symbol}: ${reason}`,
    details: { symbol, reason },
    sseEvent,
  });
}
