## 1. What I inspected

I read the whole runnable surface: `client/src/app/App.tsx`, `server/src/index.ts` + both route files + `models/Filing.ts`, `python-service/app/*`, `orchestrator.py`, all 5 agents, `providers/market_data.py`, `free_research_sources.py`, `ai_provider.py`, `india_official.py` (parse/persistence parts), plus `docs/`, `docker-compose.yml`, `.env.example` and the `legacy-v24` reference (which still contains monitoring, email and PDF features).

## 2. How the application works today

Three tiers, two real features (research + filing upload), one shared Mongo store.

```
React (App.tsx, one 16 KB page)
   │  fetch http://localhost:5000/api/v1   (hardcoded)
   ▼
Express (index.ts, 2 routers)
   ├── /filings/*  → multer → SHA-256 → dedupe → save bytes to disk
   │                  → forward to FastAPI parser → store parsed JSON in Mongo
   └── /research/:symbol → proxy (180 s timeout) → FastAPI
                                   │
                                   ▼
                    FastAPI (app/main.py, app/research.py)
                      ├─ /internal/parse/*   (V24 parsers)
                      └─ /internal/research/{symbol} → orchestrator.py
                                                      │
                        fetch_market_pack() ── yfinance 1y DAILY bars, info,
                        │                      3 annual + 12 quarterly statements,
                        │                      dividends, holders, AMFI, NSE PE,
                        │                      Google News RSS (7d), Fincrux/Stoxim
                        ▼
                      5 sequential LLM calls (fundamental → technical → news
                      → risk → synthesis), each with a fresh Gemini/Groq client
```

**Research flow reality check**
- `market.price` is the **last daily close**, and `change_pct` is last close vs. previous close. No intraday bar, no tick, no last-trade timestamp anywhere.
- Indicators (MA50/MA200/RSI-14) are recomputed from 1-year daily closes on every request.
- One HTTP request does *all* of it: ~4–8 provider calls + 5 LLM round-trips, no cache, no progress, no partial results. UI just shows "Fetching data and analysing…".
- `refresh: true` is sent by Express but **ignored** — `complete_research()` in `app/research.py` has no body parameter (`ResearchRequest` is declared but dead).
- `source_links` are hardcoded in Express; `uploaded_filings` is metadata only.

**Upload flow reality check**
- Bytes → disk, metadata + full `extracted` payload → `Filing.extracted` (Mixed).
- **Critical gap:** MERN uploads never reach the AI. `market_data.py` reads official filings via `providers/persistence.py`, which reads Supabase or a Python **in-process dict**. Express writes to **Mongo** and never calls `save_filing()`/`save_financial_filing()`. So `official_financial_filings` and promoter/DII/FII from uploaded filings are always empty in research, exactly as the Phase 2D note admits.

**What is *not* real-time at all**
- No watchlist, no monitoring endpoint, no scheduler, no alerts, no streaming. `fetch_monitoring_snapshot()` already exists in `python-service/providers/free_research_sources.py` but **nothing calls it** — V24's monitoring/direction-agent/email features were left behind, and `docs/API_CONTRACT.md` still advertises routes that don't exist.

## 3. Findings that block real-time stock analysis

| # | Finding | Impact | Where |
|---|---|---|---|
| 1 | Daily-close-only market data; no intraday/quote path | "Real-time" is impossible today | `market_data.py:78,93-99,299` |
| 2 | Synchronous 5-agent run in one request, 180 s cap | Slow, times out, no retry/resume | `orchestrator.py`, `researchRoutes.ts:6` |
| 3 | No caching of market pack / AI responses | Every click re-pays provider + LLM quota | `ai_provider.py`, `market_data.py` |
| 4 | Uploaded filings never injected into AI evidence | Research ignores the user's own filings | `persistence.py` vs Mongo |
| 5 | No jobs/scheduler; Redis + BullMQ declared but unused | No background monitoring, no alerts | `docker-compose.yml` (`profiles: jobs`) |
| 6 | No SSE/WebSocket, no client polling | UI only updates when the user clicks | `App.tsx` |
| 7 | No research persistence (`research_runs` model absent) | No history, diffing, or audit | `DATA_MODEL.md` vs `server/src/models` |
| 8 | No market clock / `as_of` / delay disclosure in UI | Users may read delayed data as live | `App.tsx:77` |
| 9 | No rate limiting, validation, central error handler, logging | Multer/parser errors return HTML 500s; LLM endpoints unbounded | `server/src/index.ts` (deps installed but unused) |
| 10 | `useEffect` refetch on every keystroke, no debounce/abort | Request storm + stale-response races | `App.tsx:36` |
| 11 | Hardcoded API base, one monolithic component, no routing/charts (deps installed, unused) | Not deployable, not extensible | `App.tsx:3` |
| 12 | Full XBRL `extracted` blob in one Mongo doc; unbounded facts | 16 MB doc ceiling, slow reads | `models/Filing.ts:13` |
| 13 | Filings are not fed into provider fallbacks; NSE/BSE scrapes are unretried/unbounded | Fragile, silent stale data | `india_official.py`, `market_data.py` |
| 14 | Prompt evidence silently truncated at 18 000 chars mid-JSON | Agent may lose the very facts it needs | `ai_provider.py:14` |

## 4. Target design for real-time

**Rule 1 — separate the "fast loop" from the "slow loop".**
Fast loop = quotes/candles/deterministic signals every 5–30 s. Slow loop = LLM research, triggered by *events* or explicit user request. Never call an LLM per tick.

**Rule 2 — one honest freshness contract** on every payload: `as_of`, `provider`, `delay_seconds`, `market_state` (`PRE_OPEN|OPEN|CLOSED|HOLIDAY`), `is_stale`. The UI must show "Delayed 15 min · Yahoo" rather than implying live.

```
Broker WS / vendor REST / Yahoo intraday
        │
  Python quote ingest (providers/quotes.py)  →  Redis: latest:{SYM}, candles:{SYM}:1m
        │                                              │
  FastAPI /internal/quotes, /internal/candles          │
        │                                              │
  Express  /api/v1/quotes   /api/v1/stream/quotes (SSE)◄┘
        │
  React useLiveQuotes() — EventSource, polling fallback, reconnect backoff
```

Practical source tiers (India-specific):
- **Tier 0 (free, now):** Yahoo `1m/5m` intraday polled every 30–60 s in market hours — ~15-min delayed, unofficial, honest label.
- **Tier 1 (true real-time, low cost):** broker WebSocket — Kite Connect, Fyers, Dhan, Upstox SmartAPI (needs an account; Kite has a monthly fee).
- **Tier 2:** licensed NSE/BSE vendor feed (NSE Data & Analytics / BSE).

## 5. Phased plan

**Phase R0 — Foundation & freshness contract (2–3 days)**
- Server: `config/` + zod schemas, central error middleware, request IDs, pino logs, `express-rate-limit` on research, `/ready` also checks FastAPI, env-driven CORS/limits.
- Client: Vite proxy + `API_BASE` env, split `App.tsx` into `features/{research,filings,watchlist}`, add `react-router`, typed API client, debounce + `AbortController`, `%` formatting, market clock (IST) and `as_of` badges.
- Mongo models: `ResearchRun`, `Watchlist`, `QuoteSnapshot`, `AlertRule`, `AlertEvent`, `NewsItem`.
- Python: per-provider timeouts, retries/backoff, timing logs, TTL cache keyed by symbol+market state.
- **Acceptance:** same features, builds clean, no keystroke request storm, errors are JSON.

**Phase R1 — Live quotes + watchlist (4–6 days) — the actual "real time"**
- `providers/quotes.py`: `QuoteAdapter` interface + Yahoo intraday adapter; Redis `latest:{sym}` + 1-min candle aggregation.
- FastAPI: `/internal/quotes`, `/internal/candles`, optional `/internal/stream`.
- Express: `GET /api/v1/quotes`, `GET /api/v1/stream/quotes` (SSE fan-out), watchlist CRUD.
- React: watchlist grid with live price, day %, sparkline (recharts is already a dependency), connection dot, auto-pause outside 09:15–15:30 IST, reconnect with backoff, polling fallback.
- **Acceptance:** during market hours the watchlist updates ≤10 s; stale/delayed state is explicit; SSE failure degrades silently to polling.

**Phase R2 — Async research + signal engine (5–7 days)**
- `POST /research/:symbol` → `202 {runId}`; BullMQ worker runs the pipeline; `GET /runs/:id` + SSE progress; results persisted with evidence IDs.
- Parallelize fundamental/technical/news, then risk, then synthesis; reuse one AI client; add token/step budget and cost logging.
- Cache market pack: 30 s when market open, 1 h when closed.
- **Evidence bridge fix:** Express assembles the evidence packet (selected filings, contexts, SHA-256, basis) and passes it into FastAPI — Python stops reading Supabase/in-memory.
- Deterministic signal engine: 1d/5d %, MA50/200 position & cross, RSI zones, volume z-score, 52w break, gap — recomputed on live candles, written as `QuoteSnapshot`/`SignalSnapshot`, diffed against previous to emit events.
- **Acceptance:** identical re-run costs zero LLM calls (evidence-hash cache); a research run survives Express restart; uploaded filings appear in agent evidence.

**Phase R3 — Alerts & monitoring (4–6 days)**
- Rule types: price move %, intraday high/low break, 52w break, RSI cross, MA cross, volume spike, new filing/announcement, new headline.
- Dedupe keys + cooldowns + quiet hours; in-app notification centre; Resend email (env vars already exist); optional Telegram/webhook.
- Scheduler: monitor sweep every 1–5 min during market hours; news every 15 min; filing watcher hourly; fundamentals daily after close.
- **Acceptance:** alert fires once, end-to-end within one sweep, and links to the triggering evidence.

**Phase R4 — True real-time feed + scale (1–2 weeks)**
- Broker/vendor WebSocket adapter, Redis pub/sub, multi-worker with backpressure, heartbeat/reconnect, load test 50–200 symbols.
- Intraday charts (1m/5m/15m), VWAP; keep every computed indicator out of the LLM.
- Prometheus metrics: provider latency/error rate, quote staleness age, LLM spend, job lag.

**Phase R5 — Trust, compliance, ops (ongoing)**
- Auth + per-user watchlists, audit trail, retention/backup, CI (typecheck + vitest + pytest + Playwright), runbooks.
- Data-licence attribution, "not investment advice", and no claim of exchange-real-time without a licensed feed.

**Quick wins for this week:** fix the keystroke refetch, env-based API base, `%` formatting + `as_of` display, `/ready` checking Python, JSON error handler, 429 on research, cache the market pack for 60 s, and wire `fetch_monitoring_snapshot()` into a single `POST /api/v1/monitor/check` so watchlist value exists before the full job system lands.

## 6. Two decisions I need from you

1. **Which data tier do you want to build against?** Free Yahoo intraday (fast to ship, ~15-min delayed, must be labelled) or a broker API such as Kite/Fyers/Dhan (true real-time, needs an account/key)?
2. **Is the first milestone "live watchlist + alerts" (recommended) or "faster/deeper research runs"?**

Tell me which, and whether you want this written as a plan document under `C:\Users\ELCOT\.opencode\plan` — I can save it there. I can't implement the changes in Plan mode; switch me to Build/Code and I'll start with Phase R0.