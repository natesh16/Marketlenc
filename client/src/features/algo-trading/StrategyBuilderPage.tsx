import GlassSelect from '../../components/GlassSelect';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { changeClass, formatDateTime, money } from '../../lib/format';
import StrategyChartVisualizer, {
  type VisualizerMarker,
  type VisualizerOverlaySeries,
  type VisualizerSubpaneData,
  type VisualizerTrade,
} from './StrategyChartVisualizer';
import {
  INDICATOR_OPTIONS,
  type AlgoDirection,
  type AlgoExchange,
  type AlgoExecutionMode,
  type AlgoStrategy,
  type AlgoTimeframe,
  type BacktestMetrics,
  type ConditionGroup,
  type ConditionRule,
} from './types';

type VizMode = 'signals' | 'backtest' | 'paper';

const DEFAULT_INDICATORS = ['sma_6', 'sma_30', 'rsi_14'];

function describeRule(rule: ConditionRule): string {
  const opMap: Record<string, string> = {
    crosses_above: 'crosses above',
    crosses_below: 'crosses below',
    gt: '>',
    gte: '>=',
    lt: '<',
    lte: '<=',
    eq: '=',
  };
  const l = rule.left.kind === 'indicator' ? (rule.left.indicator ?? '').toUpperCase().replace('_', ' ') : String(rule.left.value);
  const r = rule.right.kind === 'indicator' ? (rule.right.indicator ?? '').toUpperCase().replace('_', ' ') : String(rule.right.value);
  return `${l} ${opMap[rule.operator] ?? rule.operator} ${r}`;
}

export default function StrategyBuilderPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const strategyIdParam = searchParams.get('id');
  const symbolParam = searchParams.get('symbol');

  const [strategyId, setStrategyId] = useState<string | null>(strategyIdParam);
  const [strategyName, setStrategyName] = useState('SMA 6/30 + RSI Crossover');
  const [description, setDescription] = useState('Visual strategy workspace with completed-bar crossover confirmation.');
  const [exchange, setExchange] = useState<AlgoExchange>('NSE');
  const [symbol, setSymbol] = useState(symbolParam ? symbolParam.toUpperCase() : 'RELIANCE');
  const [timeframe, setTimeframe] = useState<AlgoTimeframe>('5m');
  const [direction, setDirection] = useState<AlgoDirection>('LONG');
  const [executionMode, setExecutionMode] = useState<AlgoExecutionMode>('PAPER');
  const [executionStatus, setExecutionStatus] = useState<string>('DRAFT');
  const [isBreakout, setIsBreakout] = useState(true);
  const [breakout, setBreakout] = useState({ automaticDetection: true, pivotSensitivity: 3, atrClusteringMultiplier: 0.25, historicalLookback: 500, volumeMultiplier: 1.5, breakoutBufferAtr: 0.1, retestConfirmation: false, capital: 100000, riskPerTradePct: 0.5, maxDailyLossPct: 1.5, maxOpenPositions: 3 });

  const [selectedIndicators, setSelectedIndicators] = useState<string[]>(DEFAULT_INDICATORS);
  const [customIndType, setCustomIndType] = useState<'sma' | 'ema' | 'rsi'>('sma');
  const [customIndPeriod, setCustomIndPeriod] = useState('10');

  const [entryConditions, setEntryConditions] = useState<ConditionGroup>({
    logic: 'AND',
    conditions: [
      { left: { kind: 'indicator', indicator: 'sma_6' }, operator: 'crosses_above', right: { kind: 'indicator', indicator: 'sma_30' } },
      { left: { kind: 'indicator', indicator: 'rsi_14' }, operator: 'gt', right: { kind: 'number', value: 50 } },
    ],
  });
  const [exitConditions, setExitConditions] = useState<ConditionGroup>({
    logic: 'OR',
    conditions: [
      { left: { kind: 'indicator', indicator: 'sma_6' }, operator: 'crosses_below', right: { kind: 'indicator', indicator: 'sma_30' } },
    ],
  });

  const [stopLossPct, setStopLossPct] = useState('1.5');
  const [targetPct, setTargetPct] = useState('3.0');
  const [trailingStopPct, setTrailingStopPct] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [vizMode, setVizMode] = useState<VizMode>('backtest');
  const [candles, setCandles] = useState<Array<{ t: string; o: number; h: number; l: number; c: number; v?: number | null }>>([]);
  const [overlays, setOverlays] = useState<VisualizerOverlaySeries[]>([]);
  const [subpanes, setSubpanes] = useState<VisualizerSubpaneData>({});
  const [markers, setMarkers] = useState<VisualizerMarker[]>([]);
  const [signalsList, setSignalsList] = useState<Array<{ time: string; signal: string; price: number; kind?: string }>>([]);
  const [signalsCount, setSignalsCount] = useState(0);
  const [detectedLevels, setDetectedLevels] = useState<{ resistances: Array<{price:number;strength:number;touches:number}>; supports: Array<{price:number;strength:number;touches:number}> } | null>(null);
  const [trades, setTrades] = useState<VisualizerTrade[]>([]);
  const [executionLogs, setExecutionLogs] = useState<string[]>([
    'Workspace initialized with completed-bar evaluation.',
  ]);
  const [metrics, setMetrics] = useState<BacktestMetrics | null>(null);
  const [focusedTrade, setFocusedTrade] = useState<VisualizerTrade | null>(null);
  const [currentPosition, setCurrentPosition] = useState<string>('FLAT');

  const [busy, setBusy] = useState(false);
  const [vizLoading, setVizLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const availableIndicators = useMemo(() => {
    const map = new Map(INDICATOR_OPTIONS.map((o) => [o.value, o.label]));
    for (const k of selectedIndicators) {
      if (!map.has(k)) map.set(k, k.toUpperCase().replace('_', ' '));
    }
    return [...map.entries()].map(([value, label]) => ({ value, label }));
  }, [selectedIndicators]);

  const currentStrategyPayload = useCallback(
    () => ({
      strategyName,
      description,
      exchange,
      segment: 'EQUITY',
      symbols: [symbol.trim().toUpperCase() || 'RELIANCE'],
      timeframe,
      direction,
      executionMode,
      strategyConfig: { indicators: selectedIndicators, ...(isBreakout ? { strategyType: 'three_level_breakout', breakout } : {}) },
      entryConditions,
      exitConditions,
      riskConfiguration: {
        stopLossPct: Number(stopLossPct) || 1.5,
        targetPct: Number(targetPct) || 3.0,
        trailingStopPct: trailingStopPct.trim() ? Number(trailingStopPct) : null,
        capitalAllocationPct: 25,
        positionSizing: 'fixed_capital_pct',
      },
    }),
    [
      strategyName,
      description,
      exchange,
      symbol,
      timeframe,
      direction,
      executionMode,
      selectedIndicators,
      entryConditions,
      exitConditions,
      stopLossPct,
      targetPct,
      trailingStopPct,
      breakout,
      isBreakout,
    ],
  );

  const runVisualize = useCallback(
    async (modeOverride?: VizMode, overridePayload?: Record<string, unknown>) => {
      const m = modeOverride ?? vizMode;
      setVizLoading(true);
      setError('');
      setFocusedTrade(null);
      try {
        const res = await api.post<{
          candles: typeof candles;
          overlay_series: VisualizerOverlaySeries[];
          subpane_series: VisualizerSubpaneData;
          markers: VisualizerMarker[];
          signals: Array<{ time: string; signal: string; price: number; kind?: string }>;
          trades: VisualizerTrade[];
          performance_metrics: BacktestMetrics | null;
          levels?: { resistances: Array<{price:number;strength:number;touches:number}>; supports: Array<{price:number;strength:number;touches:number}> } | null;
        }>('/algo-trading/visualize', {
          symbol: symbol.trim().toUpperCase() || 'RELIANCE',
          exchange,
          timeframe,
          startDate: startDate || null,
          endDate: endDate || null,
          mode: m === 'paper' ? 'signals' : m,
          initialCapital: breakout.capital,
          strategy: overridePayload ?? currentStrategyPayload(),
        });
        setCandles(res.candles ?? []);
        setOverlays(res.overlay_series ?? []);
        setSubpanes(res.subpane_series ?? {});
        setMarkers(res.markers ?? []);
        setDetectedLevels(res.levels ?? null);
        setSignalsList(res.signals ?? []);
        setSignalsCount((res.signals ?? []).length);
        setTrades(res.trades ?? []);
        setMetrics(res.performance_metrics ?? null);
        if (res.levels) setExecutionLogs((prev) => [`Levels refreshed from ${res.levels?.resistances.length ?? 0} resistance and ${res.levels?.supports.length ?? 0} support pivots.`, ...prev.slice(0,7)]);
        setExecutionLogs((prev) => [
          `${new Date().toLocaleTimeString('en-IN')} · ${m.toUpperCase()} (${symbol.trim().toUpperCase() || 'RELIANCE'} ${timeframe}): ${(res.signals ?? []).length} signals, ${(res.trades ?? []).length} trades`,
          ...prev.slice(0, 7),
        ]);

        if (strategyId && m === 'paper') {
          const analytics = await api.get<{ summary: { openPositions: number } }>(`/algo-trading/strategies/${strategyId}/analytics`);
          setCurrentPosition(analytics.summary.openPositions > 0 ? `${analytics.summary.openPositions} OPEN` : 'FLAT');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Visualization failed');
      } finally {
        setVizLoading(false);
      }
    },
    [vizMode, symbol, exchange, timeframe, startDate, endDate, currentStrategyPayload, strategyId, breakout.capital],
  );

  useEffect(() => {
    if (!strategyIdParam) {
      void runVisualize('backtest');
      return;
    }
    setStrategyId(strategyIdParam);
    api
      .get<{ strategy: AlgoStrategy & { executionStatus?: string; strategyConfig?: { indicators?: string[]; strategyType?: string; breakout?: Partial<typeof breakout> } } }>(
        `/algo-trading/strategies/${strategyIdParam}`,
      )
      .then((res) => {
        const s = res.strategy;
        setIsBreakout(s.strategyConfig?.strategyType === 'three_level_breakout');
        setStrategyName(s.strategyName);
        setDescription(s.description ?? '');
        setExchange(s.exchange);
        setSymbol(s.symbols[0] ?? 'RELIANCE');
        if (s.strategyConfig?.breakout) setBreakout((prev) => ({ ...prev, ...s.strategyConfig?.breakout }));
        setTimeframe(s.timeframe);
        setDirection(s.direction);
        setExecutionMode(s.executionMode);
        setExecutionStatus(s.executionStatus ?? s.status);
        setEntryConditions(s.entryConditions);
        setExitConditions(s.exitConditions ?? { logic: 'OR', conditions: [] });
        setStopLossPct(String(s.riskConfiguration?.stopLossPct ?? 1.5));
        setTargetPct(String(s.riskConfiguration?.targetPct ?? 3.0));
        setTrailingStopPct(
          s.riskConfiguration?.trailingStopPct != null ? String(s.riskConfiguration.trailingStopPct) : '',
        );
        const inds = Array.isArray(s.strategyConfig?.indicators) && s.strategyConfig.indicators.length > 0
          ? s.strategyConfig.indicators.map(String)
          : DEFAULT_INDICATORS;
        setSelectedIndicators(inds);
        void runVisualize('backtest', s as unknown as Record<string, unknown>);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load strategy'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategyIdParam]);

  function addCustomIndicator() {
    const p = Math.max(2, Math.min(400, Number(customIndPeriod) || 14));
    const key = `${customIndType}_${p}`;
    if (!selectedIndicators.includes(key)) {
      setSelectedIndicators((prev) => [...prev, key]);
    }
  }

  function toggleStandardIndicator(key: string) {
    setSelectedIndicators((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  function updateCondition(
    target: 'entry' | 'exit',
    idx: number,
    patch: Partial<ConditionRule>,
  ) {
    const group = target === 'entry' ? entryConditions : exitConditions;
    const setter = target === 'entry' ? setEntryConditions : setExitConditions;
    setter({
      ...group,
      conditions: group.conditions.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    });
  }

  function addCondition(target: 'entry' | 'exit') {
    const group = target === 'entry' ? entryConditions : exitConditions;
    const setter = target === 'entry' ? setEntryConditions : setExitConditions;
    setter({
      ...group,
      conditions: [
        ...group.conditions,
        {
          left: { kind: 'indicator', indicator: selectedIndicators[0] ?? 'close' },
          operator: 'gt',
          right: { kind: 'number', value: 0 },
        },
      ],
    });
  }

  async function saveStrategy(): Promise<string | null> {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload = currentStrategyPayload();
      if (strategyId) {
        const res = await api.patch<{ strategy: AlgoStrategy & { executionStatus?: string } }>(
          `/algo-trading/strategies/${strategyId}`,
          payload,
        );
        setExecutionStatus(res.strategy.executionStatus ?? 'READY');
        setNotice(`Saved new version of "${strategyName}".`);
        return res.strategy._id;
      }
      const res = await api.post<{ strategy: AlgoStrategy & { executionStatus?: string } }>(
        '/algo-trading/strategies',
        payload,
      );
      setStrategyId(res.strategy._id);
      setSearchParams({ id: res.strategy._id });
      setExecutionStatus(res.strategy.executionStatus ?? 'READY');
      setNotice(`Saved strategy "${strategyName}".`);
      return res.strategy._id;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function triggerLifecycle(action: 'start' | 'pause' | 'resume' | 'stop') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let id = strategyId;
      if (!id) {
        id = await saveStrategy();
      }
      if (!id) return;
      const res = await api.post<{ strategy: AlgoStrategy & { executionStatus?: string } }>(
        `/algo-trading/strategies/${id}/${action}`,
      );
      setExecutionStatus(res.strategy.executionStatus ?? res.strategy.status);
      setNotice(`Strategy state updated to ${res.strategy.executionStatus ?? res.strategy.status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution control failed');
    } finally {
      setBusy(false);
    }
  }

  async function runAndPersistBacktest() {
    setBusy(true);
    setError('');
    try {
      let id = strategyId;
      if (!id) id = await saveStrategy();
      if (!id) return;
      setExecutionStatus('BACKTESTING');
      await api.post(`/algo-trading/strategies/${id}/backtest`, {
        symbol: symbol.trim().toUpperCase(),
        exchange,
        timeframe,
        startDate: startDate || null,
        endDate: endDate || null,
        initialCapital: breakout.capital,
        stopLossPct: Number(stopLossPct) || 1.5,
        targetPct: Number(targetPct) || 3.0,
        trailingStopPct: trailingStopPct ? Number(trailingStopPct) : null,
      });
      setExecutionStatus('READY');
      setVizMode('backtest');
      await runVisualize('backtest');
      setNotice('Backtest completed and saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="algo-hero">
        <div>
          <p className="eyebrow" style={{ color: '#93c5fd' }}>Visual Algo Trading Workstation</p>
          <h1>{strategyName || 'Strategy Builder'}</h1>
          <p style={{ color: '#cbd5e1' }}>
            Configure indicators visually, build AND/OR rules, and inspect exact BUY, SELL, Stop-Loss, and Target markers on TradingView Lightweight Charts.
          </p>
        </div>
        <div className="algo-hero-badges">
          <span className={`algo-status-pill ${executionStatus.toLowerCase()}`}>{executionStatus}</span>
          <div className="chart-action-btns">
            <button type="button" className="small" disabled={busy} onClick={() => void saveStrategy()}>
              Save Strategy
            </button>
            <button type="button" className="secondary small" disabled={busy} onClick={() => void runAndPersistBacktest()}>
              Run Backtest
            </button>
            {executionStatus !== 'PAPER_RUNNING' ? (
              <button type="button" className="small" disabled={busy} onClick={() => void triggerLifecycle('start')}>
                Start Paper Trading
              </button>
            ) : (
              <button type="button" className="secondary small" disabled={busy} onClick={() => void triggerLifecycle('pause')}>
                Pause
              </button>
            )}
            {executionStatus === 'PAUSED' && (
              <button type="button" className="small" disabled={busy} onClick={() => void triggerLifecycle('resume')}>
                Resume
              </button>
            )}
            <button type="button" className="secondary small" disabled={busy || !strategyId} onClick={() => void triggerLifecycle('stop')}>
              Stop
            </button>
          </div>
        </div>
      </section>

      {error && <p className="error">{error}</p>}
      {notice && <p className="success">{notice}</p>}

      <div className="builder-three-col">
        {/* LEFT PANEL: Strategy Config, Indicators, Entry/Exit Conditions, Risk */}
        <aside className="card builder-config-panel">
          <div className="section-head">
            <div>
              <p className="eyebrow">Left Panel</p>
            <h3>3-Level Breakout Strategy</h3>
            </div>
            <button
              type="button"
              className="small"
              disabled={vizLoading}
              onClick={() => void runVisualize()}
            >
              {vizLoading ? 'Evaluating…' : 'Apply & Chart'}
            </button>
          </div>

          <div className="builder-config-split">
            <div className="builder-config-fields">
              <div className="planner-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <label style={{ gridColumn: '1 / -1' }}>
                  Strategy Name
                  <input value={strategyName} onChange={(e) => setStrategyName(e.target.value)} />
                </label>
                <label>
                  Exchange
                  <GlassSelect value={exchange} onChange={(e) => setExchange(e.target.value as AlgoExchange)}>
                    <option value="NSE">NSE</option>
                    <option value="BSE">BSE</option>
                  </GlassSelect>
                </label>
                <label>
                  Symbol
                  <input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} />
                </label>
                <label>
                  Timeframe
                  <GlassSelect value={timeframe} onChange={(e) => setTimeframe(e.target.value as AlgoTimeframe)}>
                    <option value="1m">1m</option>
                    <option value="5m">5m</option>
                    <option value="15m">15m</option>
                    <option value="30m">30m</option>
                    <option value="1h">1h</option>
                    <option value="1d">1d</option>
                  </GlassSelect>
                </label>
                <label>
                  Trend Timeframe
                  <input value="15m" readOnly aria-label="Trend timeframe" />
                </label>
                <label>
                  Direction
                  <GlassSelect value={direction} onChange={(e) => setDirection(e.target.value as AlgoDirection)}>
                    <option value="LONG">Long</option>
                    <option value="SHORT">Short</option>
                    <option value="BOTH">Both</option>
                  </GlassSelect>
                </label>
                <label style={{ gridColumn: '1 / -1' }}>
                  Execution Mode
                  <GlassSelect value={executionMode} onChange={(e) => setExecutionMode(e.target.value as AlgoExecutionMode)}>
                    <option value="PAPER">Paper Trading</option>
                    <option value="BACKTEST">Backtest</option>
                    <option value="LIVE">Live (Separate Auth Required)</option>
                  </GlassSelect>
                </label>
                <label>
                  Stop Loss (%)
                  <input type="number" step="0.1" value={stopLossPct} onChange={(e) => setStopLossPct(e.target.value)} />
                </label>
                <label>
                  Target (%)
                  <input type="number" step="0.1" value={targetPct} onChange={(e) => setTargetPct(e.target.value)} />
                </label>
                <label>
                  Trailing (% opt)
                  <input type="number" step="0.1" value={trailingStopPct} onChange={(e) => setTrailingStopPct(e.target.value)} placeholder="Off" />
                </label>
                <label>
                  Start Date
                  <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                </label>
                <label>
                  End Date
                  <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                </label>
                <label style={{ gridColumn: '1 / -1' }}>
                  Description
                  <input value={description} onChange={(e) => setDescription(e.target.value)} />
                </label>
              </div>

              <div className="algo-cond-box" style={{ marginTop: 12 }}>
                <h4>Support, Resistance &amp; Breakout Rules</h4>
                <div className="planner-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <label style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={breakout.automaticDetection} onChange={(e) => setBreakout({ ...breakout, automaticDetection: e.target.checked })} /> Automatic pivot detection (3 left / 3 right)</label>
                  <label>ATR cluster ×<input type="number" min="0.05" max="2" step="0.05" value={breakout.atrClusteringMultiplier} onChange={(e) => setBreakout({ ...breakout, atrClusteringMultiplier: Number(e.target.value) })} /></label>
                  <label>Lookback candles<input type="number" min="60" max="5000" step="20" value={breakout.historicalLookback} onChange={(e) => setBreakout({ ...breakout, historicalLookback: Number(e.target.value) })} /></label>
                  <label>Volume × SMA20<input type="number" min="1" max="5" step="0.1" value={breakout.volumeMultiplier} onChange={(e) => setBreakout({ ...breakout, volumeMultiplier: Number(e.target.value) })} /></label>
                  <label>Breakout buffer × ATR<input type="number" min="0" max="1" step="0.05" value={breakout.breakoutBufferAtr} onChange={(e) => setBreakout({ ...breakout, breakoutBufferAtr: Number(e.target.value) })} /></label>
                  <label style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={breakout.retestConfirmation} onChange={(e) => setBreakout({ ...breakout, retestConfirmation: e.target.checked })} /> Require level retest confirmation</label>
                </div>
                <p className="muted small">Stages: 40% / 35% / 25% of one shared risk budget · RSI 55/45 · Stage 3 ADX &gt; 20. Configure risk limits below.</p>
              </div>

              <div className="algo-cond-box" style={{ marginTop: 12 }}>
                <h4>Risk Management</h4>
                <div className="planner-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <label>Capital ₹<input type="number" min="1000" step="1000" value={breakout.capital} onChange={(e) => setBreakout({ ...breakout, capital: Number(e.target.value) })} /></label>
                  <label>Risk per trade %<input type="number" min="0.1" max="0.5" step="0.1" value={breakout.riskPerTradePct} onChange={(e) => setBreakout({ ...breakout, riskPerTradePct: Number(e.target.value) })} /></label>
                  <label>Maximum daily loss %<input type="number" min="0.1" max="1.5" step="0.1" value={breakout.maxDailyLossPct} onChange={(e) => setBreakout({ ...breakout, maxDailyLossPct: Number(e.target.value) })} /></label>
                  <label>Maximum positions<input type="number" min="1" max="3" value={breakout.maxOpenPositions} onChange={(e) => setBreakout({ ...breakout, maxOpenPositions: Number(e.target.value) })} /></label>
                </div>
              </div>

              <div className="algo-ind-bar">
                <div className="chart-overlays">
                  <span className="muted small">Indicators:</span>
                  {['vwap', 'bollinger', 'supertrend', 'macd', 'rsi_14', 'atr_14', 'adx_14', 'volume'].map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={`overlay-chip ${selectedIndicators.includes(k) ? 'on' : ''}`}
                      onClick={() => toggleStandardIndicator(k)}
                    >
                      {k.toUpperCase().replace('_', ' ')}
                    </button>
                  ))}
                  {selectedIndicators
                    .filter((k) => /^(sma|ema|rsi)_\d+$/.test(k) && k !== 'rsi_14')
                    .map((k) => (
                      <button
                        key={k}
                        type="button"
                        className="overlay-chip on"
                        onClick={() => toggleStandardIndicator(k)}
                        title="Click to remove"
                      >
                        {k.toUpperCase().replace('_', ' ')} ✕
                      </button>
                    ))}
                </div>

                <div className="chart-action-btns" style={{ width: '100%' }}>
                  <GlassSelect value={customIndType} onChange={(e) => setCustomIndType(e.target.value as 'sma' | 'ema' | 'rsi')} style={{ width: 82 }}>
                    <option value="sma">SMA</option>
                    <option value="ema">EMA</option>
                    <option value="rsi">RSI</option>
                  </GlassSelect>
                  <input
                    type="number"
                    min="2"
                    max="300"
                    value={customIndPeriod}
                    onChange={(e) => setCustomIndPeriod(e.target.value)}
                    style={{ width: 68 }}
                  />
                  <button type="button" className="secondary small" onClick={addCustomIndicator}>
                    + Indicator
                  </button>
                </div>
              </div>
            </div>

            <div className="stack builder-config-rules" style={{ gap: 10 }}>
              {(['entry', 'exit'] as const).map((side) => {
                const grp = side === 'entry' ? entryConditions : exitConditions;
                const setGrp = side === 'entry' ? setEntryConditions : setExitConditions;
                return (
                  <div key={side} className="algo-cond-box">
                    <div className="section-head">
                      <h4>{side === 'entry' ? 'Entry Conditions' : 'Exit Conditions'}</h4>
                      <div className="chart-action-btns">
                        <div className="segmented">
                          <button type="button" className={grp.logic === 'AND' ? 'active' : ''} onClick={() => setGrp({ ...grp, logic: 'AND' })}>AND</button>
                          <button type="button" className={grp.logic === 'OR' ? 'active' : ''} onClick={() => setGrp({ ...grp, logic: 'OR' })}>OR</button>
                        </div>
                        <button type="button" className="secondary small" onClick={() => addCondition(side)}>+ Rule</button>
                      </div>
                    </div>
                    <div className="algo-cond-list">
                      {grp.conditions.map((rule, idx) => (
                        <div key={idx} className="algo-cond-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
                          <GlassSelect
                            value={rule.left.kind === 'indicator' ? rule.left.indicator ?? 'close' : 'close'}
                            onChange={(e) => updateCondition(side, idx, { left: { kind: 'indicator', indicator: e.target.value } })}
                          >
                            {availableIndicators.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </GlassSelect>
                          <GlassSelect
                            value={rule.operator}
                            onChange={(e) => updateCondition(side, idx, { operator: e.target.value as ConditionRule['operator'] })}
                          >
                            <option value="crosses_above">Crosses Above</option>
                            <option value="crosses_below">Crosses Below</option>
                            <option value="gt">&gt; Greater Than</option>
                            <option value="gte">&gt;= Greater or Equal</option>
                            <option value="lt">&lt; Less Than</option>
                            <option value="lte">&lt;= Less or Equal</option>
                            <option value="eq">= Equals</option>
                          </GlassSelect>
                          <GlassSelect
                            value={rule.right.kind}
                            onChange={(e) =>
                              updateCondition(side, idx, {
                                right: e.target.value === 'indicator'
                                  ? { kind: 'indicator', indicator: selectedIndicators[1] ?? 'ema_20' }
                                  : { kind: 'number', value: 50 },
                              })
                            }
                          >
                            <option value="indicator">Indicator</option>
                            <option value="number">Value</option>
                          </GlassSelect>
                          <div className="row-actions" style={{ flexWrap: 'nowrap' }}>
                            {rule.right.kind === 'indicator' ? (
                              <GlassSelect
                                value={rule.right.indicator ?? 'ema_20'}
                                onChange={(e) => updateCondition(side, idx, { right: { kind: 'indicator', indicator: e.target.value } })}
                              >
                                {availableIndicators.map((opt) => (
                                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                              </GlassSelect>
                            ) : (
                              <input
                                type="number"
                                step="any"
                                value={rule.right.value ?? 0}
                                onChange={(e) => updateCondition(side, idx, { right: { kind: 'number', value: Number(e.target.value) } })}
                              />
                            )}
                            <button
                              type="button"
                              className="secondary small"
                              onClick={() => setGrp({ ...grp, conditions: grp.conditions.filter((_, i) => i !== idx) })}
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <p className="muted small" style={{ marginTop: 8 }}>
                      <strong>Rule:</strong>{' '}
                      {grp.conditions.length === 0
                        ? 'Stop-loss / Target only'
                        : grp.conditions.map(describeRule).join(` ${grp.logic} `)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        {/* RIGHT PANEL: Strategy Status, Signal Details, Performance & Logs */}
        <aside className="card builder-telemetry-panel">
          <div className="section-head">
            <div>
              <p className="eyebrow">Right Panel</p>
              <h3>Status &amp; Telemetry</h3>
            </div>
            <span className={`algo-status-pill ${executionStatus.toLowerCase()}`}>{executionStatus}</span>
          </div>

          <div className="algo-kpi-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="planner-metric"><small>Total Signals</small><strong>{signalsCount}</strong></div>
            <div className="planner-metric"><small>Total Trades</small><strong>{metrics?.total_trades ?? trades.length}</strong></div>
            <div className="planner-metric"><small>Win Rate</small><strong>{metrics ? `${metrics.win_rate}%` : '—'}</strong></div>
            <div className={`planner-metric ${(metrics?.net_profit ?? 0) >= 0 ? 'glass-green' : 'glass-red'}`}>
              <small>Net P&amp;L</small>
              <strong className={changeClass(metrics?.net_profit)}>{metrics ? money(metrics.net_profit) : '—'}</strong>
            </div>
            <div className="planner-metric"><small>Wins / Losses</small><strong>{metrics ? `${metrics.winning_trades} / ${metrics.losing_trades}` : '—'}</strong></div>
            <div className="planner-metric"><small>Max Drawdown</small><strong className="negative">{metrics ? `${metrics.max_drawdown_pct}%` : '—'}</strong></div>
            <div className="planner-metric"><small>Profit Factor</small><strong>{metrics?.profit_factor ?? '—'}</strong></div>
            <div className="planner-metric"><small>Position</small><strong>{currentPosition}</strong></div>
          </div>

          {detectedLevels && <div className="algo-cond-box" style={{ marginTop: 12 }}>
            <h4>Session Support &amp; Resistance</h4>
            <p className="muted small">Detected from completed historical pivots · refresh with chart evaluation</p>
            <div className="planner-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              {detectedLevels.resistances.map((level, i) => <div key={`r${i}`} className="planner-metric"><small>R{i + 1} · {level.touches} touches</small><strong>₹{level.price.toFixed(2)}</strong><small>Strength {level.strength}/100</small></div>)}
              {detectedLevels.supports.map((level, i) => <div key={`s${i}`} className="planner-metric"><small>S{i + 1} · {level.touches} touches</small><strong>₹{level.price.toFixed(2)}</strong><small>Strength {level.strength}/100</small></div>)}
            </div>
          </div>}

          <div style={{ marginTop: 14 }}>
            <h4>Execution Logs</h4>
            <ul className="event-list" style={{ marginTop: 8 }}>
              {executionLogs.map((log, i) => (
                <li key={i} style={{ padding: '7px 10px' }}>
                  <span className="severity info" />
                  <small className="mono">{log}</small>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        {/* CENTER PANEL: Interactive TradingView Chart */}
        <section className="card builder-chart-panel">
          <div className="section-head">
            <div>
              <p className="eyebrow">Center Panel · TradingView Visualization</p>
              <h2>{exchange}:{symbol} ({timeframe})</h2>
            </div>
            <div className="segmented" role="group" aria-label="Strategy visualization mode">
              {(
                [
                  ['signals', 'Signals'],
                  ['backtest', 'Backtest'],
                  ['paper', 'Paper'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  className={vizMode === m ? 'active' : ''}
                  onClick={() => {
                    setVizMode(m);
                    void runVisualize(m);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {(() => {
            const latestTrade = trades.length > 0 ? trades[trades.length - 1] : null;
            const latestSignal = signalsList.length > 0 ? signalsList[signalsList.length - 1] : null;
            const activeEntry = focusedTrade?.entry_price ?? latestTrade?.entry_price ?? latestSignal?.price ?? null;
            const slNum = Number(stopLossPct);
            const tgtNum = Number(targetPct);
            const isShort = direction === 'SHORT';
            const computedSl =
              activeEntry != null && Number.isFinite(slNum) && slNum > 0
                ? Number((activeEntry * (isShort ? 1 + slNum / 100 : 1 - slNum / 100)).toFixed(2))
                : null;
            const computedTgt =
              activeEntry != null && Number.isFinite(tgtNum) && tgtNum > 0
                ? Number((activeEntry * (isShort ? 1 - tgtNum / 100 : 1 + tgtNum / 100)).toFixed(2))
                : null;
            return (
              <StrategyChartVisualizer
                symbol={`${exchange}:${symbol}`}
                candles={candles}
                overlaySeries={overlays}
                subpaneSeries={subpanes}
                markers={markers}
                focusedTrade={focusedTrade}
                stopLossPrice={focusedTrade?.stop_loss ?? latestTrade?.stop_loss ?? computedSl}
                targetPrice={focusedTrade?.target ?? latestTrade?.target ?? computedTgt}
                entryPrice={activeEntry}
                height={520}
              />
            );
          })()}
        </section>

      </div>

      {trades.length > 0 && (
        <section className="card">
          <div className="section-head">
            <div>
              <p className="eyebrow">Trade Navigation</p>
              <h3>Simulated Trades ({trades.length})</h3>
              <p className="muted small">Click any trade row below to focus the center TradingView chart on its entry, stop-loss, and target.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Side</th>
                  <th>Entry Time</th>
                  <th>Entry ₹</th>
                  <th>Exit Time</th>
                  <th>Exit ₹</th>
                  <th>SL / Target</th>
                  <th>Net P&amp;L</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {trades.map((t, idx) => (
                  <tr
                    key={idx}
                    className={`algo-clickable-row ${focusedTrade === t ? 'selected' : ''}`}
                    onClick={() => setFocusedTrade(t)}
                  >
                    <td>{t.side}</td>
                    <td>{formatDateTime(t.entry_time)}</td>
                    <td className="mono">{money(t.entry_price)}</td>
                    <td>{formatDateTime(t.exit_time)}</td>
                    <td className="mono">{money(t.exit_price)}</td>
                    <td className="mono">{t.stop_loss ? money(t.stop_loss) : '—'} / {t.target ? money(t.target) : '—'}</td>
                    <td className={`mono ${changeClass(t.net_pnl)}`}>{money(t.net_pnl)} ({t.return_pct}%)</td>
                    <td>{t.exit_reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card builder-recent-signals">
        <div className="section-head">
          <div>
            <p className="eyebrow">Signal Activity</p>
            <h2>Recent Signals ({signalsList.length})</h2>
          </div>
        </div>
        {signalsList.length === 0 ? (
          <p className="muted small">Run chart evaluation to inspect BUY/SELL signals.</p>
        ) : (
          <div className="builder-signal-list">
            {signalsList.slice(-6).reverse().map((s, idx) => (
              <div key={idx} className="planner-metric builder-signal-item">
                <div className="section-head" style={{ marginBottom: 0 }}>
                  <span className={`algo-status-pill ${s.signal === 'BUY' ? 'bullish' : 'bearish'}`}>
                    {s.signal} {s.kind ?? ''}
                  </span>
                  <span className="mono small">{money(s.price)}</span>
                </div>
                <small className="muted">{formatDateTime(s.time)}</small>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
