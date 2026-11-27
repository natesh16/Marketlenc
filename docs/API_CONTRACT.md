# API contract (v1, implemented)

All public routes are served by Express under `/api/v1`. Every error uses:

```json
{ "error": { "code": "invalid_symbol", "message": "…", "details": [], "requestId": "…" } }
```

Symbols are normalized to the base NSE/BSE ticker (`tcs.ns`, `TCS`, `tcs` → `TCS`). The Python service adds `.NS` when it calls the quote provider.

## Health and configuration

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/health` | Process liveness, version and IST market clock. |
| GET | `/ready` | MongoDB + Python readiness, 503 when degraded. Cached 5 s. |
| GET | `/config/status` | Safe configuration summary: AI/e-mail/Python booleans, market-data label. Never returns secrets. |

## Market data

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/market/status` | IST market clock plus provider, delay and cache TTLs. Falls back to the local clock if Python is down. |
| GET | `/market/quotes?symbols=TCS,INFY` | Batch quotes. `force=true` bypasses the memory cache. |
| GET | `/market/quotes/:symbol` | Single quote. |
| GET | `/market/quotes/:symbol/candles?interval=5m&range=1d` | Allowed intervals `1m,5m,15m,30m,1h,1d`; ranges `1d,5d,1mo,3mo,6mo,1y`. |
| GET | `/market/stream/quotes?symbols=TCS,INFY` | Server-Sent Events. `quotes` events every `QUOTE_POLL_INTERVAL_MS`; `meta` then `quotes`. |

Every quote carries `provider`, `delay_seconds`, `as_of`, `market_state`, `is_stale` and, on failure, `stale_reason`. When the provider is unavailable the last `QuoteSnapshot` from MongoDB is returned and explicitly labelled stale.

## Watchlist

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/watchlist` | Stored symbols. |
| GET | `/watchlist/quotes` | Watchlist items plus live quotes. |
| POST | `/watchlist` | `{ "symbol": "TCS", "displayName"?: string, "alertsEnabled"?: boolean }`; idempotent upsert. |
| PATCH | `/watchlist/:symbol` | `displayName`, `alertsEnabled`, `notes`. |
| DELETE | `/watchlist/:symbol` | Remove. |

## Research

Research is asynchronous. The job is persisted in MongoDB, executed by the in-process queue and streamed over SSE.

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/research/:symbol` | Body `{ "refresh"?: boolean, "wait"?: boolean }`. Returns `202 { runId, run, deduped, cached }`. A recent completed run is reused for `RESEARCH_CACHE_MINUTES` unless a newer filing exists or `refresh=true`. `wait=true` blocks up to `RESEARCH_TIMEOUT_MS` (compatibility mode). |
| GET | `/research/runs?symbol=TCS&limit=25` | Run history summaries. |
| GET | `/research/runs/:id` | Full run, including `result` and `progress`. |
| GET | `/research/runs/:id/stream` | SSE `run` events: `snapshot`, `progress`, `retrying`, `completed`, `failed`. |
| GET | `/research/:symbol/latest` | Latest completed run. 404 when none exists. |
| GET | `/research/:symbol/history` | Last 10 runs. |

The evidence packet is assembled by Express from MongoDB filings (shareholding + financial XBRL) and sent to Python with each run, so the Python service never reads a second database. `evidenceHash` and `evidenceFilings` are stored on the run for traceability.

Run statuses: `queued → running → completed | failed`. Failures retry up to `RESEARCH_MAX_ATTEMPTS`; runs recovered after a restart are requeued.

## Filings

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/filings/shareholding` | Multipart `symbol`, `file`. CSV/XLS/XLSX/XML/XBRL/ZIP. |
| POST | `/filings/financial-xbrl` | Multipart `symbol`, `basis=unspecified\|standalone\|consolidated`, `file`. XML/XBRL/ZIP. |
| GET | `/filings?symbol=TCS&type=shareholding&limit=50` | Metadata only. Unique constraint on `(symbol, filingType, sha256)`; duplicates return 200 with `status: "duplicate"`. |
| GET | `/filings/:id` | Full filing + rehydrated `extracted` payload. |
| GET | `/filings/:id/facts?group=mapped\|unmapped\|all&offset=0&limit=100` | Flattened XBRL facts (mapped and unmapped). |
| GET | `/filings/:id/original` | Original bytes as a download. |
| DELETE | `/filings/:id` | Removes the document, original file and offloaded parse JSON. |

Parse payloads larger than `MAX_INLINE_PARSE_MB` are written to `<upload>.parsed.json` and rehydrated on read.

## Alerts

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/alerts/rules?symbol=TCS` | List rules. |
| POST | `/alerts/rules` | `{ symbol, type, params, cooldownMinutes?, notifyEmail?, enabled? }`. Types: `price_above`, `price_below`, `change_pct_above`, `change_pct_below`, `year_high_break`, `year_low_break`, `rsi_above`, `rsi_below`. |
| PATCH | `/alerts/rules/:id` | Toggle or tune a rule. |
| DELETE | `/alerts/rules/:id` | Delete a rule. |
| GET | `/alerts/events?symbol=TCS&unread=true&limit=50` | Stored events + unread count. |
| POST | `/alerts/events/:id/read` | Mark one event read. |
| POST | `/alerts/events/read-all` | Mark all read. |
| POST | `/alerts/sweep` | Force one evaluation cycle (works outside market hours). |
| GET | `/alerts/stream` | SSE: `snapshot` then `alert` per new event. |

The scheduler evaluates rules every `ALERT_SWEEP_INTERVAL_MS` while the market is open. Events are deduplicated by `ruleId:type:time-bucket` and rate-limited by the rule's cooldown. E-mail delivery is attempted through Resend when enabled and recorded per event (`delivered`, `deliveryNote`).

## Monitoring helper

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/monitor/check` | `{ "symbol": "TCS" }` → quote, deterministic MA/RSI signals, market clock and the latest research summary. |

## Internal Python service (never public)

Protected by `X-Service-Token` when `PYTHON_SERVICE_TOKEN` is set. Express is the only client-facing API.

| Method | Path |
| --- | --- |
| GET | `/internal/health` |
| GET | `/internal/market/status` |
| GET | `/internal/quotes?symbols=TCS.NS,INFY.NS` |
| GET | `/internal/quotes/:symbol` |
| GET | `/internal/quotes/:symbol/candles` |
| POST | `/internal/parse/shareholding` (multipart) |
| POST | `/internal/parse/financial-xbrl` (multipart) |
| POST | `/internal/research/:symbol` (JSON `{ refresh, evidence }`) |
