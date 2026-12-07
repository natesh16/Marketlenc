import { AppError } from '../../middleware/errors.js';
import { runPythonAlgoBacktest, runPythonAlgoOptimize, visualizePythonAlgoStrategy } from '../../services/pythonClient.js';
import { normalizeSymbol } from '../../utils/symbols.js';
import { AlgoStrategy } from '../models/AlgoStrategy.js';
import { BacktestRun } from '../models/BacktestRun.js';
import { backtestRequestSchema, optimizeRequestSchema } from '../validators/algoValidators.js';
import { recordTradingAudit } from './TradingAuditService.js';

export async function runStrategyBacktest(userId: string, rawBody: unknown) {
  const parsed = backtestRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new AppError(400, 'invalid_backtest_request', details);
  }
  const body = parsed.data;
  const symbol = normalizeSymbol(body.symbol);

  let strategyDoc: Record<string, unknown> | null = null;
  if (body.strategyId) {
    strategyDoc = await AlgoStrategy.findOne({ _id: body.strategyId, userId }).lean();
    if (!strategyDoc) throw new AppError(404, 'strategy_not_found', 'Selected strategy not found');
  } else if (body.strategy) {
    strategyDoc = body.strategy;
  } else {
    throw new AppError(400, 'strategy_required', 'Provide either strategyId or inline strategy definition');
  }

  const strategyName = String(strategyDoc.strategyName ?? 'Custom Backtest');

  try {
    const pyRes = await runPythonAlgoBacktest({
      ...body,
      symbol,
      strategy: strategyDoc,
    });

    const saved = await BacktestRun.create({
      strategyId: body.strategyId ?? null,
      strategyName,
      userId,
      symbol,
      exchange: body.exchange,
      timeframe: body.timeframe,
      historicalPeriod: {
        startDate: body.startDate ?? null,
        endDate: body.endDate ?? null,
      },
      initialCapital: body.initialCapital,
      transactionCostConfiguration: {
        brokeragePct: body.brokeragePct,
        brokerageCap: body.brokerageCap,
        slippageBps: body.slippageBps,
        sttPct: body.sttPct,
      },
      executionAssumptions: {
        positionSizing: body.positionSizing,
        capitalPct: body.capitalPct,
        fixedQty: body.fixedQty,
        stopLossPct: body.stopLossPct ?? null,
        targetPct: body.targetPct ?? null,
        trailingStopPct: body.trailingStopPct ?? null,
        fillRule: 'next_bar_open_with_slippage',
      },
      performanceMetrics: pyRes.performance_metrics ?? {},
      tradeResults: (pyRes.trade_results as unknown[]) ?? [],
      equityCurve: (pyRes.equity_curve as unknown[]) ?? [],
      drawdownCurve: (pyRes.drawdown_curve as unknown[]) ?? [],
      monthlyReturns: (pyRes.monthly_returns as unknown[]) ?? [],
      markers: (pyRes.markers as unknown[]) ?? [],
      candles: (pyRes.candles as unknown[]) ?? [],
      dataQuality: pyRes.data_quality ?? {},
      disclaimer: String(pyRes.disclaimer ?? ''),
      executionStatus: 'COMPLETED',
    });

    if (body.strategyId) {
      await AlgoStrategy.updateOne(
        { _id: body.strategyId, userId },
        {
          $set: {
            lastBacktestSummary: pyRes.performance_metrics ?? {},
            executionStatus: 'READY',
          },
        },
      );
    }

    await recordTradingAudit({
      userId,
      category: 'BACKTEST',
      action: 'BACKTEST_COMPLETED',
      message: `Backtested "${strategyName}" on ${symbol} (${body.timeframe})`,
      details: {
        backtestId: String(saved._id),
        netReturnPct: (pyRes.performance_metrics as Record<string, unknown> | undefined)?.net_return_pct,
      },
    });
    return saved.toObject();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Backtest execution failed';
    await BacktestRun.create({
      strategyId: body.strategyId ?? null,
      strategyName,
      userId,
      symbol,
      exchange: body.exchange,
      timeframe: body.timeframe,
      historicalPeriod: {
        startDate: body.startDate ?? null,
        endDate: body.endDate ?? null,
      },
      initialCapital: body.initialCapital,
      executionStatus: 'FAILED',
      errorMessage: message,
    });
    throw error;
  }
}

export async function runStrategyOptimization(userId: string, rawBody: unknown) {
  const parsed = optimizeRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new AppError(400, 'invalid_optimize_request', details);
  }
  const body = parsed.data;
  const symbol = normalizeSymbol(body.symbol);

  let strategyDoc: Record<string, unknown> | null = null;
  if (body.strategyId) {
    strategyDoc = await AlgoStrategy.findOne({ _id: body.strategyId, userId }).lean();
    if (!strategyDoc) throw new AppError(404, 'strategy_not_found', 'Selected strategy not found');
  } else if (body.strategy) {
    strategyDoc = body.strategy;
  } else {
    throw new AppError(400, 'strategy_required', 'Provide either strategyId or inline strategy definition');
  }

  return runPythonAlgoOptimize({
    ...body,
    symbol,
    strategy: strategyDoc,
  });
}

export async function listBacktestRuns(userId: string, limit = 25) {
  return BacktestRun.find({ userId })
    .select('-candles -equityCurve -drawdownCurve -tradeResults -markers')
    .sort({ createdAt: -1 })
    .limit(Math.min(100, Math.max(1, limit)))
    .lean();
}

export async function getBacktestRunById(userId: string, backtestId: string) {
  const doc = await BacktestRun.findOne({ _id: backtestId, userId }).lean();
  if (!doc) throw new AppError(404, 'backtest_not_found', 'Backtest run not found');
  return doc;
}

export async function visualizeStrategy(
  userId: string,
  input: {
    strategyId?: string;
    symbol: string;
    exchange?: 'NSE' | 'BSE';
    timeframe?: string;
    startDate?: string | null;
    endDate?: string | null;
    mode?: 'signals' | 'backtest';
    initialCapital?: number;
    strategy?: Record<string, unknown>;
  },
) {
  const symbol = normalizeSymbol(input.symbol);
  let strategyDoc: Record<string, unknown> | null = input.strategy ?? null;
  if (!strategyDoc && input.strategyId) {
    strategyDoc = await AlgoStrategy.findOne({ _id: input.strategyId, userId }).lean();
  }
  if (!strategyDoc) {
    throw new AppError(400, 'strategy_required', 'Provide a strategyId or strategy configuration to visualize');
  }
  return visualizePythonAlgoStrategy({
    symbol,
    exchange: input.exchange ?? (strategyDoc.exchange as string) ?? 'NSE',
    timeframe: input.timeframe ?? (strategyDoc.timeframe as string) ?? '5m',
    startDate: input.startDate ?? null,
    endDate: input.endDate ?? null,
    mode: input.mode ?? 'signals',
    initialCapital: input.initialCapital ?? 100_000,
    strategy: strategyDoc,
  });
}
