import { AppError } from '../../middleware/errors.js';
import { visualizePythonAlgoStrategy } from '../../services/pythonClient.js';
import { AlgoStrategy } from '../models/AlgoStrategy.js';
import { StrategyExecution } from '../models/StrategyExecution.js';
import { StrategyTrade } from '../models/StrategyTrade.js';
import { TradingAuditLog } from '../models/TradingAuditLog.js';
import { TradingOrder } from '../models/TradingOrder.js';

export interface HistoryFilters {
  strategyName?: string;
  symbol?: string;
  exchange?: string;
  executionMode?: string;
  signalType?: string;
  tradeStatus?: string;
  startDate?: string;
  endDate?: string;
  pnlFilter?: 'all' | 'profit' | 'loss';
  page?: number;
  limit?: number;
}

export async function getHistorySummary(userId: string) {
  const [execStratIds, signalsCount, ordersCount, trades] = await Promise.all([
    StrategyExecution.distinct('strategyId', { userId }),
    StrategyExecution.countDocuments({ userId, signal: { $ne: 'HOLD' } }),
    TradingOrder.countDocuments({ userId }),
    StrategyTrade.find({ userId }).lean(),
  ]);

  const winningTrades = trades.filter((t) => Number(t.netPnL) > 0).length;
  const losingTrades = trades.filter((t) => Number(t.netPnL) <= 0).length;
  const totalRealizedPnL = Number(
    trades.reduce((sum, t) => sum + Number(t.netPnL ?? 0), 0).toFixed(2),
  );

  return {
    totalStrategiesExecuted: execStratIds.length,
    totalSignalsGenerated: signalsCount,
    totalOrdersCreated: ordersCount,
    totalCompletedTrades: trades.length,
    totalRealizedPnL,
    winningTrades,
    losingTrades,
  };
}

export async function listActivityHistory(userId: string, filters: HistoryFilters) {
  const page = Math.max(1, Number(filters.page ?? 1));
  const limit = Math.min(100, Math.max(1, Number(filters.limit ?? 30)));
  const skip = (page - 1) * limit;

  const execQuery: Record<string, unknown> = { userId };
  const orderQuery: Record<string, unknown> = { userId };
  const auditQuery: Record<string, unknown> = { userId };

  if (filters.symbol) {
    const sym = filters.symbol.trim().toUpperCase();
    execQuery.symbol = sym;
    orderQuery.symbol = sym;
    auditQuery['details.symbol'] = sym;
  }
  if (filters.exchange && ['NSE', 'BSE'].includes(filters.exchange.toUpperCase())) {
    execQuery.exchange = filters.exchange.toUpperCase();
    orderQuery.exchange = filters.exchange.toUpperCase();
  }
  if (filters.executionMode && ['PAPER', 'LIVE', 'BACKTEST'].includes(filters.executionMode.toUpperCase())) {
    execQuery.executionMode = filters.executionMode.toUpperCase();
    orderQuery.executionMode = filters.executionMode.toUpperCase();
  }
  if (filters.signalType && filters.signalType !== 'ALL') {
    execQuery.signal = filters.signalType;
  }
  if (filters.strategyName) {
    const rx = new RegExp(filters.strategyName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    execQuery.strategyName = rx;
    orderQuery.strategyName = rx;
  }
  if (filters.startDate || filters.endDate) {
    const range: Record<string, Date> = {};
    if (filters.startDate) range.$gte = new Date(filters.startDate);
    if (filters.endDate) {
      const end = new Date(filters.endDate);
      end.setHours(23, 59, 59, 999);
      range.$lte = end;
    }
    execQuery.createdAt = range;
    orderQuery.createdAt = range;
    auditQuery.createdAt = range;
  }

  const [executions, orders, audits] = await Promise.all([
    StrategyExecution.find(execQuery).sort({ createdAt: -1 }).limit(80).lean(),
    TradingOrder.find(orderQuery).sort({ createdAt: -1 }).limit(80).lean(),
    TradingAuditLog.find(auditQuery).sort({ createdAt: -1 }).limit(80).lean(),
  ]);

  const items: Array<Record<string, unknown>> = [];

  for (const ex of executions) {
    items.push({
      id: String(ex._id),
      executionId: String(ex._id),
      source: 'EXECUTION',
      timestamp: ex.createdAt,
      strategyName: ex.strategyName || 'Strategy',
      symbol: ex.symbol,
      exchange: ex.exchange,
      eventType: ex.signal === 'HOLD' ? 'Strategy Evaluated' : `${ex.signal} Signal Generated`,
      signal: ex.signal,
      executionPrice: ex.entryPrice ?? ex.exitPrice ?? null,
      quantity: null,
      orderStatus: ex.executionResult,
      realizedPnL: ex.realizedPnL ?? null,
      executionMode: ex.executionMode ?? 'PAPER',
    });
  }

  for (const ord of orders) {
    items.push({
      id: String(ord._id),
      executionId: null,
      source: 'ORDER',
      timestamp: ord.createdAt,
      strategyName: ord.strategyName || 'Manual Paper Trade',
      symbol: ord.symbol,
      exchange: ord.exchange,
      eventType: `Order ${ord.orderStatus}`,
      signal: ord.transactionType,
      executionPrice: ord.executionPrice ?? ord.orderPrice ?? null,
      quantity: ord.quantity,
      orderStatus: ord.orderStatus,
      realizedPnL: null,
      executionMode: ord.executionMode,
    });
  }

  for (const aud of audits) {
    if (filters.signalType && filters.signalType !== 'ALL') continue;
    const details = (aud.details ?? {}) as Record<string, unknown>;
    items.push({
      id: String(aud._id),
      executionId: null,
      source: 'AUDIT',
      timestamp: aud.createdAt,
      strategyName: String(details.strategyName ?? aud.category),
      symbol: String(details.symbol ?? '—'),
      exchange: 'NSE',
      eventType: aud.action,
      signal: String(details.signal ?? '—'),
      executionPrice: null,
      quantity: null,
      orderStatus: aud.severity.toUpperCase(),
      realizedPnL: details.realizedPnL != null ? Number(details.realizedPnL) : null,
      executionMode: 'PAPER',
      message: aud.message,
    });
  }

  items.sort((a, b) => new Date(String(b.timestamp)).getTime() - new Date(String(a.timestamp)).getTime());

  const total = items.length;
  return {
    items: items.slice(skip, skip + limit),
    total,
    page,
    limit,
  };
}

export async function listCompletedTrades(userId: string, filters: HistoryFilters) {
  const page = Math.max(1, Number(filters.page ?? 1));
  const limit = Math.min(100, Math.max(1, Number(filters.limit ?? 25)));
  const skip = (page - 1) * limit;

  const query: Record<string, unknown> = { userId };
  if (filters.symbol) query.symbol = filters.symbol.trim().toUpperCase();
  if (filters.exchange && ['NSE', 'BSE'].includes(filters.exchange.toUpperCase())) {
    query.exchange = filters.exchange.toUpperCase();
  }
  if (filters.executionMode && ['BACKTEST', 'PAPER', 'LIVE'].includes(filters.executionMode.toUpperCase())) {
    query.executionMode = filters.executionMode.toUpperCase();
  }
  if (filters.strategyName) {
    query.strategyName = new RegExp(filters.strategyName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (filters.pnlFilter === 'profit') query.netPnL = { $gt: 0 };
  if (filters.pnlFilter === 'loss') query.netPnL = { $lte: 0 };
  if (filters.startDate || filters.endDate) {
    const range: Record<string, Date> = {};
    if (filters.startDate) range.$gte = new Date(filters.startDate);
    if (filters.endDate) {
      const end = new Date(filters.endDate);
      end.setHours(23, 59, 59, 999);
      range.$lte = end;
    }
    query.exitDate = range;
  }

  const [trades, total] = await Promise.all([
    StrategyTrade.find(query).sort({ exitDate: -1 }).skip(skip).limit(limit).lean(),
    StrategyTrade.countDocuments(query),
  ]);

  return { trades, total, page, limit };
}

export async function getExecutionRecordAndTimeline(userId: string, executionId: string) {
  const exec = await StrategyExecution.findOne({ _id: executionId, userId }).lean();
  if (!exec) throw new AppError(404, 'execution_not_found', 'Execution record not found');

  const storedTimeline = Array.isArray(exec.timeline) && exec.timeline.length > 0
    ? exec.timeline
    : [
        {
          time: exec.signalTimestamp ?? exec.createdAt,
          event: `Strategy evaluated (${exec.symbol})`,
          detail: `Signal: ${exec.signal}`,
        },
        {
          time: exec.createdAt,
          event: `Execution result: ${exec.executionResult}`,
          detail: exec.errorDetails ?? undefined,
        },
      ];

  return { execution: exec, timeline: storedTimeline };
}

export async function getTradeChartReconstruction(userId: string, tradeId: string) {
  const trade = await StrategyTrade.findOne({ _id: tradeId, userId }).lean();
  if (!trade) throw new AppError(404, 'trade_not_found', 'Trade record not found');

  // Strictly reproduce the strategy snapshot that was active at trade time — never the latest mutated strategy.
  let snapshot = trade.strategySnapshot as Record<string, unknown> | null;
  if (!snapshot && trade.strategyId) {
    const fallback = await AlgoStrategy.findById(trade.strategyId).lean();
    if (fallback) snapshot = fallback as unknown as Record<string, unknown>;
  }
  if (!snapshot) {
    snapshot = {
      strategyName: trade.strategyName,
      exchange: trade.exchange,
      timeframe: trade.timeframe,
      direction: trade.side === 'SHORT' ? 'SHORT' : 'LONG',
      strategyConfig: { indicators: ['ema_9', 'ema_20'] },
      entryConditions: { logic: 'AND', conditions: [] },
      exitConditions: { logic: 'OR', conditions: [] },
    };
  }

  const entryIso = new Date(trade.entryDate).toISOString().slice(0, 10);
  const exitIso = new Date(trade.exitDate).toISOString().slice(0, 10);
  const startWindow = new Date(new Date(trade.entryDate).getTime() - 5 * 86_400_000).toISOString().slice(0, 10);

  const viz = await visualizePythonAlgoStrategy({
    symbol: trade.symbol,
    exchange: trade.exchange,
    timeframe: trade.timeframe || '5m',
    startDate: startWindow,
    endDate: exitIso,
    mode: 'signals',
    strategy: snapshot,
  });

  const markers = [
    {
      time: new Date(trade.entryDate).toISOString(),
      position: trade.side === 'SHORT' ? 'aboveBar' : 'belowBar',
      color: '#10b981',
      shape: trade.side === 'SHORT' ? 'arrowDown' : 'arrowUp',
      text: `${trade.side === 'SHORT' ? 'SELL' : 'BUY'} @ ${trade.entryPrice}`,
    },
    {
      time: new Date(trade.exitDate).toISOString(),
      position: trade.side === 'SHORT' ? 'belowBar' : 'aboveBar',
      color: trade.netPnL >= 0 ? '#2563eb' : '#ef4444',
      shape: trade.side === 'SHORT' ? 'arrowUp' : 'arrowDown',
      text: `EXIT (${trade.exitReason}) ${trade.netPnL >= 0 ? '+' : ''}${trade.netPnL}`,
    },
  ];

  return {
    trade,
    strategySnapshot: snapshot,
    tradePeriod: { entryDate: entryIso, exitDate: exitIso },
    chartData: {
      ...viz,
      markers,
    },
  };
}
