# Target project structure

```text
MarketLens/
├── client/                         # React + Vite + TypeScript
│   └── src/
│       ├── app/                    # App shell, router, providers
│       ├── components/
│       │   ├── layout/             # Header, sidebar, page shell
│       │   ├── uploads/            # Shared file picker/status components
│       │   ├── shareholding/       # Shareholding upload + extracted preview
│       │   ├── xbrl/               # Financial XBRL upload + fact preview
│       │   └── research/           # Agent cards, data tables, source badges
│       ├── features/
│       │   ├── auth/               # Future authentication
│       │   ├── stocks/             # Symbol search and stock workspace
│       │   ├── filings/            # Filing history/detail
│       │   ├── research/           # Research run/results
│       │   └── reports/            # PDF/CSV downloads
│       ├── services/               # Typed API client
│       ├── hooks/
│       └── styles/
├── server/                         # Node + Express + TypeScript
│   └── src/
│       ├── config/                 # Env, MongoDB, service clients
│       ├── models/                 # Mongoose schemas
│       ├── routes/                 # Versioned REST routes
│       ├── controllers/            # HTTP boundary only
│       ├── services/
│       │   ├── filings/             # Upload orchestration, persistence, query
│       │   ├── research/            # Research orchestration and evidence assembly
│       │   ├── market-data/         # NSE/BSE/Yahoo/provider adapters
│       │   ├── ai/                  # Gemini/Groq adapter and agent prompts
│       │   ├── reports/             # PDF/CSV output
│       │   └── monitoring/          # Monitoring and alert workflows
│       ├── middleware/              # Errors, validation, upload, rate limits
│       ├── validators/
│       ├── jobs/                    # BullMQ workers (later phase)
│       └── utils/
├── python-service/                 # Temporary FastAPI parser microservice
│   └── app/
│       ├── routers/                 # Internal parse endpoints
│       ├── services/                # V24 parser adapters
│       └── schemas/                 # Pydantic request/response models
├── infra/                           # Compose, local Mongo init, deployment
├── tests/                           # API, Python, and end-to-end tests
├── docs/                            # Plan, API contract, data model
├── legacy-v24/                      # Original V24, migration reference only
├── docker-compose.yml
├── .env.example
└── README.md
```

## Ownership boundaries
- React owns presentation and user interaction only.
- Express owns public API, validation, MongoDB persistence, AI calls, research orchestration, reports and monitoring.
- Python FastAPI owns specialist file parsing only during the transition.
- MongoDB stores metadata, normalized data, raw parse snapshots, research runs and evidence links.
- Local upload storage holds original file bytes; MongoDB stores their metadata and SHA-256.
