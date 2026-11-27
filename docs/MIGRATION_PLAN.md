# MarketLens V24 → MERN Migration Plan

## 1. Objective
Migrate the V24 Flask application to a React + Express + MongoDB application while retaining a temporary Python processing microservice for existing specialist parsers. The first delivery priority is the two filing workflows: upload → extract → persist → preview → select evidence → AI research → PDF report.

## 2. V24 baseline inventory (source inspected)

### Existing application routes
| V24 Flask route | Target route | Purpose |
|---|---|---|
| `GET /health` | `GET /api/v1/health` | API and dependency health |
| `GET /api/config/status` | `GET /api/v1/config/status` | Safe provider configuration diagnostics |
| `POST /api/research` | `POST /api/v1/research` | Run multi-agent stock research |
| `POST /api/shareholding/upload` | `POST /api/v1/filings/shareholding` | Import NSE/BSE shareholding files |
| `POST /api/financial-filings/upload` | `POST /api/v1/filings/financial-xbrl` | Import financial XBRL XML/ZIP |
| `POST /api/reports/pdf` | `POST /api/v1/reports/pdf` | Generate PDF report |
| `POST /api/monitor/check` | `POST /api/v1/monitor/check` | Price/news monitoring analysis |
| `GET /api/email/status` | `GET /api/v1/notifications/email/status` | Email configuration status |
| `POST /api/email/test` | `POST /api/v1/notifications/email/test` | Test email delivery |
| `POST /api/monitor/email-alert` | `POST /api/v1/notifications/monitor-alert` | Send monitoring alert |

### Existing V24 capabilities to preserve
- Five-agent research sequence: fundamental, technical, news, risk and chief synthesis.
- Market snapshot, valuation/fundamental metrics, annual/quarterly statements, dividends and technical indicators.
- Official shareholding ingestion for CSV, XLSX, XML/XBRL and ZIP, including BSE XBRL taxonomy handling.
- Financial-result XBRL ingestion: contexts, units, numeric facts, mapped and unmapped concepts, dimensions, periods and source SHA-256.
- Separate upload response extraction previews.
- Source registry, data-quality notes, AI-provider fallback, PDF/CSV exports.
- Monitoring check and email alerts.

## 3. Target architecture

```text
React + Vite client
       │ HTTPS / JSON / multipart
       ▼
Express + TypeScript API ───────── MongoDB (local)
       │                                  │
       ├── Research orchestration         ├── stocks
       ├── AI provider adapter            ├── filings + raw parse payloads
       ├── Market-data adapters           ├── normalized shareholding records
       ├── PDF/CSV export                  ├── normalized XBRL facts
       └── Job enqueue (later)             └── research runs / evidence links
       │
       ▼ internal service-to-service HTTP
Python + FastAPI processing microservice
       ├── Existing BSE/NSE shareholding parser (ported/wrapped from V24)
       └── Existing XBRL parser (ported/wrapped from V24)
```

The browser never calls the Python service directly. Express validates the request, forwards the file to the private Python service, validates its response, persists the result in MongoDB and returns a preview DTO to React.

## 4. Phased implementation and acceptance criteria

### Phase 0 — Baseline and contracts (this delivery)
- Preserve V24 source under `legacy-v24/`.
- Define target structure, endpoint contracts, data model and migration order.
- Acceptance: plan and scaffold reviewed before implementation begins.

### Phase 1 — Local MERN foundation
- Create Vite React + TypeScript client and Express + TypeScript API.
- Add MongoDB connection, health/readiness endpoints, central error handling, request validation, upload limits and CORS.
- Add local Docker Compose for MongoDB; Redis is optional/inactive until jobs are introduced.
- Acceptance: client loads, API health passes, MongoDB read/write smoke test passes.

### Phase 2 — Python extraction service and upload workflows (highest priority)
- Wrap V24 shareholding parser and financial XBRL parser behind FastAPI endpoints.
- Add file type/size checks, ZIP traversal protection, XML DTD/entity rejection, SHA-256 and per-file error isolation.
- Express stores original file metadata and parse results in MongoDB.
- React provides two independent upload panels and two independent extraction result views.
- Shareholding preview: company/symbol/ISIN/report date, category rows, percentages, share counts, source contexts, validation warnings.
- XBRL preview: filing metadata, basis, periods/contexts, mapped facts, unmapped facts, units, dimensions, concept names, decimals and source hash.
- Acceptance: upload supplied ITC BSE shareholding XML and a known financial XBRL instance; preview must match parser output; records survive API restart.

### Phase 3 — Filing query and AI evidence integration
- Add filing list/detail endpoints filtered by symbol, type, period and basis.
- Research orchestration fetches only matching symbol filings and creates explicit evidence references.
- AI prompts distinguish filing evidence from provider estimates; no double counting nested categories or mixing incompatible contexts.
- Store research input snapshot, agent outputs, provider/model metadata and evidence IDs.
- Acceptance: research result and PDF list the exact filing sources used; uploaded filing for another symbol is never included.

### Phase 4 — Market data and research agent migration
- Port market-data provider adapters and five-agent orchestration to TypeScript incrementally.
- Keep deterministic numeric calculations outside LLM calls.
- Gemini/Groq fallback with timeout, retry/backoff, 429/413 handling, token/input budgets and provider error diagnostics.
- Acceptance: parity fixtures compare V24 and MERN normalized data; each agent can fail independently with explicit status.

### Phase 5 — Reports, monitoring and email
- Port PDF/CSV exports and monitoring endpoints.
- Preserve report sections and provenance; align dashboard/PDF technical indicators to one calculation payload.
- Port email status/test/alert workflows with secrets server-side.
- Acceptance: PDF and CSV download, monitor check and email test pass in local integration tests.

### Phase 6 — Hardening and cutover
- Add auth only when user accounts are required; until then bind local service to localhost and do not expose it publicly.
- Add rate limits, structured logs, audit trail, backup/restore, upload retention policy, dependency pinning and security review.
- Run regression, upload security, API, browser and restart-persistence tests.
- Cut over only after feature parity sign-off; keep V24 rollback path.

## 5. Key implementation decisions
- Local MongoDB is the primary persistence store. Supabase is not required for this target.
- Store large original uploads outside MongoDB by default (local managed upload directory); store path, size, MIME, SHA-256 and parse output in MongoDB. GridFS can be considered if database-managed binary storage is needed.
- Store parsed facts in collections with indexes rather than embedding unbounded XBRL fact arrays in one document. Keep a raw parser payload snapshot for traceability.
- Use a private Python service only for extraction initially. The MERN API owns authorization, persistence, orchestration and user-facing contracts.
- Do not rewrite parser logic until parser fixtures and parity tests exist.
- The Python service is temporary: define stable JSON contracts so the parsers can later be ported to Node without changing React or Express routes.

## 6. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Different output during parser port | Keep V24 parsers and golden fixtures; compare outputs before replacement |
| Large XBRL payloads | Stream uploads, enforce limits, store facts in batches, paginate preview |
| Context/dimension mix-ups | Preserve context IDs and dimensional metadata; group by exact context |
| Shareholding double count | Mark parent/child category hierarchy and calculate totals from explicit non-overlapping rows |
| AI provider quota/errors | Provider adapter, bounded inputs, retry/backoff and visible per-agent status |
| Local MongoDB unavailable | Readiness endpoint reports dependency state; never claim persistence if DB write failed |
| Secrets leaked to frontend | Server-only environment variables and safe config-status endpoint |

## 7. Definition of done for the migration
All V24 features listed above are available in the MERN UI/API; both upload workflows produce separate inspectable previews; extracted evidence persists in local MongoDB; research uses only matching, validated filings; PDF/CSV reports preserve provenance; tests pass; and V24 can be retained as rollback until acceptance.
