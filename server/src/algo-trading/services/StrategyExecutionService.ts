import { evaluatePythonAlgoStrategy } from '../../services/pythonClient.js';
import { logger } from '../../utils/logger.js';
import { AlgoStrategy } from '../models/AlgoStrategy.js';
import { StrategyExecution } from '../models/StrategyExecution.js';
import { StrategyVersion } from '../models/StrategyVersion.js';
import { TradingPosition } from '../models/TradingPosition.js';
import { executeSimulatedOrder } from './PaperTradingService.js';
import { getOrCreateRiskConfig } from './RiskManagementService.js';
import { recordTradingAudit } from './TradingAuditService.js';

export async function evaluateAndExecuteStrategy(userId: string, strategyId?: string) {
  const filter: Record<string, unknown> = { userId, status: 'ACTIVE', executionMode: 'PAPER' };
  if (strategyId) filter._id = strategyId;

  const strategies = await AlgoStrategy.find(filter).lean();
  if (!strategies.length) {
    return { evaluated: 0, results: [] };
  }

  const riskCfg = await getOrCreateRiskConfig(userId);
  const results: Array<Record<string, unknown>> = [];

  for (const strat of strategies) {
    const sid = String(strat._id);
    for (const rawSymbol of strat.symbols) {
      const symbol = String(rawSymbol).toUpperCase();
      try {
        const openPos = await TradingPosition.findOne({
          userId,
          strategyId: sid,
          symbol,
          positionStatus: 'OPEN',
        }).lean();

        const evalRes = await evaluatePythonAlgoStrategy({
          symbol,
          exchange: strat.exchange,
          timeframe: strat.timeframe,
          direction: strat.direction,
          entryConditions: strat.entryConditions,
          exitConditions: strat.exitConditions,
          strategyConfig: strat.strategyConfig,
          runtimeState: (strat.strategyRuntimeState as Record<string, unknown> | undefined)?.[symbol] ?? {},
          hasOpenPosition: Boolean(openPos),
        });

        const signal = String(evalRes.signal ?? 'HOLD') as 'ENTER_LONG' | 'ENTER_SHORT' | 'EXIT' | 'HOLD';
        const evaluated = (evalRes.evaluated_conditions ?? {}) as Record<string, unknown>;
        if (evaluated.session_state && typeof evaluated.session_state === 'object') {
          await AlgoStrategy.updateOne({ _id: sid, userId }, { $set: { [`strategyRuntimeState.${symbol}`]: evaluated.session_state } });
        }
        const candleTimestamp = String(evalRes.candle_timestamp ?? new Date().toISOString());
        const marketRef = (evalRes.market_data_reference ?? {}) as Record<string, unknown>;
        const idempotencyKey = `${sid}:${symbol}:${strat.timeframe}:${candleTimestamp}:${signal}`;

        const alreadyProcessed = await StrategyExecution.findOne({ idempotencyKey }).lean();
        if (alreadyProcessed) {
          results.push({ strategyId: sid, symbol, signal, executionResult: 'SKIPPED', reason: 'Duplicate candle signal prevented' });
          continue;
        }

        let executionResult: 'NO_ACTION' | 'EXECUTED' | 'REJECTED' | 'SKIPPED' | 'ERROR' = 'NO_ACTION';
        let errorDetails: string | null = null;

        if (marketRef.is_stale === true && signal !== 'HOLD') {
          executionResult = 'REJECTED';
          errorDetails = 'Market data marked stale; entry skipped for safety.';
        } else if (signal === 'ENTER_LONG' || signal === 'ENTER_SHORT') {
          const lastPrice = Number(evalRes.last_price);
          const stratRisk = strat.riskConfiguration ?? {};
          const allocPct = Number(stratRisk.capitalAllocationPct ?? 20);
          const slPct = Number(stratRisk.stopLossPct ?? 1.5);
          const tgtPct = Number(stratRisk.targetPct ?? 3.0);
          const maxCap = Number(riskCfg.maximumCapital ?? 500_000);
          const qty =
            stratRisk.positionSizing === 'fixed_qty'
              ? Math.max(1, Number(stratRisk.fixedQty ?? 10))
              : Math.max(1, Math.floor(((maxCap * allocPct) / 100) / Math.max(1, lastPrice)));

          const stopLoss =
            signal === 'ENTER_LONG'
              ? Number((lastPrice * (1 - slPct / 100)).toFixed(2))
              : Number((lastPrice * (1 + slPct / 100)).toFixed(2));
          const target =
            signal === 'ENTER_LONG'
              ? Number((lastPrice * (1 + tgtPct / 100)).toFixed(2))
              : Number((lastPrice * (1 - tgtPct / 100)).toFixed(2));

          await recordTradingAudit({
            userId,
            category: 'STRATEGY',
            action: 'ENTRY_SIGNAL_GENERATED',
            message: `${strat.strategyName}: ${signal} on ${symbol} @ ₹${lastPrice.toFixed(2)}`,
            details: { strategyId: sid, symbol, candleTimestamp, signal },
            sseEvent: 'entry_signal_generated',
          });

          const orderRes = await executeSimulatedOrder({
            userId,
            strategyId: sid,
            strategyName: strat.strategyName,
            symbol,
            exchange: strat.exchange,
            transactionType: signal === 'ENTER_LONG' ? 'BUY' : 'SELL',
            orderType: 'MARKET',
            quantity: qty,
            stopLoss,
            target,
            trailingStopPct: stratRisk.trailingStopPct ?? null,
            idempotencyKey: `order:${idempotencyKey}`,
          });
          executionResult = orderRes.executed ? 'EXECUTED' : 'REJECTED';
          errorDetails = orderRes.executed ? null : (orderRes.reason ?? 'Order rejected');
        } else if (signal === 'EXIT' && openPos) {
          await recordTradingAudit({
            userId,
            category: 'STRATEGY',
            action: 'EXIT_SIGNAL_GENERATED',
            message: `${strat.strategyName}: EXIT signal on ${symbol}`,
            details: { strategyId: sid, symbol, candleTimestamp },
            sseEvent: 'exit_signal_generated',
          });
          const orderRes = await executeSimulatedOrder({
            userId,
            strategyId: sid,
            strategyName: strat.strategyName,
            symbol,
            exchange: strat.exchange,
            transactionType: openPos.side === 'LONG' ? 'SELL' : 'BUY',
            orderType: 'MARKET',
            quantity: openPos.quantity,
            idempotencyKey: `order:${idempotencyKey}`,
          });
          executionResult = orderRes.executed ? 'EXECUTED' : 'REJECTED';
          errorDetails = orderRes.executed ? null : (orderRes.reason ?? 'Exit rejected');
        }

        const timeline: Array<{ time: string; event: string; detail?: string }> = [
          { time: new Date().toISOString(), event: 'Strategy evaluated', detail: `${symbol} (${strat.timeframe})` },
        ];
        if (signal !== 'HOLD') {
          timeline.push({ time: new Date().toISOString(), event: `${signal} signal generated`, detail: `Candle ${candleTimestamp}` });
        }
        if (executionResult === 'EXECUTED') {
          timeline.push({ time: new Date().toISOString(), event: 'Paper order executed', detail: `Price ₹${Number(evalRes.last_price).toFixed(2)}` });
        } else if (executionResult === 'REJECTED' && errorDetails) {
          timeline.push({ time: new Date().toISOString(), event: 'Execution rejected', detail: errorDetails });
        }

        const versionDoc = strat.currentVersionId
          ? await StrategyVersion.findById(strat.currentVersionId).lean()
          : null;

        await StrategyExecution.create({
          userId,
          strategyId: sid,
          strategyVersionId: versionDoc?._id ?? strat.currentVersionId ?? null,
          strategySnapshot: versionDoc?.snapshot ?? {
            strategyName: strat.strategyName,
            exchange: strat.exchange,
            symbols: strat.symbols,
            timeframe: strat.timeframe,
            direction: strat.direction,
            strategyConfig: strat.strategyConfig,
            entryConditions: strat.entryConditions,
            exitConditions: strat.exitConditions,
            riskConfiguration: strat.riskConfiguration,
          },
          strategyName: strat.strategyName,
          symbol,
          exchange: strat.exchange,
          timeframe: strat.timeframe,
          executionMode: strat.executionMode,
          signalTimestamp: new Date(),
          candleTimestamp,
          idempotencyKey,
          signal,
          entryPrice: signal.startsWith('ENTER') ? Number(evalRes.last_price) : openPos?.averageEntryPrice ?? null,
          exitPrice: signal === 'EXIT' ? Number(evalRes.last_price) : null,
          evaluatedConditions: evaluated,
          marketDataReference: marketRef,
          executionResult,
          timeline,
          errorDetails,
        });

        await AlgoStrategy.updateOne(
          { _id: sid },
          { $set: { lastEvaluatedAt: new Date(), lastSignal: signal } },
        );

        results.push({ strategyId: sid, symbol, signal, executionResult, errorDetails });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn('algo_strategy_eval_failed', { strategyId: sid, symbol, error: msg });
        results.push({ strategyId: sid, symbol, signal: 'HOLD', executionResult: 'ERROR', errorDetails: msg });
      }
    }
  }

  return { evaluated: strategies.length, results };
}
