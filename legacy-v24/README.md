# MarketLens V13 — Cloud AI Multi-Agent Stock Research

## Goal
Run the research engine in the cloud. The user's computer only opens the hosted dashboard; no Ollama, local LLM, local database server or heavy local analysis is required.

## Agent workflow
1. Fundamental Agent — interprets available financial statements, growth, profitability, cash flow, leverage and valuation.
2. Technical Agent — interprets moving averages and RSI calculated from price history.
3. News Agent — summarizes returned headlines only.
4. Risk Agent — identifies financial, market, valuation and data-quality risks.
5. Chief Research Agent — synthesizes specialist outputs into a balanced research brief.

Important: numeric calculations and raw data retrieval are deterministic Python operations. AI agents interpret the evidence; they are not allowed to invent missing data or calculate financial statements from guesses.

## Free-tier stack
- Hosting: Render free web service (cold starts / idle spin-down; not production-grade).
- AI: Gemini API free tier as primary, Groq free developer tier as fallback. Free quotas and model availability can change.
- Market data: Yahoo Finance via yfinance fallback. Optional Tapetide adapter is included as an integration point; verify current API paths and your account quota before enabling.
- Database: no persistent user database is required in this initial single-user research deployment. Add Supabase PostgreSQL before implementing user accounts, saved reports or multi-user watchlists.

## Deploy online
1. Create a GitHub repository and upload this project.
2. Create a Render account and connect the repository.
3. Render detects `render.yaml`; deploy the `marketlens-v12-official-xbrl-research` web service.
4. In Render → Environment, add `GEMINI_API_KEY`. Create it in Google AI Studio.
5. Add `GROQ_API_KEY` as fallback. Create it in Groq Console.
6. Keep `AI_PRIMARY_PROVIDER=gemini`; set model names to models currently enabled in your provider accounts.
7. Deploy and open the Render URL. Test `/health`, then search a ticker.

Do not put API keys in frontend JavaScript, HTML, GitHub commits or screenshots. Keep them only in the backend environment variables.

## AI provider behavior
- Gemini is attempted first by default.
- If Gemini fails due to quota/network/configuration, Groq is attempted.
- If both fail, the dashboard still returns raw data and a clear AI-unavailable result.
- Provider limits are not unlimited. A fallback provider does not guarantee uninterrupted free access.

## Data limitations and next integration work
The Yahoo Finance fallback is unofficial and may be incomplete or delayed. It is not a substitute for exchange filings.
- DII/FII/promoter shareholding and history: integrate a verified NSE/BSE filing data source.
- Large/mid/small cap: map to the latest official AMFI classification list.
- ROCE/ROIC: implement from audited operating profit, tax, debt and equity inputs with source periods.
- Sector P/E: use a verified source and disclose methodology.
- Dividends: integrate historical corporate actions.
- Tapetide adapter: currently isolated behind `TAPETIDE_API_KEY`; confirm endpoint schema against the API account documentation before production use.
- Add Supabase Auth + Postgres before exposing private saved research to multiple users.

## Security
This starter is a single-user research demo and does not yet include account authentication, per-user data isolation, rate limiting or API-key based access control. Do not expose private user data until those are implemented. Add request throttling and cache provider responses before public launch.

## Disclaimer
Research assistance only, not personalized investment advice. Verify figures, corporate actions and filings independently. Never use AI-generated output as the sole basis for a trade.


## V9 Indian fundamental research upgrade

The V9 dashboard adds:
- Sector and industry details from the market-data provider.
- Market capitalisation and an explicit AMFI classification status. It does **not** guess large/mid/small category from a fixed market-cap threshold; official AMFI category is rank-based and requires the latest full-market-cap list.
- Shareholding fields where Yahoo Finance exposes them, plus available major/institutional/mutual-fund holder tables. DII/FII and promoter data are left unavailable unless directly supplied; institutional ownership is not split into DII/FII by guesswork.
- Up to three annual P&L periods: revenue, cost of revenue, gross profit, operating income/EBIT, interest expense, PBT, tax, net income and reported EPS.
- Basic and diluted EPS reported/calculated values and calculation inputs.
- Stock P/E, industry P/E when provider-supplied, ROE, ROCE, total/short-/long-term debt, cash, net debt, debt/equity, assets, current liabilities, equity, interest expense and cash flow.

### Formula definitions
- Basic EPS = (Net Income - Preferred Dividends) / Weighted Average Common Shares Outstanding.
- Diluted EPS = (Net Income - Preferred Dividends) / Diluted Weighted Average Shares (which should include dilutive securities).
- P/E = Market Price per Share / EPS.
- ROE = Net Income / Average Shareholders' Equity.
- ROCE = EBIT / (Total Assets - Current Liabilities), using available annual statement fields as an approximation.

### Data integrity warnings
Yahoo Finance/yfinance is an unofficial source and does not reliably provide Indian promoter/DII/FII history, AMFI category ranks or sector P/E benchmarks. The app displays unavailable fields rather than inventing values. Verify all figures against audited annual reports, NSE/BSE filings and the latest AMFI categorisation list. The three-year table includes only periods actually returned by the provider.

## V10 — official Indian data integration

### AMFI large/mid/small-cap classification
The app fetches the latest Excel workbook linked from AMFI's categorisation page, caches it for 24 hours, and classifies a company by official rank: ranks 1–100 Large Cap, 101–250 Mid Cap, and 251 onward Small Cap. If AMFI changes its workbook structure or the source is unreachable, the dashboard reports unavailable rather than guessing. Source: https://www.amfiindia.com/otherdata/categorisation-of-stocks

### NSE sector P/E benchmark
The app attempts to retrieve NSE's public index data and map the company's sector to a matching Nifty sector index. This is displayed as **NSE sector-index P/E**, not as an exact industry peer-group P/E. A true industry peer P/E requires a defined peer universe and consistent consolidated trailing-12-month earnings. Source: https://www.nseindia.com/market-data/index-performances

### Official NSE/BSE shareholding filings
NSE/BSE shareholding patterns are official quarterly company filings. Because the exchange filing pages and their data endpoints can change and may require browser/session handling, V10 provides a filing import control: download a company's detailed shareholding CSV/XLSX from the official exchange page, upload one or more quarter files, and run the research. The importer extracts promoter, mutual fund, FPI/FII and selected DII category rows where those labels and percentages are present. Review the imported rows: the exact CSV/XLSX layout varies by exchange export.

NSE: https://www.nseindia.com/companies-listing/corporate-filings-shareholding-pattern
BSE: https://www.bseindia.com/corporates/Sharehold_Searchnew.aspx

**Persistence:** configure the optional Supabase/Postgres backend below to retain uploaded quarterly filings. Without Supabase credentials, the app uses in-memory storage and uploaded filings are lost when the server restarts or a Render instance is recycled.

### Data interpretation notes
- AMFI classification is rank-based and is refreshed only when the latest AMFI workbook is published.
- Sector index P/E is a benchmark proxy, not the exact industrial/industry P/E.
- DII aggregation includes only the categories explicitly detected in the uploaded filing; do not treat it as complete if the export omits a category or labels differ.
- FPI categories are used for FII only where those explicit rows are present. No DII/FII estimate is inferred from total public or institutional ownership.
- The official NSE/BSE shareholding data upload is user-provided; the dashboard should be checked against the original filing before investment decisions.


### Optional Supabase persistence for filing history
1. Create a Supabase project and open SQL Editor.
2. Run the SQL below to create the private filing table.
3. Add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to local `.env` or Render Environment.
4. Keep the service-role key only on the backend. Never expose it to browser JavaScript or GitHub.

```sql
create table if not exists public.marketlens_shareholding_filings (
  id bigint generated by default as identity primary key,
  ticker text not null,
  period text,
  source_file text not null,
  filing_data jsonb not null,
  imported_at timestamptz not null default now(),
  unique (ticker, source_file)
);
alter table public.marketlens_shareholding_filings enable row level security;
-- Do not create anon/authenticated policies for this backend-only table.
```

The backend uses Supabase PostgREST with the service-role key to upsert and read the imported filing JSON. If Supabase variables are absent, the app falls back to in-memory storage and clearly reports that limitation. This table stores imported filing history only; it does not implement end-user authentication or multi-user authorization.

## V11 — financial performance and dividend intelligence

V11 extends V10 with:

- Quarterly income-statement history (up to 12 periods when returned by the provider), including revenue, gross profit, EBIT, interest, PBT, tax, net income and reported EPS.
- Quarterly balance-sheet/cash-flow context where available: total assets, debt, equity and operating cash flow.
- Dividend event history, annual **calendar-year** dividend-per-share totals, trailing-12-month dividend per share and an indicative trailing yield.
- Quarter-on-quarter promoter, DII, FII and mutual-fund percentage-point changes calculated from the two latest uploaded official shareholding filings.
- Updated fundamental-agent instructions to interpret quarterly momentum, dividends and ownership changes without inventing missing values.

### Important data-source limitations

The automated annual/quarterly statements and dividend event history are currently supplied by Yahoo Finance through `yfinance`, not a direct audited-filing parser. Coverage, period labels, adjustments and corporate-action completeness vary by company. Use the official NSE financial-results filing page and company filings to verify reported numbers: https://www.nseindia.com/companies-listing/corporate-filings-financial-results

For dividend ex-dates, record dates and declared amounts, verify against NSE corporate actions: https://www.nseindia.com/companies-listing/corporate-filings-actions

The dividend annual totals are calendar-year groupings, not financial-year totals. The trailing yield is trailing-12-month dividend per share divided by the latest price; it is not a forecast yield. The app does not calculate a payout ratio unless reliable matching EPS and dividend-period inputs are available.

Shareholding trend movement is a percentage-point difference between the two latest uploaded filing periods. It is not a percentage growth rate. Upload multiple quarterly NSE/BSE shareholding exports as described in V10 to populate it. If fewer than two comparable filing periods are present, the trend is shown as unavailable.

### V11 health check

`GET /health` returns version `11.0-financial-dividend`.


## V12 — Official NSE/BSE XBRL financial filing ingestion

V12 adds a user-controlled upload and parsing path for official exchange XBRL financial-result instance documents.

### Supported input
- `.xml` / `.xbrl` XBRL instance documents.
- `.zip` archives containing XBRL XML instance documents (taxonomy/linkbase files are deprioritized).
- Upload size is capped at 25 MB per HTTP request.
- PDF-only result attachments are not parsed in this release. Use the exchange's XBRL download / convert-to-Excel facility or obtain the actual XBRL instance file.

### How to use
1. Open NSE Integrated Filing – Financials or NSE Financial Results (links in the dashboard), or BSE Financial Results.
2. Search the company symbol and download the XBRL file for the relevant quarter.
3. Enter the ticker in MarketLens and select Standalone, Consolidated or Unspecified basis as appropriate.
4. Upload one or more XML/XBRL files or ZIP archives.
5. Run research again. The AI receives the preserved XBRL evidence as a separate evidence set; it does not silently merge it into Yahoo Finance annual/quarterly tables.
6. Review period end, instant/duration context, context ID, dimensions, unit, original concept name and source hash. Different contexts must not be mixed.

### Parser behavior and limitations
- The parser reads XBRL contexts, units, numeric facts, decimals/precision, explicit/typed dimensions and source-file SHA-256.
- It maps a conservative subset of common Ind-AS concepts to normalized names (revenue from operations, other income, finance costs, PBT, tax, PAT, basic/diluted EPS, assets, equity, borrowings, cash flows and selected expense lines).
- All unmapped numeric facts are retained in each context's `unmapped_facts` array in storage. The dashboard currently displays mapped facts to keep the table manageable.
- Facts are grouped by exact context ID. It does not combine standalone and consolidated facts, instant and duration facts, or dimension-specific segments.
- No automatic financial-statement reconciliation, PDF OCR, taxonomy linkbase label resolution, unit conversion, or restatement selection is claimed. Indian issuers can use different taxonomy namespaces and custom extensions; unmapped concepts should be checked against the filing's taxonomy and notes.
- Upload basis is user-supplied metadata, not proof that the filing is standalone or consolidated. Verify the exchange filing header.
- A later revision is stored as a separate filing if its source hash differs; the app does not automatically determine which revision supersedes another.

### Persistence
For Supabase persistence, create this additional table in SQL Editor:

```sql
create table if not exists public.marketlens_financial_filings (
  id bigint generated by default as identity primary key,
  ticker text not null,
  source_hash text not null,
  source_file text not null,
  filing_data jsonb not null,
  created_at timestamptz not null default now(),
  unique (ticker, source_hash)
);
alter table public.marketlens_financial_filings enable row level security;
-- Backend service role only. Do not create anon/authenticated policies.
```

The service-role key remains backend-only. Without Supabase, imports remain in process memory and disappear when the service restarts. This V12 persistence table is not user authentication or multi-tenant authorization.

### Official references
- NSE Integrated Filing – Financials: https://www.nseindia.com/companies-listing/corporate-integrated-filing
- NSE Financial Results: https://www.nseindia.com/companies-listing/corporate-filings-financial-results
- NSE XBRL Information / taxonomy downloads: https://www.nseindia.com/static/companies-listing/xbrl-information
- BSE Financial Results: https://www.bseindia.com/corporates/Comp_Resultsnew.aspx

NSE states that financial results from quarter ended March 2025 onward are available under Integrated Filing – Financials. NSE also provides XBRL information and taxonomy downloads. The exchange's own filing instructions should be followed for the current file type and submission format.

### V12 validation

Automated tests cover AMFI rank classification, shareholding aggregation, XBRL context grouping, mapped/unmapped fact retention, DTD rejection and ZIP-contained instance parsing. Python compilation and browser JavaScript syntax checks should be run before deployment. A live Flask route test requires installing `requirements.txt`.

### V12 health check
`GET /health` returns version `12.0-official-xbrl-ingestion`.


## V13 — Download generated research reports

V13 adds downloadable exports after a successful `/api/research` run.

### PDF report
- The dashboard displays a **Download PDF report** action after the research result is rendered.
- The PDF includes the company/market snapshot, valuation and fundamental metrics, annual and quarterly financial tables, dividend profile, shareholding history, technical indicators, AI agent summaries, news headlines, imported XBRL evidence, data-quality notes and disclaimer.
- The PDF is generated on demand by `POST /api/reports/pdf` using the completed result returned by `/api/research`.
- Reports are downloaded to the user's browser; the server does not permanently store them.

### CSV data export
- The dashboard also displays **Download CSV data**.
- The CSV contains market metrics, fundamental values, annual/quarterly financials, dividend events, shareholding values/history, technical indicators, AI summaries and mapped XBRL facts with source/context notes.
- CSV is intended for Excel or other spreadsheet tools. It is not an audited financial statement.

### Security and privacy
- The PDF endpoint accepts the current report JSON from the browser and validates that it contains a ticker.
- Keep this endpoint behind authentication/rate limiting before enabling a public multi-user deployment. This project remains a single-user research starter and does not yet implement account-level authorization.
- No generated report is persisted by default.

### V13 health check
`GET /health` returns version `13.0-report-downloads`.


## V14 — Multi-source free research data engine

V14 expands data collection without requiring paid market-data subscriptions.

### Included no-key sources
- **Yahoo Finance via yfinance:** existing market history, quote metadata, statements and technical indicator inputs. Unofficial; availability and throttling vary.
- **AMFI:** official large/mid/small-cap ranking workbook when available.
- **NSE public pages/API:** sector-index P/E proxy and filing references. Public endpoint access can be intermittent and applicable terms must be respected.
- **Google News RSS:** company-name and ticker search for recent headlines, filtered to the last seven days where publication timestamps are parseable. Headlines are not full article text and are not proof of a claim.
- **NSE/BSE company filings:** original quarterly shareholding and financial XBRL are still the preferred primary evidence. Upload support remains available.

### Optional zero-cost API plans
These services require the user to create a free account and place the API key in the server environment. Do not paste keys into source code or the browser.

1. **Fincrux Hobby** — documented free plan, five requests/day. Its company financials endpoint documents annual/quarterly financials, P&L, balance sheet, cash flows, ratios and quarterly/yearly shareholding. Add `FINCRUX_API_KEY`. MarketLens caches a company response for six hours to conserve the small daily quota.
   - API docs: https://fincrux.org/docs/company-financials
   - Free plan: https://fincrux.org/pricing
2. **Stoxim Free** — documented free plan, 500 requests/day. Its published modules include XBRL-derived financials, ratios, shareholding, corporate actions, governance and announcements. Add `STOXIM_API_KEY`. MarketLens searches for an ISIN, then requests the five published data modules; responses remain separate evidence.
   - API overview and pricing: https://www.stoxim.com/
   - API docs: https://docs.stoxim.com/

Free plan quotas, terms and availability can change. MarketLens does not promise a provider's uptime or data completeness. If a key is blank, that provider is shown as not configured and the app continues with other sources.

### How to enable optional free providers
1. Create a free account with Fincrux and/or Stoxim.
2. Generate API key(s).
3. Add `FINCRUX_API_KEY` and/or `STOXIM_API_KEY` to local `.env` or Render Environment.
4. Restart/redeploy MarketLens.
5. Run a stock research request. The dashboard's Free data-source coverage table shows provider status.
6. Provider responses are passed to the Fundamental Agent as separate, attributed evidence. They are not automatically combined with Yahoo series because reporting periods, units, and accounting bases may differ.

### Data quality rules
- No source is treated as universally authoritative for every field. Exchange-filed XBRL/shareholding remains primary for company disclosures.
- The app must not infer FII/DII from total institutional holding or estimate unavailable promoter ownership.
- Source status and raw provider payloads are retained so a user can inspect the evidence.
- Google News results are headlines and links only; the AI must not claim to have read the linked article body.
- A source returning `null`, an error or a stale timestamp remains unavailable; the AI must say so.
- Six-hour in-process caching reduces quota consumption. Restarting the service clears this cache.
- This is not a licensed real-time feed or a trading execution system. Use delayed/end-of-day data for research only and verify current quotes separately.

### V14 source registry
The API response includes `source_registry`, `provider_evidence`, and expanded `news` records. The UI displays the sources, cost type and current fetch/configuration status.
Health version: `14.0-multi-source-free-research`.


## V15 — Stock Monitoring Mode & Direction Agent

V15 adds a watchlist monitoring workflow.

### User workflow
- Add NSE/BSE tickers to Monitoring Mode from the dashboard.
- Watchlist is retained in this browser's local storage.
- Click **Check all now** to run a monitoring cycle immediately.
- While the dashboard is open, visible and active, MarketLens automatically refreshes the watchlist every 15 minutes.
- Each check fetches recent Yahoo Finance price history and Google News RSS headlines, then asks the configured Gemini/Groq agent to assess short-term directional bias.
- Each stock card displays the latest price, daily/5-day movement, RSI, AI outlook, confidence, news sentiment, positive/negative drivers, risks and linked headlines.
- Users can remove stocks from the watchlist.

### Direction analysis
The AI returns one of POSITIVE, NEGATIVE, NEUTRAL or INSUFFICIENT_DATA. It also separately classifies price signal and news sentiment. The analysis horizon is short-term (approximately 1–5 trading sessions). It is an evidence-based directional assessment, not a guaranteed prediction, price target or buy/sell recommendation. Confidence must be reduced when price/news evidence is missing or stale.

### Refresh and hosting limitations
- Monitoring refresh interval: 15 minutes, configurable in code.
- Google News RSS monitoring results are cached for 15 minutes per symbol.
- Price data is sourced through yfinance/Yahoo Finance and can be delayed or unavailable.
- News results are headline discovery, not complete article text. The agent must not claim to have read article bodies.
- Watchlist is stored in browser local storage, not the cloud account.
- **Monitoring runs only while the dashboard is open and the browser tab is active.** Closing the browser or allowing a free Render service to sleep stops checks. Email alerts are triggered only when the browser detects newly discovered headlines; this is not 24/7 server-side monitoring. Always-on monitoring requires a persistent worker/scheduler and durable server-side watchlist storage.
- Each check invokes an AI API; monitor fewer symbols or increase the interval to conserve free AI quotas.
- No trading orders are placed.

### V15 health check
`GET /health` returns version `15.0-stock-monitoring-agent`.


## V16 — New-news email alerts and directional outlook

V16 extends Stock Monitoring Mode with email alerts when a monitored ticker has newly discovered headlines.

### Email alert behavior
- Each browser watchlist item stores the set of previously seen headline URLs/titles.
- The first successful monitoring cycle creates a baseline and does not send a flood of old-news emails.
- On later checks, newly appearing headlines trigger an email containing the ticker, headlines, publisher/date/links and the latest AI directional assessment.
- Email includes outlook (POSITIVE/NEGATIVE/NEUTRAL/INSUFFICIENT_DATA), confidence, time horizon, summary, positive/negative drivers and risks.
- The browser displays whether the alert email was sent or why delivery failed.
- Duplicate headlines already in that browser's seen set do not trigger another email.
- Use **Send test email** to test SMTP independently of stock monitoring; this does not require a new headline.
- `GET /api/email/status` reports whether required settings are present without exposing secrets.
- `POST /api/email/test` sends a diagnostic message to `ALERT_EMAIL_TO`.
- SMTP port 587 uses STARTTLS; port 465 uses implicit TLS. `SMTP_TIMEOUT` defaults to 20 seconds.

### SMTP setup (Gmail example)
1. Enable 2-Step Verification on the Gmail account used to send alerts.
2. Create a Google App Password. Use the App Password, not the normal Gmail password.
3. Set these variables in local `.env` or Render Environment:
   - `SMTP_HOST=smtp.gmail.com`
   - `SMTP_PORT=587`
   - `SMTP_USERNAME=sender@gmail.com`
   - `SMTP_PASSWORD=the-16-character-app-password`
   - `SMTP_FROM=sender@gmail.com` (optional; defaults to SMTP_USERNAME)
   - `ALERT_EMAIL_TO=recipient@example.com`
4. Restart/redeploy the app and add/check monitored stocks.

Never put SMTP credentials in frontend code or commit them to GitHub. The mail endpoint is intended for a trusted personal deployment; add authentication and rate limiting before exposing it publicly.

### Monitoring outlook / suggestion
The monitoring agent provides a probabilistic short-term (about 1–5 trading sessions) directional view. POSITIVE means available evidence leans upward; NEGATIVE means it leans downward; NEUTRAL means mixed/weak evidence; INSUFFICIENT_DATA means there is not enough reliable evidence. Confidence is separate. This is not a guaranteed prediction, price target or automatic buy/sell order.

### Important delivery limits
- V16 checks for new headlines on the existing 15-minute browser polling schedule; it does not run if the dashboard is closed or asleep.
- Newness is tracked in browser local storage per watchlist entry. Clearing browser storage or using another browser resets the baseline.
- Yahoo Finance and Google News RSS may be delayed, incomplete or unavailable. This is discovery/monitoring, not a licensed real-time feed.
- A new headline may be discovered late or not at all; email delivery depends on correct SMTP configuration and provider acceptance.
- To get true 24/7 alerts, a later server-side worker with durable cloud watchlist and deduplication storage is required.


## V17 — Email delivery diagnostics and SMTP fixes

V17 rebuilds the V16 email delivery path and adds an independent SMTP test:
- **Send test email** sends a test message without waiting for a stock headline.
- `GET /api/email/status` exposes only safe configuration status (never credentials).
- Port `587` uses STARTTLS; port `465` uses SMTP-over-SSL.
- SMTP errors are logged server-side and returned as concise diagnostics; the SMTP password is redacted.
- Gmail App Password spaces are normalized automatically.
- Add `SMTP_TIMEOUT=20` if you want to override the connection timeout.

After deploying, configure the SMTP variables in the hosting dashboard and click **Send test email** before testing stock alerts. If the test succeeds but stock alerts do not arrive, run **Check all now** twice: the first run establishes the headline baseline and only later newly discovered headlines trigger alerts.

This remains browser-driven monitoring. It does not run while the dashboard is closed, and the watchlist/news deduplication state remains in browser local storage. Protect the email endpoints with authentication and rate limiting before public production use.


## V18 — Resend HTTPS email delivery

V18 replaces SMTP entirely with the Resend transactional email API over HTTPS (TCP port 443). This avoids dependence on SMTP ports that may be blocked by some hosting providers.

### Configure email on Render

Add these environment variables in the Render service:

- `RESEND_API_KEY`: API key created in your Resend dashboard.
- `RESEND_FROM_EMAIL`: sender address on a domain verified in Resend, for example `MarketLens <alerts@yourdomain.com>`.
- `ALERT_EMAIL_TO`: destination inbox.
- `EMAIL_API_TIMEOUT`: optional request timeout; defaults to `20`.

Verify your sender domain in Resend and add the DNS records Resend provides. For initial testing, Resend's onboarding sender may be restricted to the email address associated with your Resend account; follow the current restrictions shown in your Resend dashboard. Do not put the API key in frontend JavaScript or commit it to GitHub.

After setting the variables, redeploy and click **Send test email**. A successful API response means Resend accepted the message; it does not guarantee inbox placement. Check spam and the Resend email logs if it is not visible.

The old `SMTP_*` variables are no longer used. Remove them from Render after upgrading. Email alerts continue to depend on browser-driven monitoring and newly detected headlines; this release does not provide server-side 24/7 monitoring.


## V19 — NSE/BSE XML/XBRL shareholding upload

The shareholding upload accepts `.xml`, `.xbrl`, and `.zip` in addition to CSV/XLS/XLSX. XML parsing:
- Rejects DTD/entity declarations and oversized XML/ZIP payloads.
- Reads XML/XBRL contexts and period dates.
- Extracts only facts explicitly named as percentage/shareholding percentage; it does not treat share counts as percentages.
- Preserves source concept names, context IDs, period dates and source filenames for review.
- Aggregates promoter, FPI/FII and selected DII components only where the taxonomy labels can be matched.

**Compatibility note:** NSE/BSE issuers can use different taxonomy structures. Some shareholding XBRL files store percentages in dimensional tables or generic facts that cannot be mapped safely without a sample. For those files, the importer returns a clear diagnostic instead of guessing. The financial-result XBRL importer remains a separate feature.


## V20 — Configurable email provider (SMTP + Resend)

V20 supports the environment-variable style used by this deployment:
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, `ALERT_EMAIL_TO`
- `EMAIL_PROVIDER=auto|smtp|resend` (default `auto`)
- `SMTP_TIMEOUT` (default 20 seconds)
- Optional Resend fallback: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `EMAIL_API_TIMEOUT`

Provider selection:
- `EMAIL_PROVIDER=smtp`: force SMTP. Port 587 uses STARTTLS; port 465 uses implicit TLS.
- `EMAIL_PROVIDER=resend`: force Resend HTTPS API over port 443.
- `EMAIL_PROVIDER=auto`: prefer SMTP if its required variables are configured; otherwise use Resend if configured.

**Hosting note:** Render Free web services block outbound SMTP ports 25, 465 and 587. Therefore SMTP is suitable for local testing or a host/plan that permits outbound SMTP, but it will still fail on Render Free. For Render Free, configure Resend and set `EMAIL_PROVIDER=resend`; the sender address must be verified with Resend. The test endpoint reports the selected provider and useful errors.

Security: never commit `.env`, API keys, SMTP passwords or service-role keys. Rotate any credentials that have been posted publicly or shared in chat.


## V21 — Render environment and provider hardening

V21 aligns the deployment template with the supplied Render configuration:

- Gemini is the primary AI provider (`gemini-2.5-flash`); Groq remains the fallback (`openai/gpt-oss-20b`).
- Optional Tapetide, Fincrux and Stoxim keys remain server-side and may be left blank. Tapetide remains an integration point until its account-specific API schema is verified.
- Supabase persistence is enabled only when both `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are present. Keep the service-role key private.
- Resend is the default email provider for Render (`EMAIL_PROVIDER=resend`) and uses HTTPS. SMTP is deliberately omitted from the Render `.env.example` because Render Free blocks outbound SMTP ports.
- `GET /api/config/status` reports safe configuration flags and model names only; it never returns secret values.
- Email timeout values are validated and provider errors are bounded/redacted.

### Render environment variables

Set `AI_PRIMARY_PROVIDER=gemini`, `GEMINI_MODEL=gemini-2.5-flash`, `GROQ_MODEL=openai/gpt-oss-20b`, `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `ALERT_EMAIL_TO`, and `EMAIL_API_TIMEOUT=20`. Add optional provider/database keys only when you have configured those services. Render supplies `PORT`; do not hard-code it.

For initial Resend testing, use the permitted onboarding sender and a recipient allowed by your Resend account. To send to arbitrary recipients, verify a domain you own in Resend and use a sender on that domain.

After deployment, check `/health`, `/api/config/status`, `/api/email/status`, then use the dashboard's Send Test Email action. These endpoints report configuration, not guaranteed inbox delivery.


## V23 — BSE XBRL Shareholding Pattern Integration

This update is based on the V22 PDF Unicode-font-fix project and preserves its PDF font registration and report generation.

### Shareholding upload
Use the existing **Import official NSE/BSE shareholding filings** panel. Enter the ticker (for the supplied filing, `ITC.NS`), select the original BSE `.xml` file, and click Import. Then run AI research again. The upload endpoint stores the parsed result in the existing shareholding filing store; when Supabase is configured, the existing persistence adapter is used. Without Supabase, uploads remain in application memory and are lost on restart.

### BSE taxonomy handling
BSE SHP XBRL percentage facts such as `0.1702` are ratio values and are normalized to `17.02%`. The parser reads the explicit `ContextI` summary contexts and keeps parent totals separate from nested categories:
- DII: explicit `InstitutionsDomestic` total.
- FPI: Category I + Category II.
- FDI: separate field, never included in FPI.
- Foreign institutions including FDI: separate reported parent total.
- Mutual funds / UTI and insurance companies: explicit taxonomy categories.
- Promoter holding: only populated if an explicit promoter summary context is present; otherwise Not available.

The AI fundamental agent receives these values through the existing market-data pack. The dashboard and Unicode-safe PDF report now display the expanded fields and official filing provenance.

### Test
Run from `mlv9`:
`python -m pytest tests/test_bse_shareholding_integration.py -q`

The test fixture is the ITC BSE XBRL XML supplied in this conversation. Remove `tests/fixtures/ITC_shareholding.xml` before publishing the project if you do not want to include the sample filing.


## V24 — Separate upload extraction previews

V24 upgrades both official filing upload workflows so a successful upload immediately returns the extracted filing data and displays it in a dedicated preview below the relevant uploader.

### Shareholding filing preview
- Displays company identity, symbol, ISIN, reporting date and source filename when present in the filing.
- Shows normalized summary holdings (promoter only when explicitly reported, DII, FPI categories I/II, FPI total, foreign institutions including FDI, FDI, mutual funds and insurance).
- Shows the detailed extracted category table with percentage, share count and source context.
- Retains the existing conservative handling of nested parent/child categories; the preview does not add overlapping categories together.

### Financial XBRL preview
- The upload response includes each parsed XBRL instance, not only its import counters.
- Displays mapped financial facts by period, context ID, dimensions, normalized metric, value, unit and original taxonomy concept.
- Displays unmapped facts separately so taxonomy coverage gaps are visible rather than discarded.
- Shows source member, requested statement basis, parser counts and a shortened SHA-256 fingerprint.
- Contexts and dimensions remain separate; users must not compare unlike contexts or statement bases.

### Research handoff
Both upload routes continue storing the parsed filing under the ticker entered in the research symbol field. After uploading, run research for that same ticker to load the saved/in-memory filing evidence into the research result. Supabase persistence remains optional; without it, uploaded files are held in process memory and will be lost when the server restarts.

### Verification
Run `pytest -q` from the `mlv9` directory.
