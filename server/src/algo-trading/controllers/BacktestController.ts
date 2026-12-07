import { AppError, asyncHandler } from '../../middleware/errors.js';
import {
  getBacktestRunById,
  listBacktestRuns,
  runStrategyBacktest,
  runStrategyOptimization,
  visualizeStrategy,
} from '../services/BacktestService.js';
import { getStrategyById } from '../services/StrategyService.js';
import { runPythonSmaScanner } from '../../services/pythonClient.js';
import { runUpstoxSmaScanner } from '../services/UpstoxSmaScanner.js';

export const runBacktestHandler = asyncHandler(async (req, res) => {
  const run = await runStrategyBacktest(req.user!.id, req.body);
  res.status(201).json({ run });
});

export const optimizeBacktestHandler = asyncHandler(async (req, res) => {
  const result = await runStrategyOptimization(req.user!.id, req.body);
  res.json(result);
});

export const listBacktestsHandler = asyncHandler(async (req, res) => {
  const limit = Number(req.query.limit ?? 25);
  const runs = await listBacktestRuns(req.user!.id, Number.isFinite(limit) ? limit : 25);
  res.json({ runs });
});

export const getBacktestHandler = asyncHandler(async (req, res) => {
  const run = await getBacktestRunById(req.user!.id, req.params.id);
  res.json({ run });
});

export const visualizeStrategyHandler = asyncHandler(async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const data = await visualizeStrategy(req.user!.id, {
    strategyId: typeof body.strategyId === 'string' ? body.strategyId : req.params.id,
    symbol: String(body.symbol ?? 'RELIANCE'),
    exchange: body.exchange === 'BSE' ? 'BSE' : 'NSE',
    timeframe: typeof body.timeframe === 'string' ? body.timeframe : undefined,
    startDate: typeof body.startDate === 'string' ? body.startDate : null,
    endDate: typeof body.endDate === 'string' ? body.endDate : null,
    mode: body.mode === 'backtest' ? 'backtest' : 'signals',
    initialCapital: body.initialCapital ? Number(body.initialCapital) : undefined,
    strategy: (body.strategy as Record<string, unknown> | undefined) ?? undefined,
  });
  res.json(data);
});

export const getStrategyChartDataHandler = asyncHandler(async (req, res) => {
  const strat = await getStrategyById(req.user!.id, req.params.id);
  const symbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
    ? req.query.symbol.trim().toUpperCase()
    : strat.symbols[0] ?? 'RELIANCE';
  const data = await visualizeStrategy(req.user!.id, {
    strategyId: req.params.id,
    symbol,
    exchange: strat.exchange,
    timeframe: typeof req.query.timeframe === 'string' ? req.query.timeframe : strat.timeframe,
    startDate: typeof req.query.startDate === 'string' ? req.query.startDate : null,
    endDate: typeof req.query.endDate === 'string' ? req.query.endDate : null,
    mode: req.query.mode === 'backtest' ? 'backtest' : 'signals',
  });
  res.json({ strategy: strat, ...data });
});

export const runStrategyBacktestByIdHandler = asyncHandler(async (req, res) => {
  const strat = await getStrategyById(req.user!.id, req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const run = await runStrategyBacktest(req.user!.id, {
    ...body,
    strategyId: req.params.id,
    symbol: typeof body.symbol === 'string' ? body.symbol : strat.symbols[0] ?? 'RELIANCE',
    exchange: body.exchange ?? strat.exchange,
    timeframe: body.timeframe ?? strat.timeframe,
  });
  res.status(201).json({ run });
});

export const runSmaScannerHandler = asyncHandler(async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const shortSma = Number(body.shortSma ?? 6);
  const longSma = Number(body.longSma ?? 30);
  const lookbackDays = Number(body.lookbackDays ?? 10);
  const maxStocks = Number(body.maxStocks ?? 100);
  if (!Number.isFinite(shortSma) || !Number.isFinite(longSma) || shortSma < 1 || shortSma >= longSma) {
    throw new AppError(400, 'invalid_parameters', 'Short SMA must be at least 1 and strictly less than Long SMA');
  }
  const params = {
    shortSma: Math.round(shortSma),
    longSma: Math.round(longSma),
    lookbackDays: Math.min(90, Math.max(1, Math.round(Number.isFinite(lookbackDays) ? lookbackDays : 10))),
    maxStocks: Math.min(100, Math.max(1, Math.round(Number.isFinite(maxStocks) ? maxStocks : 100))),
  };
  let result;
  try {
    result = await runPythonSmaScanner(params);
  } catch (error) {
    if (!(error instanceof AppError) || !['python_unavailable', 'python_timeout', 'python_service_error'].includes(error.code)) throw error;
    try {
      result = await runUpstoxSmaScanner(params);
    } catch (fallbackError) {
      if (fallbackError instanceof AppError && fallbackError.code === 'upstox_not_configured') throw error;
      throw fallbackError;
    }
  }
  res.json(result);
});
