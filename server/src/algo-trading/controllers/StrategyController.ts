import { asyncHandler } from '../../middleware/errors.js';
import {
  archiveStrategy,
  createFromTemplate,
  createStrategy,
  deleteStrategy,
  duplicateStrategy,
  getStrategyAnalytics,
  getStrategyById,
  listStrategies,
  setStrategyStatus,
  updateStrategy,
} from '../services/StrategyService.js';
import { evaluateAndExecuteStrategy } from '../services/StrategyExecutionService.js';
import { EXAMPLE_STRATEGY_TEMPLATES } from '../utils/templates.js';

export const getTemplatesHandler = asyncHandler(async (_req, res) => {
  res.json({ templates: EXAMPLE_STRATEGY_TEMPLATES });
});

export const listStrategiesHandler = asyncHandler(async (req, res) => {
  const includeArchived = req.query.includeArchived === 'true';
  const strategies = await listStrategies(req.user!.id, includeArchived);
  res.json({ strategies });
});

export const getStrategyHandler = asyncHandler(async (req, res) => {
  const strategy = await getStrategyById(req.user!.id, req.params.id);
  res.json({ strategy });
});

export const createStrategyHandler = asyncHandler(async (req, res) => {
  const strategy = await createStrategy(req.user!.id, req.body);
  res.status(201).json({ strategy });
});

export const cloneTemplateHandler = asyncHandler(async (req, res) => {
  const strategy = await createFromTemplate(req.user!.id, req.params.key);
  res.status(201).json({ strategy });
});

export const updateStrategyHandler = asyncHandler(async (req, res) => {
  const strategy = await updateStrategy(req.user!.id, req.params.id, req.body);
  res.json({ strategy });
});

export const duplicateStrategyHandler = asyncHandler(async (req, res) => {
  const strategy = await duplicateStrategy(req.user!.id, req.params.id);
  res.status(201).json({ strategy });
});

export const activateStrategyHandler = asyncHandler(async (req, res) => {
  const strategy = await setStrategyStatus(req.user!.id, req.params.id, 'ACTIVE');
  res.json({ strategy });
});

export const pauseStrategyHandler = asyncHandler(async (req, res) => {
  const strategy = await setStrategyStatus(req.user!.id, req.params.id, 'PAUSED');
  res.json({ strategy });
});

export const stopStrategyHandler = asyncHandler(async (req, res) => {
  const strategy = await setStrategyStatus(req.user!.id, req.params.id, 'STOPPED');
  res.json({ strategy });
});

export const deleteStrategyHandler = asyncHandler(async (req, res) => {
  const result = await deleteStrategy(req.user!.id, req.params.id);
  res.json(result);
});

export const archiveStrategyHandler = asyncHandler(async (req, res) => {
  const strategy = await archiveStrategy(req.user!.id, req.params.id);
  res.json({ strategy });
});

export const getStrategyAnalyticsHandler = asyncHandler(async (req, res) => {
  const data = await getStrategyAnalytics(req.user!.id, req.params.id);
  res.json(data);
});

export const evaluateStrategiesNowHandler = asyncHandler(async (req, res) => {
  const strategyId = typeof req.body?.strategyId === 'string' ? req.body.strategyId : undefined;
  const result = await evaluateAndExecuteStrategy(req.user!.id, strategyId);
  res.json(result);
});
