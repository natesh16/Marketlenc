# Phase 2 implementation status

Implemented in this migration build:
- FastAPI endpoints wrapping the retained V24 shareholding and financial XBRL parsers.
- Express multipart upload endpoints and a Mongoose filing model.
- Original upload storage, SHA-256 duplicate detection, parser error handling and extraction persistence.
- React upload form with separate shareholding and financial XBRL previews.
- XBRL preview separates mapped metrics from unmapped facts and preserves period/context/dimension evidence.

Not yet implemented: async job queue, authentication/authorization, malware scanning, ZIP bomb central-directory validation beyond parser safeguards, pagination, filing deletion/retention, AI research handoff, and production object storage. Run locally only until these controls are added.
