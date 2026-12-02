export function isRateLimitExempt(reqPath: string): boolean {
  return (
    reqPath === '/v1/health' ||
    reqPath === '/v1/ready' ||
    reqPath === '/v1/market/stream/quotes' ||
    reqPath === '/v1/market/stream/india-overview' ||
    reqPath === '/v1/alerts/stream' ||
    reqPath === '/v1/alerts/monitor/stream' ||
    /^\/v1\/research\/[^/]+\/stream$/.test(reqPath)
  );
}
