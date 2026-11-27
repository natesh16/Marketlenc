# V24 baseline inventory

Inspected files in uploaded V24 ZIP:
- `app.py`: Flask routes for health/config, research, shareholding upload, financial XBRL upload, PDF, monitoring and email.
- `orchestrator.py`: calls five specialist agents in sequence using `fetch_market_pack`.
- `providers/india_official.py`: official shareholding ingestion, including BSE XBRL-specific handling.
- `providers/xbrl_ingestion.py`: financial XBRL parsing and fact/context extraction.
- `providers/market_data.py`: market data pack assembly and uploaded filing evidence handoff.
- `providers/ai_provider.py`: Gemini/Groq provider adapter.
- `providers/report_export.py`: PDF report generation.
- `providers/free_research_sources.py`: free research/monitoring sources.
- `providers/persistence.py`: optional Supabase persistence in V24; to be replaced by MongoDB.
- `agents/`: fundamental, technical, news, risk and research synthesis agents.
- `static/app.js`, `static/style.css`, `templates/index.html`: existing UI to be rebuilt in React.

The V24 README describes parser constraints including exact-context grouping, retained unmapped facts, no automatic statement reconciliation, and explicit caution around standalone/consolidated basis. These constraints are carried into the migration design.
