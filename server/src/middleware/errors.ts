import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      id?: string;
    }
  }
}

export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const asyncHandler =
  (handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };

export function requestId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header('x-request-id');
  const id = incoming && /^[A-Za-z0-9._-]{8,80}$/.test(incoming) ? incoming : randomUUID();
  req.id = id;
  res.setHeader('X-Request-Id', id);
  next();
}

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    logger[level]('request', {
      requestId: req.id,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    });
  });
  next();
}

export function notFound(req: Request, _res: Response, next: NextFunction) {
  next(new AppError(404, 'not_found', `Route ${req.method} ${req.originalUrl.split('?')[0]} not found`));
}

export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction) {
  if (error instanceof AppError) {
    return res.status(error.status).json({
      error: { code: error.code, message: error.message, details: error.details ?? [], requestId: req.id },
    });
  }
  if (error instanceof ZodError) {
    return res.status(422).json({
      error: {
        code: 'validation_failed',
        message: 'Request validation failed',
        details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        requestId: req.id,
      },
    });
  }
  const candidate = error as { code?: string; name?: string; message?: string; status?: number };
  if (candidate?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      error: { code: 'file_too_large', message: 'Uploaded file exceeds the configured size limit', requestId: req.id },
    });
  }
  if (candidate?.name === 'MulterError') {
    return res.status(400).json({
      error: { code: 'upload_rejected', message: candidate.message || 'Upload rejected', requestId: req.id },
    });
  }
  if (candidate?.name === 'CastError') {
    return res.status(400).json({
      error: { code: 'invalid_identifier', message: 'Invalid identifier', requestId: req.id },
    });
  }
  if (candidate?.code === '11000') {
    return res.status(409).json({
      error: { code: 'duplicate_record', message: 'This record already exists', requestId: req.id },
    });
  }

  logger.error('unhandled_error', {
    requestId: req.id,
    path: req.originalUrl.split('?')[0],
    error: candidate?.message || String(error),
    stack: env.isProduction ? undefined : candidate?.name,
  });
  return res.status(500).json({
    error: {
      code: 'internal_error',
      message: env.isProduction ? 'An unexpected error occurred' : candidate?.message || 'An unexpected error occurred',
      requestId: req.id,
    },
  });
}
