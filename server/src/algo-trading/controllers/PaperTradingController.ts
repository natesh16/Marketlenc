import { AppError, asyncHandler } from '../../middleware/errors.js';
import { eventBus } from '../../services/events.js';
import { openSse } from '../../services/sse.js';
import {
  authorizeLiveTrading,
  disconnectBroker,
  listBrokerStatus,
  saveBrokerConnection,
} from '../services/BrokerIntegrationService.js';
import { listOrders } from '../services/OrderManagementService.js';
import {
  closePositionById,
  executeSimulatedOrder,
  getPortfolioOverview,
} from '../services/PaperTradingService.js';
import { listPositions } from '../services/PositionManagementService.js';
import {
  getOrCreateRiskConfig,
  setKillSwitch,
  updateRiskConfig,
} from '../services/RiskManagementService.js';
import { listTradingAudits } from '../services/TradingAuditService.js';
import {
  brokerConfigSchema,
  killSwitchSchema,
  liveAuthSchema,
  paperOrderRequestSchema,
  riskConfigUpdateSchema,
} from '../validators/algoValidators.js';

export const getOverviewHandler = asyncHandler(async (req, res) => {
  const refresh = req.query.refresh === 'true';
  const overview = await getPortfolioOverview(req.user!.id, refresh);
  res.json(overview);
});

export const listOrdersHandler = asyncHandler(async (req, res) => {
  const orders = await listOrders(req.user!.id);
  res.json({ orders });
});

export const listPositionsHandler = asyncHandler(async (req, res) => {
  const status = req.query.status === 'OPEN' || req.query.status === 'CLOSED' ? req.query.status : undefined;
  const positions = await listPositions(req.user!.id, status);
  res.json({ positions });
});

export const placePaperOrderHandler = asyncHandler(async (req, res) => {
  const parsed = paperOrderRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(400, 'invalid_order', parsed.error.issues.map((i) => i.message).join('; '));
  }
  const result = await executeSimulatedOrder({
    userId: req.user!.id,
    ...parsed.data,
  });
  res.status(result.executed ? 201 : 200).json(result);
});

export const closePositionHandler = asyncHandler(async (req, res) => {
  const result = await closePositionById(req.user!.id, req.params.id);
  res.json(result);
});

export const getRiskConfigHandler = asyncHandler(async (req, res) => {
  const config = await getOrCreateRiskConfig(req.user!.id);
  res.json({ config });
});

export const updateRiskConfigHandler = asyncHandler(async (req, res) => {
  const parsed = riskConfigUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(400, 'invalid_risk_config', parsed.error.issues.map((i) => i.message).join('; '));
  }
  const config = await updateRiskConfig(req.user!.id, parsed.data);
  res.json({ config });
});

export const toggleKillSwitchHandler = asyncHandler(async (req, res) => {
  const parsed = killSwitchSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(400, 'invalid_kill_switch', parsed.error.issues.map((i) => i.message).join('; '));
  }
  const config = await setKillSwitch(req.user!.id, parsed.data.enabled, parsed.data.reason);
  res.json({ config });
});

export const listAuditsHandler = asyncHandler(async (req, res) => {
  const logs = await listTradingAudits(req.user!.id, 80);
  res.json({ logs });
});

export const listBrokersHandler = asyncHandler(async (req, res) => {
  const brokers = await listBrokerStatus(req.user!.id);
  res.json({ brokers });
});

export const saveBrokerHandler = asyncHandler(async (req, res) => {
  const parsed = brokerConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(400, 'invalid_broker_config', parsed.error.issues.map((i) => i.message).join('; '));
  }
  const result = await saveBrokerConnection(req.user!.id, parsed.data);
  res.json(result);
});

export const disconnectBrokerHandler = asyncHandler(async (req, res) => {
  const brokerName = req.params.brokerName as 'ZERODHA_KITE' | 'UPSTOX' | 'ANGEL_ONE';
  if (!['ZERODHA_KITE', 'UPSTOX', 'ANGEL_ONE'].includes(brokerName)) {
    throw new AppError(400, 'invalid_broker', 'Unsupported broker name');
  }
  const result = await disconnectBroker(req.user!.id, brokerName);
  res.json(result);
});

export const authorizeLiveHandler = asyncHandler(async (req, res) => {
  const parsed = liveAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(400, 'invalid_live_auth', parsed.error.issues.map((i) => i.message).join('; '));
  }
  const result = await authorizeLiveTrading(req.user!.id, parsed.data);
  res.json(result);
});

export const algoStreamHandler = asyncHandler(async (req, res) => {
  const sse = openSse(req, res);
  const userId = req.user!.id;

  const initial = await getPortfolioOverview(userId, false);
  sse.send('overview', initial);

  const off = eventBus.onAlgo((payload) => {
    if (String(payload.userId ?? '') !== userId) return;
    sse.send('algo_event', payload);
  });

  const interval = setInterval(async () => {
    if (sse.closed) return;
    try {
      const snap = await getPortfolioOverview(userId, false);
      sse.send('overview', snap);
    } catch {
      // Ignore transient poll errors on stream heartbeat.
    }
  }, 10_000);
  interval.unref?.();

  req.on('close', () => {
    clearInterval(interval);
    off();
  });
  res.on('close', () => {
    clearInterval(interval);
    off();
  });
});
