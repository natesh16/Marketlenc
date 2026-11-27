const SYMBOL_PATTERN = /^[A-Z0-9&._-]{1,24}$/;

/** Normalize user input to an exchange-agnostic base ticker (e.g. "tcs.ns" -> "TCS"). */
export function normalizeSymbol(input: unknown): string {
  const raw = String(input ?? '').trim().toUpperCase();
  const base = raw.replace(/\.(NS|BO)$/i, '');
  if (!SYMBOL_PATTERN.test(base)) {
    throw new Error('Enter a valid NSE/BSE ticker symbol, for example TCS or INFY');
  }
  return base;
}

/** Provider-specific symbol. The Yahoo adapter expects an exchange suffix. */
export function providerSymbol(base: string): string {
  const symbol = String(base).toUpperCase();
  return symbol.endsWith('.NS') || symbol.endsWith('.BO') ? symbol : `${symbol}.NS`;
}

export function tryNormalizeSymbol(input: unknown): string | null {
  try {
    return normalizeSymbol(input);
  } catch {
    return null;
  }
}
