import { Router } from 'express';
import { env } from '../../config/env.js';
import { allowedOrigins, isOriginAllowed } from '../../config/cors.js';
import { asyncHandler } from '../../middleware/errors.js';
import { istNow } from '../market/marketClock.js';

const router = Router();

router.get(
  '/status',
  asyncHandler(async (req, res) => {
    const requestOrigin = req.headers.origin ?? null;
    res.json({
      api: {
        version: '1.0.0',
        nodeEnv: env.NODE_ENV,
        uptimeSeconds: Math.round(process.uptime()),
      },
      cors: {
        allowedOrigins,
        requestOrigin,
        requestOriginAllowed: requestOrigin ? isOriginAllowed(requestOrigin) : null,
      },
      ai: {
        primary: (process.env.AI_PRIMARY_PROVIDER || 'gemini').toLowerCase(),
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        groqConfigured: Boolean(process.env.GROQ_API_KEY?.trim()),
        geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
      },
      market: istNow(),
      marketData: {
        provider: process.env.MARKET_DATA_PROVIDER || 'yahoo',
        delaySeconds: Number(process.env.MARKET_DATA_DELAY_SECONDS || 900),
      },
      email: {
        provider: 'resend',
        configured: Boolean(env.RESEND_API_KEY && env.RESEND_FROM_EMAIL && env.ALERT_EMAIL_TO),
        enabled: env.ALERT_EMAIL_ENABLED,
      },
      pythonService: {
        configured: Boolean(env.PYTHON_SERVICE_TOKEN),
        urlConfigured: Boolean(env.PYTHON_SERVICE_URL),
      },
    });
  }),
);

export default router;
