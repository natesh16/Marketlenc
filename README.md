# MarketLens — evidence-first Indian equity research (MERN + Python)

MarketLens is a local-first stock research workspace for NSE/BSE equities. It combines live-ish quotes, deterministic technical and fundamental signals, uploaded exchange filings, on-demand multi-agent AI research, and auditable alerts.

The application is deliberately honest about its inputs: market data is labelled with provider, delay and observation time, AI agents run only on supplied evidence and document gaps, and every filing keeps its original bytes, SHA-256 and parser version.

## Architecture

```
React + Vite  ──HTTP/SSE──▶  Express API (Node/TS)  ──HTTP──▶  Python FastAPI
                                   │                              │
                                   │                              ├─ yfinance quotes/candles
                                   │                              ├─ V24 XBRL / shareholding parsers
                                   │                              └─ Gemini → Groq agents
                                   └── MongoDB (filings, research runs, quotes, watchlist, alerts)
```

- **Client** (`client/`): watchlist, live quote table, research workspace, filing intake and alert console.
- **API** (`server/`): validation, persistence, caching, async research queue, SSE fan-out, alert engine, e-mail delivery.
- **Processing** (`python-service/`): market clock, quotes/candles, filing parsers and the five-agent research pipeline.
- **MongoDB** is the only database. Redis is **not required**; the durable research queue is MongoDB-backed and runs in-process.

## Prerequisites

- Node.js 20+ (tested on Node 25)
- Python 3.11/3.12 with `pip`
- MongoDB 7 (local install or Docker)
- Optional: Docker Desktop for the all-in-one Compose stack

## Quick start (local development)

```powershell
# 1. Configuration
Copy-Item .env.example .env
#    Fill GEMINI_API_KEY and/or GROQ_API_KEY for AI research.
#    Without keys the deterministic pipeline still runs and agent_health
#    reports 0/5, rather than inventing analysis.

# 2. MongoDB (skip if already running on 127.0.0.1:27017)
docker compose up -d mongodb

# 3. Python processing service
cd python-service
py -3.12 -m pip install -r requirements.txt
py -3.12 -m uvicorn app.main:app --host 127.0.0.1 --port 8001

# 4. Express API
cd ../server
npm install
npm run dev

# 5. React client
cd ../client
npm install
npm run dev
```

Open <http://localhost:5173>. Vite proxies `/api` to `http://localhost:5000`.

### Production-style local run

```powershell
cd client; npm run build
cd ../server; npm run build
npm start
```

`npm start` serves the API **and** the built React app from <http://localhost:5000> (SPA deep links included).

### Docker Compose

```powershell
Copy-Item .env.example .env   # fill provider keys
docker compose up -d --build
```

Services: `mongodb`, `python` (8001), `api` (5000, serves the built client). Uploads persist in the `marketlens_uploads` volume. The optional `redis` profile is unused by the current build.

## Configuration

All runtime configuration lives in the repository-root `.env`; `server/src/config/env.ts` validates it with Zod and fails fast on invalid values. See `.env.example` for every variable. Highlights:

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Mongo connection string. |
| `PYTHON_SERVICE_URL`, `PYTHON_SERVICE_TOKEN` | Private Python service address and shared token. |
| `RESEARCH_CONCURRENCY`, `RESEARCH_MAX_ATTEMPTS`, `RESEARCH_CACHE_MINUTES` | Async research queue behaviour. |
| `QUOTE_POLL_INTERVAL_MS`, `QUOTE_SNAPSHOT_PERSIST_MS` | SSE cadence and quote snapshot persistence. |
| `ALERT_SWEEP_INTERVAL_MS` | Alert evaluation cadence during market hours. |
| `MARKET_DATA_DELAY_SECONDS` | Honest delay label attached to quotes (default 900 s). |
| `NSE_HOLIDAYS` | Comma-separated ISO dates overriding the built-in list. |
| `RATE_LIMIT_*` | Global and research-specific limits. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `ALERT_EMAIL_TO`, `ALERT_EMAIL_ENABLED` | Optional e-mail alerts. |

Never place provider keys in `VITE_*` variables; they are compiled into the browser bundle.

## Data honesty rules

1. **Quotes are delayed unless a licensed feed is configured.** Yahoo Finance via `yfinance` is unofficial and usually delayed ~15 minutes. Payloads carry `provider`, `delay_seconds`, `as_of`, `market_state` and `is_stale`.
2. **Fallback is explicit.** If the provider fails, the last `QuoteSnapshot` is returned with `is_stale: true` and a human-readable `stale_reason`.
3. **Indicators are deterministic.** RSI/MA/52-week values are computed in Python from price history, not by an LLM.
4. **AI is evidence-bound.** Express sends a bounded, attributed filing packet with each run. The Python service records `evidenceHash`, `uploaded_filings` and `official_financial_filings`; agent output includes confidence, provider and missing-data notes.
5. **Failed agents are visible.** `agent_health.complete` is false when any agent fails; the UI never presents a partial run as complete.
6. **Alerts are auditable.** Every trigger stores the rule, values, dedupe key, e-mail delivery status and read state.
7. **Market clock is IST.** `PRE_OPEN | OPEN | CLOSED | HOLIDAY` with configurable NSE holidays.

## Tests and verification

```powershell
cd server;  npm test          # vitest: symbols, market clock, alert rules
cd server;  npm run build     # TypeScript
cd client;  npm run build     # tsc + Vite production bundle
cd python-service; py -3.12 -m compileall -q app agents orchestrator.py providers
```

Smoke endpoints:

```powershell
Invoke-RestMethod http://127.0.0.1:5000/api/v1/health
Invoke-RestMethod http://127.0.0.1:5000/api/v1/ready
Invoke-RestMethod "http://127.0.0.1:5000/api/v1/market/quotes?symbols=TCS,INFY"
Invoke-RestMethod http://127.0.0.1:5000/api/v1/market/status
```

## API and documentation

- `docs/API_CONTRACT.md` — every implemented endpoint.
- `docs/MIGRATION_PLAN.md` — phase-by-phase migration record.
- `docs/DATA_MODEL.md` — collections and provenance fields.
- `docs/PROJECT_STRUCTURE.md` — repository layout.
- `legacy-v24/` — read-only V24 baseline retained for reference and parity checks.

## Operational notes

- **Single-instance by design.** The research queue and SSE bus are in-process. For multi-instance deployment, move the queue to Redis/BullMQ and add a shared event transport; the schema and API already separate run state from transport.
- **Uploads** live under `UPLOAD_DIR`; back up MongoDB and that directory together.
- **Graceful shutdown** stops the queue after in-flight runs, closes SSE connections, disconnects Mongo and exits within 25 s.
- **Rate limiting** is per-process; configure `TRUST_PROXY` only behind a proxy you control.

## Disclaimer

MarketLens is a research aid, not investment advice. Verify every figure against the original exchange filing and a licensed market-data source before acting.
