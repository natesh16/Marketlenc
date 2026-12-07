import { AlgoStrategy } from '../models/AlgoStrategy.js';
import { StrategyTrade } from '../models/StrategyTrade.js';
import { StrategyVersion } from '../models/StrategyVersion.js';
import { TradingPosition } from '../models/TradingPosition.js';
import { recordTradingAudit } from './TradingAuditService.js';

export async function listPositions(userId: string, status?: 'OPEN' | 'CLOSED') {
  const filter: Record<string, unknown> = { userId };
  if (status) filter.positionStatus = status;
  return TradingPosition.find(filter).sort({ updatedAt: -1 }).lean();
}

export async function openPaperPosition(params: {
  userId: string;
  strategyId?: string | null;
  strategyName?: string;
  symbol: string;
  exchange: 'NSE' | 'BSE';
  side: 'LONG' | 'SHORT';
  quantity: number;
  entryPrice: number;
  stopLoss?: number | null;
  target?: number | null;
  trailingStopPct?: number | null;
  entryCharges?: number;
}) {
  const doc = await TradingPosition.create({
    userId: params.userId,
    strategyId: params.strategyId ?? null,
    strategyName: params.strategyName ?? '',
    symbol: params.symbol,
    exchange: params.exchange,
    side: params.side,
    quantity: params.quantity,
    averageEntryPrice: params.entryPrice,
    currentPrice: params.entryPrice,
    stopLoss: params.stopLoss ?? null,
    target: params.target ?? null,
    trailingStopPct: params.trailingStopPct ?? null,
    extremePrice: params.entryPrice,
    entryCharges: params.entryCharges ?? 0,
    realizedPnL: 0,
    unrealizedPnL: 0,
    executionMode: 'PAPER',
    positionStatus: 'OPEN',
    openedAt: new Date(),
  });

  await recordTradingAudit({
    userId: params.userId,
    category: 'PAPER_ORDER',
    action: 'POSITION_OPENED',
    message: `Opened ${params.side} paper position: ${params.quantity} ${params.symbol} @ ₹${params.entryPrice.toFixed(2)}`,
    details: { positionId: String(doc._id), symbol: params.symbol, side: params.side, quantity: params.quantity },
    sseEvent: 'position_opened',
  });
  return doc.toObject();
}

export async function closePaperPosition(params: {
  userId: string;
  positionId: string;
  exitPrice: number;
  exitCharges?: number;
  exitReason: string;
}) {
  const doc = await TradingPosition.findOne({
    _id: params.positionId,
    userId: params.userId,
    positionStatus: 'OPEN',
  });
  if (!doc) return null;

  const gross =
    doc.side === 'LONG'
      ? (params.exitPrice - doc.averageEntryPrice) * doc.quantity
      : (doc.averageEntryPrice - params.exitPrice) * doc.quantity;
  const totalCharges = Number(doc.entryCharges ?? 0) + Number(params.exitCharges ?? 0);
  const net = Number((gross - totalCharges).toFixed(2));

  doc.currentPrice = params.exitPrice;
  doc.realizedPnL = net;
  doc.unrealizedPnL = 0;
  doc.positionStatus = 'CLOSED';
  doc.exitReason = params.exitReason;
  doc.closedAt = new Date();
  await doc.save();

  // Persist immutable StrategyTrade with exact strategy version snapshot active when trade closed.
  let strategyVersionId = null;
  let strategySnapshot: Record<string, unknown> | null = null;
  let timeframe = '5m';
  if (doc.strategyId) {
    const strat = await AlgoStrategy.findById(doc.strategyId).lean();
    if (strat) {
      timeframe = strat.timeframe ?? '5m';
      if (strat.currentVersionId) {
        const ver = await StrategyVersion.findById(strat.currentVersionId).lean();
        if (ver) {
          strategyVersionId = ver._id;
          strategySnapshot = ver.snapshot as Record<string, unknown>;
        }
      }
      if (!strategySnapshot) {
        strategySnapshot = {
          strategyName: strat.strategyName,
          exchange: strat.exchange,
          symbols: strat.symbols,
          timeframe: strat.timeframe,
          direction: strat.direction,
          strategyConfig: strat.strategyConfig,
          entryConditions: strat.entryConditions,
          exitConditions: strat.exitConditions,
          riskConfiguration: strat.riskConfiguration,
        };
      }
    }
  }
  const openedAt = doc.openedAt ? new Date(doc.openedAt) : new Date();
  const closedAt = doc.closedAt ? new Date(doc.closedAt) : new Date();
  const holdingMinutes = Math.max(0, Math.round((closedAt.getTime() - openedAt.getTime()) / 60_000));

  await StrategyTrade.create({
    userId: params.userId,
    strategyId: doc.strategyId ?? null,
    strategyVersionId,
    strategySnapshot,
    strategyName: doc.strategyName || 'Manual Paper Trade',
    positionId: doc._id,
    symbol: doc.symbol,
    exchange: doc.exchange,
    timeframe,
    executionMode: doc.executionMode,
    side: doc.side,
    quantity: doc.quantity,
    signalTimestamp: openedAt,
    entryDate: openedAt,
    exitDate: closedAt,
    entryPrice: doc.averageEntryPrice,
    exitPrice: params.exitPrice,
    stopLoss: doc.stopLoss ?? null,
    target: doc.target ?? null,
    grossPnL: Number(gross.toFixed(2)),
    charges: Number(totalCharges.toFixed(2)),
    netPnL: net,
    exitReason: params.exitReason,
    holdingMinutes,
  });

  await recordTradingAudit({
    userId: params.userId,
    category: 'PAPER_ORDER',
    action: 'POSITION_CLOSED',
    severity: net < 0 ? 'warning' : 'info',
    message: `Closed ${doc.side} ${doc.symbol} (${params.exitReason}) · Net P&L ₹${net.toFixed(2)}`,
    details: { positionId: String(doc._id), symbol: doc.symbol, realizedPnL: net, exitReason: params.exitReason },
    sseEvent: params.exitReason === 'STOP_LOSS' ? 'stop_loss_triggered' : params.exitReason === 'TARGET' ? 'target_achieved' : 'position_closed',
  });
  return doc.toObject();
}

export async function refreshOpenPositionsMarkToMarket(
  userId: string,
  priceMap: Record<string, number>,
) {
  const openDocs = await TradingPosition.find({ userId, positionStatus: 'OPEN' });
  const closedEvents: Array<{ positionId: string; exitPrice: number; exitReason: string }> = [];

  for (const pos of openDocs) {
    const ltp = priceMap[pos.symbol];
    if (!ltp || !Number.isFinite(ltp)) continue;

    pos.currentPrice = ltp;
    if (pos.trailingStopPct && pos.trailingStopPct > 0) {
      if (pos.side === 'LONG') {
        const extreme = Math.max(pos.extremePrice ?? pos.averageEntryPrice, ltp);
        pos.extremePrice = extreme;
        const trail = Number((extreme * (1 - pos.trailingStopPct / 100)).toFixed(2));
        if (pos.stopLoss == null || trail > pos.stopLoss) pos.stopLoss = trail;
      } else {
        const extreme = Math.min(pos.extremePrice ?? pos.averageEntryPrice, ltp);
        pos.extremePrice = extreme;
        const trail = Number((extreme * (1 + pos.trailingStopPct / 100)).toFixed(2));
        if (pos.stopLoss == null || trail < pos.stopLoss) pos.stopLoss = trail;
      }
    }

    const unrealized =
      pos.side === 'LONG'
        ? (ltp - pos.averageEntryPrice) * pos.quantity
        : (pos.averageEntryPrice - ltp) * pos.quantity;
    pos.unrealizedPnL = Number(unrealized.toFixed(2));
    await pos.save();

    if (pos.side === 'LONG') {
      if (pos.stopLoss != null && ltp <= pos.stopLoss) {
        closedEvents.push({ positionId: String(pos._id), exitPrice: ltp, exitReason: 'STOP_LOSS' });
      } else if (pos.target != null && ltp >= pos.target) {
        closedEvents.push({ positionId: String(pos._id), exitPrice: ltp, exitReason: 'TARGET' });
      }
    } else {
      if (pos.stopLoss != null && ltp >= pos.stopLoss) {
        closedEvents.push({ positionId: String(pos._id), exitPrice: ltp, exitReason: 'STOP_LOSS' });
      } else if (pos.target != null && ltp <= pos.target) {
        closedEvents.push({ positionId: String(pos._id), exitPrice: ltp, exitReason: 'TARGET' });
      }
    }
  }
  return closedEvents;
}
