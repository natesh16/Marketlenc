import { env } from './config/env.js';
import { allowedOrigins, isOriginAllowed } from './config/cors.js';
import fsSync from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import researchRoutes from './services/research/researchRoutes.js';
import marketRoutes from './services/market/marketRoutes.js';
import watchlistRoutes from './services/monitoring/watchlistRoutes.js';
import alertRoutes from './services/monitoring/alertRoutes.js';
import monitorRoutes from './services/monitoring/monitorRoutes.js';
import configRoutes from './services/config/configRoutes.js';
import fundamentalRoutes from './services/fundamental/fundamentalRoutes.js';
import intradayRoutes from './services/market/intradayRoutes.js';
import goldRoutes from './services/gold/goldRoutes.js';
import { startGoldAlertScheduler, stopGoldAlertScheduler } from './services/gold/goldAlertScheduler.js';
import authRoutes from './services/auth/authRoutes.js';
import algoRoutes from './algo-trading/routes/algoRoutes.js';
import { startTradingScheduler, stopTradingScheduler } from './algo-trading/workers/TradingSchedulerService.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler, notFound, requestId, requestLogger } from './middleware/errors.js';
import { isRateLimitExempt } from './middleware/rateLimit.js';
import { logger } from './utils/logger.js';
import { istNow } from './services/market/marketClock.js';
import { pythonHealth } from './services/pythonClient.js';
import { researchQueue } from './services/research/researchQueue.js';
import { startAlertScheduler, stopAlertScheduler } from './services/monitoring/alertEngine.js';
import { startDataCleanupScheduler, stopDataCleanupScheduler } from './services/retention/dataCleanup.js';

const app = express();
app.set('trust proxy', env.TRUST_PROXY);
app.disable('x-powered-by');
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  }),
);
logger.info('cors_allowlist', { allowedOrigins });

app.use(
  cors({
    origin: (origin, callback) => {
      // Requests without an Origin header (curl, same-origin, server-to-server)
      // are allowed; browsers always send Origin on cross-origin requests.
      if (!origin || isOriginAllowed(origin)) return callback(null, true);
      logger.warn('cors_rejected', { origin, allowedOrigins });
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    maxAge: 86_400,
  }),
);
app.use(
  compression({
    filter: (req, res) => {
      if (req.headers.accept?.includes('text/event-stream') || req.path.includes('/stream')) {
        return false;
      }
      return compression.filter(req, res);
    },
  }),
);
app.use(express.json({ limit: '2mb' }));
app.use(requestId);
app.use(requestLogger);

const version = '1.0.0';

app.get('/api/v1/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'marketlens-api',
    version,
    stage: 'real-time-research',
    uptimeSeconds: Math.round(process.uptime()),
    market: istNow(),
  });
});

let readinessCache: { at: number; body: Record<string, unknown>; ok: boolean } | null = null;
app.get('/api/v1/ready', async (_req, res) => {
  const now = Date.now();
  if (readinessCache && now - readinessCache.at < 5000) {
    return res.status(readinessCache.ok ? 200 : 503).json(readinessCache.body);
  }
  const mongoConnected = mongoose.connection.readyState === 1;
  let pythonOk = false;
  let pythonError: string | null = null;
  try {
    await pythonHealth(2500);
    pythonOk = true;
  } catch (error) {
    pythonError = error instanceof Error ? error.message : 'unavailable';
  }
  const ok = mongoConnected && pythonOk;
  const body = {
    status: ok ? 'ready' : 'degraded',
    api: 'ok',
    mongo: mongoConnected ? 'connected' : 'disconnected',
    python: pythonOk ? 'ok' : pythonError,
    researchQueue: { concurrency: env.RESEARCH_CONCURRENCY },
    checkedAt: new Date().toISOString(),
  };
  readinessCache = { at: now, body, ok };
  res.status(ok ? 200 : 503).json(body);
});

app.use(
  '/api',
  rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
    limit: env.RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => isRateLimitExempt(req.path),
    handler: (_req, res, _next, options) => {
      const retryAfterSeconds = Math.max(1, Math.ceil(options.windowMs / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(options.statusCode).json({
        error: {
          code: 'rate_limited',
          message: 'Too many requests. Auto-refresh will resume automatically.',
          retryAfterSeconds,
        },
      });
    },
  }),
);

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/research', requireAuth, researchRoutes);
app.use('/api/v1/market', requireAuth, marketRoutes);
app.use('/api/v1/watchlist', requireAuth, watchlistRoutes);
app.use('/api/v1/alerts', requireAuth, alertRoutes);
app.use('/api/v1/monitor', requireAuth, monitorRoutes);
app.use('/api/v1/config', requireAuth, configRoutes);
app.use('/api/v1/fundamental', requireAuth, fundamentalRoutes);
app.use('/api/v1/intraday', requireAuth, intradayRoutes);
app.use('/api/v1/gold', requireAuth, goldRoutes);
app.use('/api/v1/algo-trading', requireAuth, algoRoutes);
app.use('/api/v1/algo', requireAuth, algoRoutes);

// Serve the built React application when it is present. In local development
// Vite serves the client on port 5173 and proxies /api to this server.
const clientDist = path.resolve(process.cwd(), env.CLIENT_DIST);
if (fsSync.existsSync(path.join(clientDist, 'index.html'))) {
  const assetsDir = path.join(clientDist, 'assets');
  if (fsSync.existsSync(assetsDir)) {
    app.use(
      '/assets',
      express.static(assetsDir, {
        maxAge: env.isProduction ? '365d' : 0,
        immutable: env.isProduction,
      }),
    );
  }
  app.use(express.static(clientDist, { index: false, maxAge: env.isProduction ? '1h' : 0 }));
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(clientDist, 'index.html'));
  });
  logger.info('client_static_enabled', { clientDist });
}

app.use(notFound);
app.use(errorHandler);

async function start() {
  await mongoose.connect(env.MONGODB_URI, {
    maxPoolSize: env.MONGODB_MAX_POOL,
    serverSelectionTimeoutMS: 10_000,
  });
  logger.info('mongo_connected', { database: mongoose.connection.name, env: env.NODE_ENV });

  await researchQueue.start();
  startAlertScheduler();
  startGoldAlertScheduler();
  startDataCleanupScheduler();
  startTradingScheduler();

  const server = app.listen(env.API_PORT, () => {
    logger.info('api_listening', { port: env.API_PORT, env: env.NODE_ENV, version });
  });
  server.requestTimeout = 0;

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutdown_started', { signal });
    const force = setTimeout(() => {
      logger.error('shutdown_forced');
      process.exit(1);
    }, 25_000);
    force.unref();
    server.close(() => logger.info('http_server_closed'));
    server.closeIdleConnections?.();
    await researchQueue.stop();
    stopAlertScheduler();
    stopGoldAlertScheduler();
    stopDataCleanupScheduler();
    stopTradingScheduler();
    await mongoose.disconnect().catch(() => undefined);
    clearTimeout(force);
    logger.info('shutdown_complete');
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

process.on('unhandledRejection', (reason) => {
  logger.error('unhandled_rejection', { reason: reason instanceof Error ? reason.message : String(reason) });
});
process.on('uncaughtException', (error) => {
  logger.error('uncaught_exception', { error: error.message, stack: error.stack });
  process.exit(1);
});

start().catch((error) => {
  logger.error('startup_failed', { error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});
