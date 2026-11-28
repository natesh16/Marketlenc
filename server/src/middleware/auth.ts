import type { NextFunction, Request, Response } from 'express';
import { AppError } from './errors.js';
import { verifyAuthToken } from '../services/auth/token.js';

export interface AuthenticatedUser {
  id: string;
  loginId: string;
  role: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

function extractToken(req: Request): string | null {
  const authHeader = req.header('authorization');
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token) return token;
  }

  const queryToken = req.query?.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }

  return null;
}

/**
 * Express middleware that requires a valid Bearer or query access token.
 */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) {
    return next(new AppError(401, 'unauthorized', 'Authentication required'));
  }

  const payload = verifyAuthToken(token);
  if (!payload) {
    return next(new AppError(401, 'invalid_token', 'Session expired or invalid. Please sign in again.'));
  }

  req.user = {
    id: payload.sub,
    loginId: payload.loginId,
    role: payload.role,
  };
  return next();
}
