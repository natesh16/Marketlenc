export function isRateLimitExempt(reqPath: string): boolean {
  return (
    reqPath === '/v1/health' ||
    reqPath === '/v1/ready' ||
    reqPath === '/v1/market/stream/quotes' ||
    reqPath === '/v1/alerts/stream' ||
    /^\/v1\/research\/[^/]+\/stream$/.test(reqPath)
  );
}
