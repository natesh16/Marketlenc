import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';

export const validateBody = (schema: ZodTypeAny) => (req: Request, _res: Response, next: NextFunction) => {
  const result = schema.safeParse(req.body);
  if (!result.success) return next(result.error);
  req.body = result.data;
  next();
};

export const validateQuery = (schema: ZodTypeAny) => (req: Request, _res: Response, next: NextFunction) => {
  const result = schema.safeParse(req.query);
  if (!result.success) return next(result.error);
  (req as Request & { validatedQuery?: unknown }).validatedQuery = result.data;
  next();
};

export const validatedQuery = <T>(req: Request): T =>
  (req as Request & { validatedQuery: T }).validatedQuery;
