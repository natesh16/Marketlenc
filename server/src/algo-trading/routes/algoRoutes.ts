import { Router } from 'express';
import {
  getBacktestHandler,
  getStrategyChartDataHandler,
  listBacktestsHandler,
  optimizeBacktestHandler,
  runBacktestHandler,
  runSmaScannerHandler,
  runStrategyBacktestByIdHandler,
  visualizeStrategyHandler,
} from '../controllers/BacktestController.js';
import {
  getHistoryExecutionHandler,
  getHistorySummaryHandler,
  getHistoryTradeChartHandler,
  listHistoryHandler,
  listHistoryTradesHandler,
} from '../controllers/HistoryController.js';
import {
  authorizeLiveHandler,
  algoStreamHandler,
  closePositionHandler,
  disconnectBrokerHandler,
  getOverviewHandler,
  getRiskConfigHandler,
  listAuditsHandler,
  listBrokersHandler,
  listOrdersHandler,
  listPositionsHandler,
  placePaperOrderHandler,
  saveBrokerHandler,
  toggleKillSwitchHandler,
  updateRiskConfigHandler,
} from '../controllers/PaperTradingController.js';
import {
  activateStrategyHandler,
  archiveStrategyHandler,
  cloneTemplateHandler,
  createStrategyHandler,
  deleteStrategyHandler,
  duplicateStrategyHandler,
  evaluateStrategiesNowHandler,
  getStrategyAnalyticsHandler,
  getStrategyHandler,
  getTemplatesHandler,
  listStrategiesHandler,
  pauseStrategyHandler,
  stopStrategyHandler,
  updateStrategyHandler,
} from '../controllers/StrategyController.js';

const router = Router();

// Overview & real-time SSE stream
router.get('/overview', getOverviewHandler);
router.get('/stream', algoStreamHandler);

// Strategy Builder & Library
router.get('/templates', getTemplatesHandler);
router.post('/templates/:key/clone', cloneTemplateHandler);
router.get('/strategies', listStrategiesHandler);
router.post('/strategies', createStrategyHandler);
router.get('/strategies/:id', getStrategyHandler);
router.patch('/strategies/:id', updateStrategyHandler);
router.delete('/strategies/:id', deleteStrategyHandler);
router.post('/strategies/:id/duplicate', duplicateStrategyHandler);
router.post('/strategies/:id/activate', activateStrategyHandler);
router.post('/strategies/:id/start', activateStrategyHandler);
router.post('/strategies/:id/resume', activateStrategyHandler);
router.post('/strategies/:id/pause', pauseStrategyHandler);
router.post('/strategies/:id/stop', stopStrategyHandler);
router.post('/strategies/:id/archive', archiveStrategyHandler);
router.post('/strategies/:id/backtest', runStrategyBacktestByIdHandler);
router.get('/strategies/:id/chart-data', getStrategyChartDataHandler);
router.post('/strategies/:id/visualize', visualizeStrategyHandler);
router.post('/visualize', visualizeStrategyHandler);
router.get('/strategies/:id/analytics', getStrategyAnalyticsHandler);
router.post('/evaluate', evaluateStrategiesNowHandler);

// Algo History & Auditable Timeline
router.get('/history/summary', getHistorySummaryHandler);
router.get('/history/trades', listHistoryTradesHandler);
router.get('/history/trades/:tradeId/chart-data', getHistoryTradeChartHandler);
router.get('/history/:executionId/timeline', getHistoryExecutionHandler);
router.get('/history/:executionId', getHistoryExecutionHandler);
router.get('/history', listHistoryHandler);

// Nifty 100 SMA Crossover Scanner
router.post('/signals/sma-scanner', runSmaScannerHandler);

// Backtesting & Walk-Forward Optimization
router.get('/backtests', listBacktestsHandler);
router.post('/backtests', runBacktestHandler);
router.post('/backtests/optimize', optimizeBacktestHandler);
router.get('/backtests/:id', getBacktestHandler);

// Paper Trading Orders & Positions
router.get('/orders', listOrdersHandler);
router.post('/paper/orders', placePaperOrderHandler);
router.get('/positions', listPositionsHandler);
router.post('/positions/:id/close', closePositionHandler);

// Risk Management & Emergency Kill Switch
router.get('/risk', getRiskConfigHandler);
router.put('/risk', updateRiskConfigHandler);
router.patch('/risk', updateRiskConfigHandler);
router.post('/risk/kill-switch', toggleKillSwitchHandler);
router.get('/audit-logs', listAuditsHandler);

// Broker Integration (live execution disabled by default)
router.get('/brokers', listBrokersHandler);
router.post('/brokers/connect', saveBrokerHandler);
router.delete('/brokers/:brokerName', disconnectBrokerHandler);
router.post('/brokers/authorize-live', authorizeLiveHandler);

export default router;
