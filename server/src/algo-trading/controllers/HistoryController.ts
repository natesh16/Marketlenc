import { asyncHandler } from '../../middleware/errors.js';
import {
  getExecutionRecordAndTimeline,
  getHistorySummary,
  getTradeChartReconstruction,
  listActivityHistory,
  listCompletedTrades,
} from '../services/AlgoHistoryService.js';

export const getHistorySummaryHandler = asyncHandler(async (req, res) => {
  const summary = await getHistorySummary(req.user!.id);
  res.json({ summary });
});

export const listHistoryHandler = asyncHandler(async (req, res) => {
  const data = await listActivityHistory(req.user!.id, {
    strategyName: typeof req.query.strategyName === 'string' ? req.query.strategyName : undefined,
    symbol: typeof req.query.symbol === 'string' ? req.query.symbol : undefined,
    exchange: typeof req.query.exchange === 'string' ? req.query.exchange : undefined,
    executionMode: typeof req.query.executionMode === 'string' ? req.query.executionMode : undefined,
    signalType: typeof req.query.signalType === 'string' ? req.query.signalType : undefined,
    startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
    endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 30,
  });
  res.json(data);
});

export const listHistoryTradesHandler = asyncHandler(async (req, res) => {
  const pnlRaw = typeof req.query.pnlFilter === 'string' ? req.query.pnlFilter : 'all';
  const pnlFilter = pnlRaw === 'profit' || pnlRaw === 'loss' ? pnlRaw : 'all';
  const data = await listCompletedTrades(req.user!.id, {
    strategyName: typeof req.query.strategyName === 'string' ? req.query.strategyName : undefined,
    symbol: typeof req.query.symbol === 'string' ? req.query.symbol : undefined,
    exchange: typeof req.query.exchange === 'string' ? req.query.exchange : undefined,
    executionMode: typeof req.query.executionMode === 'string' ? req.query.executionMode : undefined,
    startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
    endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
    pnlFilter,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 25,
  });
  res.json(data);
});

export const getHistoryExecutionHandler = asyncHandler(async (req, res) => {
  const data = await getExecutionRecordAndTimeline(req.user!.id, req.params.executionId);
  res.json(data);
});

export const getHistoryTradeChartHandler = asyncHandler(async (req, res) => {
  const data = await getTradeChartReconstruction(req.user!.id, req.params.tradeId);
  res.json(data);
});
