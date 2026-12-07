import { AppError } from '../../middleware/errors.js';
import { AlgoStrategy } from '../models/AlgoStrategy.js';
import { StrategyExecution } from '../models/StrategyExecution.js';
import { StrategyTrade } from '../models/StrategyTrade.js';
import { StrategyVersion } from '../models/StrategyVersion.js';
import { TradingOrder } from '../models/TradingOrder.js';
import { TradingPosition } from '../models/TradingPosition.js';
import { EXAMPLE_STRATEGY_TEMPLATES } from '../utils/templates.js';
import { validateAndNormalizeStrategyInput } from './StrategyValidationService.js';
import { recordTradingAudit } from './TradingAuditService.js';

function buildSnapshot(doc: Record<string, unknown>) {
  return {
    strategyName: doc.strategyName,
    description: doc.description ?? '',
    exchange: doc.exchange ?? 'NSE',
    segment: doc.segment ?? 'EQUITY',
    symbols: doc.symbols ?? [],
    timeframe: doc.timeframe ?? '5m',
    direction: doc.direction ?? 'LONG',
    strategyConfig: doc.strategyConfig ?? {},
    entryConditions: doc.entryConditions ?? {},
    exitConditions: doc.exitConditions ?? {},
    riskConfiguration: doc.riskConfiguration ?? {},
    executionMode: doc.executionMode ?? 'PAPER',
  };
}

async function createVersionSnapshot(strategyDoc: { _id: unknown; userId: string; currentVersion?: number } & Record<string, unknown>, version: number) {
  const ver = await StrategyVersion.create({
    strategyId: strategyDoc._id,
    userId: strategyDoc.userId,
    version,
    snapshot: buildSnapshot(strategyDoc),
  });
  await AlgoStrategy.updateOne(
    { _id: strategyDoc._id },
    { $set: { currentVersion: version, currentVersionId: ver._id } },
  );
  return ver;
}

export async function listStrategies(userId: string, includeArchived = false) {
  const filter: Record<string, unknown> = { userId };
  if (!includeArchived) filter.archived = { $ne: true };
  return AlgoStrategy.find(filter).sort({ updatedAt: -1 }).lean();
}

export async function getStrategyById(userId: string, strategyId: string) {
  const doc = await AlgoStrategy.findOne({ _id: strategyId, userId }).lean();
  if (!doc) throw new AppError(404, 'strategy_not_found', 'Strategy not found');
  return doc;
}

export async function createStrategy(userId: string, rawInput: unknown) {
  const clean = validateAndNormalizeStrategyInput(rawInput, false);
  const doc = await AlgoStrategy.create({
    ...clean,
    userId,
    status: 'DRAFT',
    executionStatus: 'READY',
    currentVersion: 1,
    liveAuthorized: false,
  });
  const ver = await createVersionSnapshot(doc.toObject() as Record<string, unknown> & { _id: unknown; userId: string }, 1);
  await recordTradingAudit({
    userId,
    category: 'STRATEGY',
    action: 'STRATEGY_CREATED',
    message: `Created strategy "${doc.strategyName}" v1 (${doc.executionMode})`,
    details: { strategyId: String(doc._id), versionId: String(ver._id), symbols: doc.symbols, timeframe: doc.timeframe },
  });
  return { ...doc.toObject(), currentVersion: 1, currentVersionId: ver._id };
}

export async function createFromTemplate(userId: string, templateKey: string) {
  const tpl = EXAMPLE_STRATEGY_TEMPLATES.find((t) => t.key === templateKey);
  if (!tpl) throw new AppError(404, 'template_not_found', 'Strategy template not found');
  const { key: _key, ...rest } = tpl;
  const doc = await AlgoStrategy.create({
    ...rest,
    userId,
    status: 'DRAFT',
    executionStatus: 'READY',
    currentVersion: 1,
    liveAuthorized: false,
  });
  const ver = await createVersionSnapshot(doc.toObject() as Record<string, unknown> & { _id: unknown; userId: string }, 1);
  await recordTradingAudit({
    userId,
    category: 'STRATEGY',
    action: 'STRATEGY_TEMPLATE_CLONED',
    message: `Created example strategy from template "${doc.strategyName}"`,
    details: { strategyId: String(doc._id), versionId: String(ver._id), templateKey },
  });
  return { ...doc.toObject(), currentVersion: 1, currentVersionId: ver._id };
}

export async function updateStrategy(userId: string, strategyId: string, rawInput: unknown) {
  const existing = await AlgoStrategy.findOne({ _id: strategyId, userId });
  if (!existing) throw new AppError(404, 'strategy_not_found', 'Strategy not found');

  const clean = validateAndNormalizeStrategyInput(rawInput, true);
  Object.assign(existing, clean);
  if (clean.executionMode && clean.executionMode !== 'LIVE') {
    existing.liveAuthorized = false;
    existing.liveAuthorizedAt = null;
  }
  const nextVer = Number(existing.currentVersion ?? 1) + 1;
  existing.currentVersion = nextVer;
  await existing.save();
  const ver = await createVersionSnapshot(existing.toObject() as Record<string, unknown> & { _id: unknown; userId: string }, nextVer);

  await recordTradingAudit({
    userId,
    category: 'STRATEGY',
    action: 'STRATEGY_MODIFIED',
    message: `Updated strategy "${existing.strategyName}" (v${nextVer})`,
    details: { strategyId: String(existing._id), versionId: String(ver._id), version: nextVer },
  });
  return { ...existing.toObject(), currentVersionId: ver._id };
}

export async function duplicateStrategy(userId: string, strategyId: string) {
  const src = await AlgoStrategy.findOne({ _id: strategyId, userId }).lean();
  if (!src) throw new AppError(404, 'strategy_not_found', 'Strategy not found');

  const doc = await AlgoStrategy.create({
    userId,
    strategyName: `${src.strategyName} (Copy)`.slice(0, 120),
    description: src.description,
    exchange: src.exchange,
    segment: src.segment,
    symbols: src.symbols,
    timeframe: src.timeframe,
    direction: src.direction,
    strategyConfig: src.strategyConfig,
    entryConditions: src.entryConditions,
    exitConditions: src.exitConditions,
    riskConfiguration: src.riskConfiguration,
    executionMode: src.executionMode === 'LIVE' ? 'PAPER' : src.executionMode,
    status: 'DRAFT',
    executionStatus: 'READY',
    currentVersion: 1,
    isTemplate: false,
    liveAuthorized: false,
  });
  const ver = await createVersionSnapshot(doc.toObject() as Record<string, unknown> & { _id: unknown; userId: string }, 1);
  return { ...doc.toObject(), currentVersionId: ver._id };
}

export async function setStrategyStatus(
  userId: string,
  strategyId: string,
  nextStatus: 'ACTIVE' | 'PAUSED' | 'STOPPED',
) {
  const doc = await AlgoStrategy.findOne({ _id: strategyId, userId });
  if (!doc) throw new AppError(404, 'strategy_not_found', 'Strategy not found');

  if (nextStatus === 'ACTIVE' && doc.executionMode === 'LIVE' && !doc.liveAuthorized) {
    throw new AppError(
      403,
      'live_not_authorized',
      'Live trading is disabled by default. Complete explicit live authorization in Broker Connection before activating a LIVE strategy.',
    );
  }

  // Prevent duplicate active running state if already running in the same mode.
  if (nextStatus === 'ACTIVE' && doc.status === 'ACTIVE') {
    return doc.toObject();
  }

  doc.status = nextStatus;
  doc.executionStatus =
    nextStatus === 'ACTIVE'
      ? doc.executionMode === 'LIVE'
        ? 'LIVE_RUNNING'
        : 'PAPER_RUNNING'
      : nextStatus === 'PAUSED'
        ? 'PAUSED'
        : 'STOPPED';
  await doc.save();

  const action =
    nextStatus === 'ACTIVE'
      ? 'STRATEGY_ACTIVATED'
      : nextStatus === 'PAUSED'
        ? 'STRATEGY_PAUSED'
        : 'STRATEGY_STOPPED';
  await recordTradingAudit({
    userId,
    category: 'STRATEGY',
    action,
    message: `Strategy "${doc.strategyName}" ${nextStatus.toLowerCase()}`,
    details: { strategyId: String(doc._id), executionMode: doc.executionMode, executionStatus: doc.executionStatus },
    sseEvent: action.toLowerCase(),
  });
  return doc.toObject();
}

export async function archiveStrategy(userId: string, strategyId: string) {
  const doc = await AlgoStrategy.findOneAndUpdate(
    { _id: strategyId, userId },
    { $set: { archived: true, status: 'STOPPED', executionStatus: 'STOPPED' } },
    { new: true },
  ).lean();
  if (!doc) throw new AppError(404, 'strategy_not_found', 'Strategy not found');
  await recordTradingAudit({
    userId,
    category: 'STRATEGY',
    action: 'STRATEGY_ARCHIVED',
    message: `Archived strategy "${doc.strategyName}"`,
    details: { strategyId },
  });
  return doc;
}

export async function deleteStrategy(userId: string, strategyId: string) {
  const deleted = await AlgoStrategy.findOneAndDelete({ _id: strategyId, userId }).lean();
  if (!deleted) throw new AppError(404, 'strategy_not_found', 'Strategy not found');
  await recordTradingAudit({
    userId,
    category: 'STRATEGY',
    action: 'STRATEGY_DELETED',
    message: `Deleted strategy "${deleted.strategyName}"`,
    details: { strategyId },
  });
  return { deleted: true, strategyId };
}

export async function getStrategyAnalytics(userId: string, strategyId: string) {
  const strategy = await getStrategyById(userId, strategyId);
  const [executions, orders, positions, trades, versions] = await Promise.all([
    StrategyExecution.find({ userId, strategyId }).sort({ createdAt: -1 }).limit(50).lean(),
    TradingOrder.find({ userId, strategyId }).sort({ createdAt: -1 }).limit(50).lean(),
    TradingPosition.find({ userId, strategyId }).sort({ updatedAt: -1 }).limit(50).lean(),
    StrategyTrade.find({ userId, strategyId }).sort({ exitDate: -1 }).limit(50).lean(),
    StrategyVersion.find({ userId, strategyId }).sort({ version: -1 }).limit(10).lean(),
  ]);
  const closed = positions.filter((p) => p.positionStatus === 'CLOSED');
  const wins = closed.filter((p) => Number(p.realizedPnL) > 0).length;
  const realizedPnL = closed.reduce((s, p) => s + Number(p.realizedPnL ?? 0), 0);
  const unrealizedPnL = positions
    .filter((p) => p.positionStatus === 'OPEN')
    .reduce((s, p) => s + Number(p.unrealizedPnL ?? 0), 0);

  return {
    strategy,
    summary: {
      totalTrades: closed.length,
      winRate: closed.length > 0 ? Number(((wins / closed.length) * 100).toFixed(2)) : 0,
      realizedPnL: Number(realizedPnL.toFixed(2)),
      unrealizedPnL: Number(unrealizedPnL.toFixed(2)),
      openPositions: positions.filter((p) => p.positionStatus === 'OPEN').length,
    },
    executions,
    orders,
    positions,
    trades,
    versions,
  };
}
