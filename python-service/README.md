# Temporary Python processing service

FastAPI will wrap the existing V24 specialist parsers during the migration. Planned internal routes:
- `POST /internal/parse/shareholding`
- `POST /internal/parse/financial-xbrl`

The original implementations are preserved in `../legacy-v24/providers/india_official.py` and `../legacy-v24/providers/xbrl_ingestion.py`. The adapters are intentionally not connected in this planning scaffold; Phase 2 will add golden-fixture parity tests before exposing these endpoints to Express.

## Phase 2 parser endpoints

Run `uvicorn app.main:app --reload --host 127.0.0.1 --port 8001` from this directory.

- `POST /internal/parse/shareholding` — multipart field `file`; accepts CSV, XLS/XLSX, XML/XBRL and ZIP.
- `POST /internal/parse/financial-xbrl` — multipart fields `file`, `symbol`, optional `basis` (`standalone`, `consolidated`, `unspecified`); accepts XML/XBRL and ZIP.
- Both endpoints require `x-service-token` when `PYTHON_SERVICE_TOKEN` is configured.

The V24 parser modules are copied into `providers/` as the active parser implementation. `legacy-v24/` remains the read-only baseline. The Python service parses in memory and returns structured evidence; Express persists the original upload and parsed result in MongoDB.
