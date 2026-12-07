import { AppError } from '../../middleware/errors.js';
import { normalizeSymbol } from '../../utils/symbols.js';
import { createStrategySchema, updateStrategySchema } from '../validators/algoValidators.js';

export function validateAndNormalizeStrategyInput(raw: unknown, isUpdate = false) {
  const schema = isUpdate ? updateStrategySchema : createStrategySchema;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new AppError(400, 'invalid_strategy', `Strategy validation failed: ${details}`);
  }

  const data = parsed.data;
  if (data.symbols) {
    const normalized: string[] = [];
    for (const s of data.symbols) {
      const clean = normalizeSymbol(s);
      if (!normalized.includes(clean)) normalized.push(clean);
    }
    if (!normalized.length) {
      throw new AppError(400, 'invalid_symbol', 'At least one valid NSE/BSE symbol is required');
    }
    data.symbols = normalized;
  }

  // Never allow creating/updating a strategy directly as liveAuthorized without explicit live authorization flow.
  return {
    ...data,
    executionMode: data.executionMode ?? 'PAPER',
  };
}
