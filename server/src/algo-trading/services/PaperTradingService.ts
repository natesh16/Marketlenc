import crypto from 'node:crypto';
import { AppError } from '../../middleware/errors.js';
import { getQuote, getQuotes } from '../../services/market/quoteService.js';
import { normalizeSymbol } from '../../utils/symbols.js';
import { AlgoStrategy } from '../models/AlgoStrategy.js';
import { StrategyExecution } from '../models/StrategyExecution.js';
import { TradingOrder } from '../models/TradingOrder.js';
import { TradingPosition } from '../models/TradingPosition.js';
import { createSimulatedOrder } from './OrderManagementService.js';
import {
  closePaperPosition,
  openPaperPosition,
  refreshOpenPositionsMarkToMarket,
} from './PositionManagementService.js';
import { getOrCreateRiskConfig, validateOrderRisk } from './RiskManagementService.js';
import { recordTradingAudit } from './TradingAuditService.js';

function estimatedCharges(turnover: number, isSell: boolean): number {
  const brok = Math.min(20, turnover * 0.0003);
  const stt = isSell ? turnover * 0.00025 : 0;
  const other = turnover * 0.0001;
  return Number((brok + stt + other).toFixed(2));
}

export async function executeSimulatedOrder(params: {
  userId: string;
  strategyId?: string | null;
  strategyName?: string;
  symbol: string;
  exchange: 'NSE' | 'BSE';
  transactionType: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT' | 'SL' | 'SL-M';
  quantity: number;
  orderPrice?: number | null;
  stopLoss?: number | null;
  target?: number | null;
  trailingStopPct?: number | null;
  idempotencyKey?: string;
}) {
  const symbol = normalizeSymbol(params.symbol);
  const quote = await getQuote(symbol);
  const livePrice = Number(quote.price);
  if (!Number.isFinite(livePrice) || livePrice <= 0) {
    throw new AppError(422, 'quote_unavailable', `Market price unavailable for ${symbol}; paper order aborted.`);
  }

  const refPrice = params.orderType === 'LIMIT' && params.orderPrice ? params.orderPrice : livePrice;
  const slippageFactor = params.transactionType === 'BUY' ? 1.0005 : 0.9995;
  const execPrice = Number((refPrice * slippageFactor).toFixed(2));
  const orderValue = execPrice * params.quantity;
  const charges = estimatedCharges(orderValue, params.transactionType === 'SELL');
  const idempotencyKey = params.idempotencyKey ?? `paper:${params.userId}:${symbol}:${Date.now()}:${crypto.randomUUID().slice(0, 8)}`;

  const marketDataReference = {
    provider: quote.provider ?? 'Unknown',
    delay_seconds: quote.delay_seconds ?? null,
    market_state: quote.market_state ?? null,
    as_of: quote.as_of ?? null,
    is_stale: Boolean(quote.is_stale),
  };

  // Check if closing an opposite open position first
  const oppositeSide = params.transactionType === 'SELL' ? 'LONG' : 'SHORT';
  const openMatch = await TradingPosition.findOne({
    userId: params.userId,
    symbol,
    side: oppositeSide,
    positionStatus: 'OPEN',
    ...(params.strategyId ? { strategyId: params.strategyId } : {}),
  }).lean();

  const riskCheck = await validateOrderRisk({
    userId: params.userId,
    strategyId: params.strategyId,
    symbol,
    orderValue,
    isClosingOrder: Boolean(openMatch),
  });

  if (!riskCheck.allowed) {
    const rejectedOrder = await createSimulatedOrder({
      userId: params.userId,
      strategyId: params.strategyId,
      strategyName: params.strategyName,
      symbol,
      exchange: params.exchange,
      orderType: params.orderType,
      transactionType: params.transactionType,
      quantity: params.quantity,
      orderPrice: params.orderPrice ?? livePrice,
      executionPrice: null,
      charges: 0,
      orderStatus: 'REJECTED',
      rejectionReason: riskCheck.reason ?? 'Risk constraint violated',
      executionMode: 'PAPER',
      idempotencyKey,
      marketDataReference,
    });
    return { executed: false, reason: riskCheck.reason, order: rejectedOrder, position: null };
  }

  const order = await createSimulatedOrder({
    userId: params.userId,
    strategyId: params.strategyId,
    strategyName: params.strategyName,
    symbol,
    exchange: params.exchange,
    orderType: params.orderType,
    transactionType: params.transactionType,
    quantity: params.quantity,
    orderPrice: params.orderPrice ?? livePrice,
    executionPrice: execPrice,
    charges,
    orderStatus: 'EXECUTED',
    executionMode: 'PAPER',
    idempotencyKey,
    marketDataReference,
  });

  await recordTradingAudit({
    userId: params.userId,
    category: 'PAPER_ORDER',
    action: 'PAPER_ORDER_EXECUTED',
    message: `Paper ${params.transactionType} ${params.quantity} ${symbol} @ ₹${execPrice.toFixed(2)}`,
    details: { orderId: String((order as { _id: unknown })._id), symbol, charges },
    sseEvent: 'paper_order_executed',
  });

  let position = null;
  if (openMatch) {
    position = await closePaperPosition({
      userId: params.userId,
      positionId: String(openMatch._id),
      exitPrice: execPrice,
      exitCharges: charges,
      exitReason: 'ORDER_EXIT',
    });
  } else {
    position = await openPaperPosition({
      userId: params.userId,
      strategyId: params.strategyId,
      strategyName: params.strategyName,
      symbol,
      exchange: params.exchange,
      side: params.transactionType === 'BUY' ? 'LONG' : 'SHORT',
      quantity: params.quantity,
      entryPrice: execPrice,
      stopLoss: params.stopLoss ?? null,
      target: params.target ?? null,
      trailingStopPct: params.trailingStopPct ?? null,
      entryCharges: charges,
    });
  }

  return { executed: true, order, position };
}

export async function closePositionById(userId: string, positionId: string) {
  const pos = await TradingPosition.findOne({ _id: positionId, userId, positionStatus: 'OPEN' }).lean();
  if (!pos) throw new AppError(404, 'position_not_found', 'Open position not found');

  const quote = await getQuote(pos.symbol);
  const livePrice = Number(quote.price) || pos.currentPrice;
  const txType = pos.side === 'LONG' ? 'SELL' : 'BUY';
  const slip = txType === 'SELL' ? 0.9995 : 1.0005;
  const exitPrice = Number((livePrice * slip).toFixed(2));
  const charges = estimatedCharges(exitPrice * pos.quantity, txType === 'SELL');

  const order = await createSimulatedOrder({
    userId,
    strategyId: pos.strategyId ? String(pos.strategyId) : null,
    strategyName: pos.strategyName,
    symbol: pos.symbol,
    exchange: pos.exchange,
    orderType: 'MARKET',
    transactionType: txType,
    quantity: pos.quantity,
    orderPrice: livePrice,
    executionPrice: exitPrice,
    charges,
    orderStatus: 'EXECUTED',
    executionMode: 'PAPER',
    idempotencyKey: `close:${positionId}:${Date.now()}`,
  });

  const closed = await closePaperPosition({
    userId,
    positionId,
    exitPrice,
    exitCharges: charges,
    exitReason: 'MANUAL_EXIT',
  });
  return { order, position: closed };
}

export async function getPortfolioOverview(userId: string, refreshPrices = false) {
  const [riskConfig, strategies, positions, orders, executions] = await Promise.all([
    getOrCreateRiskConfig(userId),
    AlgoStrategy.find({ userId }).sort({ updatedAt: -1 }).lean(),
    TradingPosition.find({ userId }).sort({ updatedAt: -1 }).lean(),
    TradingOrder.find({ userId }).sort({ createdAt: -1 }).limit(60).lean(),
    StrategyExecution.find({ userId }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);

  let openPositions = positions.filter((p) => p.positionStatus === 'OPEN');
  if (refreshPrices && openPositions.length > 0) {
    const syms = [...new Set(openPositions.map((p) => p.symbol))];
    const qRes = await getQuotes(syms, { includeTechnicals: false }).catch(() => ({ quotes: [] }));
    const priceMap: Record<string, number> = {};
    for (const q of qRes.quotes) {
      if (q.price != null && Number.isFinite(Number(q.price))) {
        priceMap[q.symbol] = Number(q.price);
      }
    }
    const slTargetHits = await refreshOpenPositionsMarkToMarket(userId, priceMap);
    for (const hit of slTargetHits) {
      const targetPos = openPositions.find((p) => String(p._id) === hit.positionId);
      if (!targetPos) continue;
      const charges = estimatedCharges(hit.exitPrice * targetPos.quantity, targetPos.side === 'LONG');
      await createSimulatedOrder({
        userId,
        strategyId: targetPos.strategyId ? String(targetPos.strategyId) : null,
        strategyName: targetPos.strategyName,
        symbol: targetPos.symbol,
        exchange: targetPos.exchange,
        orderType: 'MARKET',
        transactionType: targetPos.side === 'LONG' ? 'SELL' : 'BUY',
        quantity: targetPos.quantity,
        orderPrice: hit.exitPrice,
        executionPrice: hit.exitPrice,
        charges,
        orderStatus: 'EXECUTED',
        executionMode: 'PAPER',
        idempotencyKey: `auto-exit:${hit.positionId}:${hit.exitReason}`,
      });
      await closePaperPosition({
        userId,
        positionId: hit.positionId,
        exitPrice: hit.exitPrice,
        exitCharges: charges,
        exitReason: hit.exitReason,
      });
    }
    const refreshed = await TradingPosition.find({ userId }).sort({ updatedAt: -1 }).lean();
    openPositions = refreshed.filter((p) => p.positionStatus === 'OPEN');
    positions.splice(0, positions.length, ...refreshed);
  }

  const closedPositions = positions.filter((p) => p.positionStatus === 'CLOSED');
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const todayRealized = closedPositions
    .filter((p) => p.closedAt && new Date(p.closedAt) >= startOfDay)
    .reduce((s, p) => s + Number(p.realizedPnL ?? 0), 0);
  const totalRealized = closedPositions.reduce((s, p) => s + Number(p.realizedPnL ?? 0), 0);
  const unrealized = openPositions.reduce((s, p) => s + Number(p.unrealizedPnL ?? 0), 0);
  const usedCapital = openPositions.reduce(
    (s, p) => s + Number(p.averageEntryPrice) * Number(p.quantity),
    0,
  );

  const initialVirtualCapital = Number(riskConfig.maximumCapital ?? 500_000);
  const availableCapital = Number(Math.max(0, initialVirtualCapital + totalRealized - usedCapital).toFixed(2));

  const wins = closedPositions.filter((p) => Number(p.realizedPnL ?? 0) > 0);
  const losses = closedPositions.filter((p) => Number(p.realizedPnL ?? 0) <= 0);
  const winRate = closedPositions.length > 0 ? Number(((wins.length / closedPositions.length) * 100).toFixed(2)) : 0;
  const avgWin = wins.length > 0 ? wins.reduce((s, p) => s + Number(p.realizedPnL ?? 0), 0) / wins.length : 0;
  const avgLoss = losses.length > 0 ? Math.abs(losses.reduce((s, p) => s + Number(p.realizedPnL ?? 0), 0)) / losses.length : 0;
  const avgRiskReward = avgLoss > 0 ? Number((avgWin / avgLoss).toFixed(2)) : null;

  // Compute simulated closed-trade max drawdown
  let equity = initialVirtualCapital;
  let peak = equity;
  let maxDrawdown = 0;
  for (const trade of [...closedPositions].reverse()) {
    equity += Number(trade.realizedPnL ?? 0);
    if (equity > peak) peak = equity;
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
  }

  const strategyBreakdown = strategies.map((strat) => {
    const sid = String(strat._id);
    const sClosed = closedPositions.filter((p) => String(p.strategyId) === sid);
    const sOpen = openPositions.filter((p) => String(p.strategyId) === sid);
    const sWins = sClosed.filter((p) => Number(p.realizedPnL ?? 0) > 0).length;
    return {
      strategyId: sid,
      strategyName: strat.strategyName,
      status: strat.status,
      executionMode: strat.executionMode,
      trades: sClosed.length,
      openPositions: sOpen.length,
      winRate: sClosed.length > 0 ? Number(((sWins / sClosed.length) * 100).toFixed(1)) : 0,
      realizedPnL: Number(sClosed.reduce((s, p) => s + Number(p.realizedPnL ?? 0), 0).toFixed(2)),
      unrealizedPnL: Number(sOpen.reduce((s, p) => s + Number(p.unrealizedPnL ?? 0), 0).toFixed(2)),
    };
  });

  return {
    metrics: {
      totalStrategies: strategies.length,
      activeStrategies: strategies.filter((s) => s.status === 'ACTIVE').length,
      pausedStrategies: strategies.filter((s) => s.status === 'PAUSED').length,
      paperStrategies: strategies.filter((s) => s.executionMode === 'PAPER').length,
      todayPnL: Number((todayRealized + unrealized).toFixed(2)),
      totalRealizedPnL: Number(totalRealized.toFixed(2)),
      unrealizedPnL: Number(unrealized.toFixed(2)),
      winRate,
      totalTrades: closedPositions.length,
      avgRiskReward,
      maxDrawdown: Number(maxDrawdown.toFixed(2)),
      initialVirtualCapital,
      availableVirtualCapital: availableCapital,
      usedCapital: Number(usedCapital.toFixed(2)),
    },
    riskConfig,
    openPositions,
    closedPositions: closedPositions.slice(0, 40),
    pendingOrders: orders.filter((o) => o.orderStatus === 'PENDING'),
    recentOrders: orders.slice(0, 40),
    executions,
    strategyBreakdown,
  };
}
