const SYMBOL_PATTERN = /^\^?[A-Z0-9][A-Z0-9&._-]{0,23}$/;

/** Normalize user input to an exchange-agnostic base ticker (e.g. "tcs.ns" -> "TCS", "^nsei" -> "^NSEI"). */
export function normalizeSymbol(input: unknown): string {
  const raw = String(input ?? '').trim().toUpperCase();
  const base = raw.replace(/\.(NS|BO)$/i, '');
  if (!SYMBOL_PATTERN.test(base)) {
    throw new Error('Enter a valid NSE/BSE ticker symbol, for example TCS or INFY');
  }
  return base;
}

/** Provider-specific symbol. Indices (^) stay as-is; equities default to .NS. */
export function providerSymbol(base: string): string {
  const symbol = String(base).toUpperCase();
  if (symbol.startsWith('^') || symbol.endsWith('.NS') || symbol.endsWith('.BO')) {
    return symbol;
  }
  return `${symbol}.NS`;
}

export function tryNormalizeSymbol(input: unknown): string | null {
  try {
    return normalizeSymbol(input);
  } catch {
    return null;
  }
}
