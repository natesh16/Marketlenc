import { TradingOrder } from '../models/TradingOrder.js';

export async function createSimulatedOrder(params: {
  userId: string;
  strategyId?: string | null;
  strategyName?: string;
  symbol: string;
  exchange: 'NSE' | 'BSE';
  orderType: 'MARKET' | 'LIMIT' | 'SL' | 'SL-M';
  transactionType: 'BUY' | 'SELL';
  quantity: number;
  orderPrice?: number | null;
  executionPrice?: number | null;
  charges?: number;
  orderStatus: 'PENDING' | 'EXECUTED' | 'REJECTED' | 'CANCELLED';
  rejectionReason?: string | null;
  executionMode?: 'PAPER' | 'LIVE';
  idempotencyKey: string;
  marketDataReference?: Record<string, unknown> | null;
}) {
  const existing = await TradingOrder.findOne({ idempotencyKey: params.idempotencyKey }).lean();
  if (existing) return existing;

  const doc = await TradingOrder.create({
    userId: params.userId,
    strategyId: params.strategyId ?? null,
    strategyName: params.strategyName ?? '',
    symbol: params.symbol,
    exchange: params.exchange,
    orderType: params.orderType,
    transactionType: params.transactionType,
    quantity: params.quantity,
    orderPrice: params.orderPrice ?? null,
    executionPrice: params.executionPrice ?? null,
    charges: params.charges ?? 0,
    orderStatus: params.orderStatus,
    rejectionReason: params.rejectionReason ?? null,
    executionMode: params.executionMode ?? 'PAPER',
    idempotencyKey: params.idempotencyKey,
    marketDataReference: params.marketDataReference ?? null,
    executedAt: params.orderStatus === 'EXECUTED' ? new Date() : null,
  });
  return doc.toObject();
}

export async function listOrders(userId: string, limit = 80) {
  return TradingOrder.find({ userId })
    .sort({ createdAt: -1 })
    .limit(Math.min(200, Math.max(1, limit)))
    .lean();
}
