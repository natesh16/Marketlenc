# MASTER DEVELOPMENT PROMPT
# MarketLens – Complete Fundamental Stock Analysis Module

## 1. Project Objective

Upgrade the existing stock analysis application by implementing a comprehensive **Fundamental Stock Analysis Module** focused on Indian stock market companies listed on NSE and BSE.

The objective is to transform the application into an intelligent stock research platform capable of extracting, processing, validating, analyzing, and presenting company financial information.

The module must support:

- Company financial statement analysis.
- Three-year historical financial analysis.
- Quarterly financial performance analysis.
- Fundamental financial ratio calculations.
- Shareholding pattern analysis.
- Promoter, FII, DII and retail investor tracking.
- XBRL/XML financial filing extraction.
- Company valuation analysis.
- Financial health assessment.
- Risk identification.
- Fundamental scoring.
- Automated research reports.

The application should prioritize growth investing and help identify fundamentally strong Indian companies using verifiable financial information.

---

## 2. First Task – Analyze the Existing Application

Before writing or modifying code:

1. Inspect the complete existing project structure.
2. Identify the current frontend and backend architecture.
3. Inspect existing database models and schemas.
4. Identify existing stock analysis, news analysis, research and scoring modules.
5. Inspect existing APIs and external data integrations.
6. Identify reusable services, controllers, utilities and components.
7. Review authentication, authorization and existing workflows.
8. Identify existing financial data extraction capabilities.
9. Check existing dependencies and environment configurations.

Create an implementation plan before modifying the application.

### Important development rules

- Do not recreate the existing application.
- Do not replace the existing architecture unnecessarily.
- Do not duplicate existing functionality.
- Reuse existing database connections and authentication.
- Maintain compatibility with existing modules.
- Do not break existing APIs.
- Implement features using modular architecture.
- Avoid unnecessary paid APIs and subscriptions.
- Prioritize free and official data sources.
- Do not use mock financial data in production functionality.

---

## 3. Company Information Module

Develop a company research module that identifies and stores the following information:

- Company name.
- NSE trading symbol.
- BSE scrip code.
- ISIN.
- Industry.
- Sector.
- Business description.
- Market capitalization.
- Stock classification.
- Current market price.
- Face value.
- Total outstanding shares.
- 52-week high.
- 52-week low.
- Listing information.

### Market capitalization classification

Classify companies into:

- Large Cap.
- Mid Cap.
- Small Cap.

Use the applicable AMFI/SEBI market-cap classification methodology and current official classification data rather than arbitrary fixed thresholds.

---

## 4. Financial Statements Extraction Module

Develop a financial extraction engine capable of extracting financial information from official NSE/BSE company filings.

### Required financial statements

#### A. Profit and Loss Statement

Extract:

- Revenue from Operations.
- Other Income.
- Total Revenue.
- Cost of Materials.
- Employee Expenses.
- Finance Costs.
- Depreciation and Amortization.
- Other Expenses.
- Total Expenses.
- Operating Profit.
- EBITDA.
- EBIT.
- Profit Before Tax.
- Tax Expenses.
- Profit After Tax.
- Net Profit.
- Basic EPS.
- Diluted EPS.

#### B. Balance Sheet

Extract:

- Total Assets.
- Current Assets.
- Non-Current Assets.
- Fixed Assets.
- Investments.
- Inventory.
- Trade Receivables.
- Cash and Cash Equivalents.
- Share Capital.
- Reserves and Surplus.
- Shareholders' Equity.
- Current Liabilities.
- Non-Current Liabilities.
- Short-Term Borrowings.
- Long-Term Borrowings.
- Total Debt.
- Total Liabilities.

#### C. Cash Flow Statement

Extract:

- Cash Flow from Operating Activities.
- Cash Flow from Investing Activities.
- Cash Flow from Financing Activities.
- Capital Expenditure.
- Free Cash Flow.
- Net Change in Cash.

### Reporting periods

Support:

- Quarterly.
- Half-yearly.
- Annual.
- Previous three financial years.
- Historical financial comparisons.

Preserve the reporting period, filing date, currency, units and accounting basis for every extracted value.

---

## 5. XBRL / XML Extraction Engine

Implement a reusable XBRL extraction service.

### Supported input formats

- XBRL.
- XML.
- ZIP containing XBRL/XML files.
- Official filing documents where structured data is available.

### Processing workflow

1. Fetch or upload the official filing.
2. Validate file format.
3. Extract ZIP contents when required.
4. Parse XML/XBRL tags.
5. Identify financial concepts and contexts.
6. Extract financial values.
7. Identify reporting periods.
8. Identify units and currencies.
9. Identify consolidated or standalone statements.
10. Normalize financial concepts.
11. Validate extracted information.
12. Store structured financial records.
13. Make the data available to the fundamental analysis engine.

### Extraction requirements

- Handle different XBRL tag names.
- Support different reporting formats.
- Map equivalent financial concepts.
- Handle negative values.
- Handle missing values.
- Handle decimal and unit conversions.
- Handle duplicate filings.
- Support amended and revised filings.
- Maintain original filing references.

Do not assume that all companies use identical XBRL structures.

Create a configurable concept-mapping system rather than hardcoding a single company's filing format.

---

## 6. Fundamental Financial Ratio Engine

Implement a centralized ratio calculation service.

Calculate the following ratios.

### Growth ratios

- Revenue Growth YoY.
- Quarterly Revenue Growth.
- Net Profit Growth.
- EPS Growth.
- Operating Profit Growth.
- Net Worth Growth.

### Profitability ratios

- Operating Profit Margin.
- EBITDA Margin.
- Net Profit Margin.
- Return on Equity (ROE).
- Return on Capital Employed (ROCE).
- Return on Assets (ROA).

### Valuation ratios

- Price-to-Earnings (P/E).
- Price-to-Book (P/B).
- Earnings Yield.
- Market Cap to Sales.
- EV/EBITDA, when enterprise value data is available.

### Financial health ratios

- Debt-to-Equity.
- Current Ratio.
- Quick Ratio.
- Interest Coverage Ratio.
- Total Debt.
- Net Debt.
- Debt-to-EBITDA.

### Efficiency ratios

- Asset Turnover.
- Inventory Turnover, where applicable.
- Receivables Turnover, where applicable.

### Cash flow analysis

- Operating Cash Flow.
- Free Cash Flow.
- Operating Cash Flow / Net Profit.
- Capital Expenditure.
- Cash Flow Growth.

### Calculation rules

Use appropriate formulas and average balance-sheet values wherever required.

Examples:

Revenue Growth:

(Current Revenue - Previous Revenue) / Previous Revenue × 100

Net Profit Margin:

(Net Profit / Revenue) × 100

ROE:

(Net Profit / Average Shareholders' Equity) × 100

ROCE:

(EBIT / Average Capital Employed) × 100

Debt-to-Equity:

Total Debt / Shareholders' Equity

Current Ratio:

Current Assets / Current Liabilities

Interest Coverage:

EBIT / Finance Costs

Free Cash Flow:

Operating Cash Flow - Capital Expenditure

### Validation

- Prevent division by zero.
- Handle negative earnings.
- Handle negative equity.
- Distinguish unavailable values from zero.
- Avoid calculating ratios from mismatched periods.
- Clearly identify ratios based on consolidated or standalone financials.
- Store formula versions and calculation timestamps.

---

## 7. Shareholding Pattern Extraction Module

Develop a complete shareholding analysis module.

### Shareholder categories

Extract:

1. Promoter and Promoter Group.
2. Foreign Institutional Investors (FII/FPI).
3. Domestic Institutional Investors (DII).
4. Mutual Funds.
5. Insurance Companies.
6. Banks and Financial Institutions.
7. Other Institutional Investors.
8. Public Shareholders.
9. Retail Individual Investors, where separately disclosed.
10. Other Shareholders.

### Promoter analysis

Track:

- Promoter holding percentage.
- Previous quarter promoter holding.
- Quarterly change.
- Historical holding trend.
- Promoter pledged shares.
- Percentage of promoter holding pledged.

### FII analysis

Track:

- Current FII/FPI holding.
- Previous quarter holding.
- Quarterly percentage change.
- Historical institutional investment trend.

### DII analysis

Track:

- Current DII holding.
- Previous quarter holding.
- Mutual fund holding.
- Insurance company holding.
- Institutional investment changes.

### Shareholding comparison

Generate:

- Current quarter vs previous quarter.
- Current year vs previous year.
- Four-quarter historical trend.
- Promoter vs institutional vs public holding.

Extract official disclosed categories and do not invent classifications or infer missing percentages.

---

## 8. Three-Year Financial Performance Analysis

Implement historical financial performance analysis for at least three completed financial years, with additional available periods retained.

Compare:

- Revenue.
- Operating Profit.
- EBITDA.
- Net Profit.
- EPS.
- ROE.
- ROCE.
- Debt.
- Net Worth.
- Operating Cash Flow.
- Profit Margins.

### Identify business performance trends

- Consistent revenue growth.
- Consistent profit growth.
- Improving profitability.
- Declining profitability.
- Increasing debt.
- Improving cash generation.
- Declining cash generation.
- EPS growth consistency.
- Financial performance volatility.

Generate charts for historical comparisons.

---

## 9. Fundamental Scoring Engine

Create an explainable fundamental scoring engine.

Suggested initial scoring model:

| Category | Weight |
|---|---:|
| Revenue Growth | 15 |
| Profit Growth | 15 |
| Profitability | 20 |
| Financial Health | 20 |
| Cash Flow | 10 |
| Shareholding Trends | 10 |
| Valuation | 10 |
| Total | 100 |

### Assessment categories

- 80–100: Strong Fundamentals.
- 65–79: Good Fundamentals.
- 50–64: Moderate Fundamentals.
- 35–49: Weak Fundamentals.
- Below 35: High Fundamental Risk.

These are initial configurable thresholds, not guaranteed investment-quality classifications.

### Scoring requirements

- Calculate scores using actual financial data.
- Explain why points were awarded or deducted.
- Penalize deteriorating financial conditions.
- Avoid rewarding missing data.
- Handle sector-specific differences.
- Avoid treating negative earnings as positive valuation signals.
- Display data completeness.
- Allow future sector-specific scoring models.

The scoring engine must be rule-based and explainable. AI can generate commentary but must not fabricate financial figures or silently modify scores.

---

## 10. Fundamental Risk Assessment

Identify potential financial warning signals:

- Declining revenue.
- Declining net profit.
- Negative operating cash flow.
- High debt-to-equity.
- Declining ROE.
- Declining ROCE.
- Increasing finance costs.
- Poor interest coverage.
- High promoter pledging.
- Significant promoter holding reduction.
- Persistent negative earnings.
- Weak liquidity.
- Profit growth unsupported by operating cash flow.

Classify risk levels:

- Low Risk.
- Moderate Risk.
- High Risk.
- Critical Risk.

Every risk must include the supporting financial metric, reporting period and reason.

---

## 11. Fundamental Analysis Dashboard

Build a professional financial research dashboard consistent with the existing application design system.

### Main dashboard sections

1. Company Overview.
2. Financial Health.
3. Revenue and Profit Growth.
4. Profitability Ratios.
5. Valuation Analysis.
6. Balance Sheet Analysis.
7. Cash Flow Analysis.
8. Shareholding Pattern.
9. Promoter Analysis.
10. FII/DII Analysis.
11. Fundamental Score.
12. Risk Assessment.
13. Historical Financial Performance.

### Required visualizations

- Revenue growth line chart.
- Net profit growth chart.
- EPS historical chart.
- ROE and ROCE comparison.
- Debt-to-equity trend.
- Operating cash flow chart.
- Shareholding distribution pie chart.
- Promoter holding trend.
- FII/DII holding trend.
- Fundamental score visualization.

### Dashboard controls

- Company search.
- NSE/BSE filter.
- Financial year filter.
- Quarterly/annual toggle.
- Consolidated/standalone toggle.
- Historical comparison.
- Data source information.
- Last updated timestamp.

Make the dashboard responsive for desktop, tablet and mobile.

---

## 12. Fundamental Research Report Generator

Create a report generator that produces:

### Company Research Report

1. Company Overview.
2. Business and Industry Information.
3. Three-Year Financial Summary.
4. Quarterly Financial Results.
5. Financial Ratio Analysis.
6. Shareholding Pattern.
7. Promoter Holding Analysis.
8. FII/DII Investment Trends.
9. Valuation Analysis.
10. Fundamental Strengths.
11. Financial Weaknesses.
12. Risk Assessment.
13. Fundamental Score.
14. Data Sources and Filing References.

### Export formats

- PDF.
- Excel (XLSX).
- CSV.

Reports must include reporting dates, units, accounting basis and data source references.

---

## 13. Backend Architecture

Implement the module using the existing backend architecture.

Suggested modular structure:

fundamental-analysis/
- models/
  - CompanyFinancial.js
  - FinancialStatement.js
  - FinancialRatio.js
  - ShareholdingPattern.js
  - XbrlFiling.js
  - FundamentalScore.js
  - FundamentalReport.js

- controllers/
  - companyController.js
  - financialController.js
  - shareholdingController.js
  - fundamentalController.js
  - reportController.js

- services/
  - CompanyResearchService.js
  - XbrlExtractionService.js
  - FinancialNormalizationService.js
  - FinancialRatioService.js
  - ShareholdingExtractionService.js
  - HistoricalAnalysisService.js
  - FundamentalScoringService.js
  - FundamentalRiskService.js
  - FundamentalReportService.js

- routes/
  - fundamentalRoutes.js

- utils/
  - financialCalculations.js
  - financialValidators.js
  - xbrlConceptMapper.js
  - periodNormalizer.js

Adapt these names and locations to the existing repository instead of creating unnecessary duplicate folders.

### API endpoints

Implement or adapt endpoints for:

GET /api/fundamental/company/:symbol

GET /api/fundamental/:symbol/financial-statements

GET /api/fundamental/:symbol/financial-ratios

GET /api/fundamental/:symbol/shareholding

GET /api/fundamental/:symbol/historical-analysis

GET /api/fundamental/:symbol/score

GET /api/fundamental/:symbol/risk-analysis

GET /api/fundamental/:symbol/dashboard

POST /api/fundamental/filings/upload

POST /api/fundamental/:symbol/extract-xbrl

POST /api/fundamental/:symbol/analyze

POST /api/fundamental/:symbol/generate-report

Use existing route conventions and authentication middleware.

---

## 14. MongoDB Data Architecture

Create or adapt collections:

- companies
- financial_statements
- financial_metrics
- financial_ratios
- shareholding_patterns
- shareholding_history
- xbrl_filings
- fundamental_analysis
- fundamental_scores
- analysis_reports

### Database requirements

- Use appropriate ObjectId references.
- Create compound indexes for company, financial year and reporting period.
- Prevent duplicate filing records.
- Maintain historical financial data.
- Maintain source filing references.
- Support incremental updates.
- Track extraction and validation status.
- Store calculation version information.

Do not overwrite historical financial records when a new quarter arrives.

---

## 15. Data Sources and Integration

Prioritize:

1. NSE official corporate filings.
2. BSE official corporate filings.
3. Official XBRL/XML documents.
4. Official company financial statements.
5. Official shareholding disclosures.

External financial data providers may be integrated as optional sources only when legally accessible and available under suitable free usage terms.

### Data-source rules

- Respect API terms and website access policies.
- Do not bypass authentication or anti-bot restrictions.
- Do not assume free API access where it is not offered.
- Track the source and retrieval timestamp.
- Support manual filing uploads when automatic retrieval is unavailable.
- Never fabricate missing market or financial data.

---

## 16. Integration With Existing MarketLens Modules

Integrate fundamental analysis with existing application features.

### Technical Analysis

Combine fundamental metrics with existing technical indicators.

### News Analysis

Connect company news and announcements with financial performance.

### Company Research Agent

Allow the research agent to use verified fundamental data.

### Stock Recommendation Engine

Use fundamental scores as one input to the existing research and ranking system.

Do not replace the existing technical analysis or news analysis logic.

Provide separate scores for:

- Fundamental Analysis.
- Technical Analysis.
- News and Sentiment Analysis.
- Overall Research Assessment.

Clearly explain that research scores are analytical indicators, not guaranteed returns or personalized investment advice.

---

## 17. Testing and Validation

Create comprehensive tests for:

### Financial extraction

- Valid XBRL files.
- Invalid XBRL files.
- Missing financial tags.
- Duplicate filings.
- Revised filings.
- Different reporting periods.

### Financial calculations

- Revenue growth.
- Profit growth.
- EPS growth.
- ROE.
- ROCE.
- P/E.
- Debt-to-equity.
- Current ratio.
- Free cash flow.

### Shareholding analysis

- Promoter holding.
- FII/FPI changes.
- DII changes.
- Pledged shares.
- Historical quarterly comparisons.

### Application testing

- API functionality.
- Database persistence.
- Authentication and authorization.
- Frontend rendering.
- Historical data retrieval.
- Report exports.
- Existing module compatibility.

Use actual official filing samples or clearly labeled synthetic fixtures for automated tests. Never present synthetic fixtures as actual company financial data.

---

## 18. Development Execution Phases

Implement the module in the following phases.

### Phase 1 – Foundation

- Inspect the existing application.
- Prepare architecture and implementation plan.
- Create database models.
- Implement company information module.
- Create API structure.

### Phase 2 – Financial Extraction

- Implement XBRL/XML parser.
- Develop concept mapping.
- Implement financial normalization.
- Extract P&L, balance sheet and cash flow.
- Validate historical reporting periods.

### Phase 3 – Shareholding Analysis

- Extract shareholding disclosures.
- Implement promoter analysis.
- Implement FII/DII tracking.
- Develop historical comparisons.

### Phase 4 – Financial Analysis

- Implement financial ratios.
- Develop three-year comparisons.
- Implement cash flow analysis.
- Develop valuation calculations.

### Phase 5 – Intelligence Engine

- Implement fundamental scoring.
- Develop risk identification.
- Generate explainable company insights.

### Phase 6 – Frontend Dashboard

- Develop fundamental analysis dashboard.
- Implement financial charts.
- Add filters and historical comparisons.
- Integrate with existing frontend navigation.

### Phase 7 – Reports and Integration

- Implement PDF/XLSX/CSV exports.
- Integrate with existing research agent.
- Integrate with technical and news analysis.

### Phase 8 – Testing and Deployment

- Run backend tests.
- Run frontend tests.
- Test database operations.
- Verify complete user workflows.
- Resolve errors.
- Verify production build.
- Update environment configuration and documentation.

---

## 19. Final Acceptance Criteria

The feature is complete only when:

1. A user can search for an NSE/BSE company.
2. The application can retrieve or accept official financial filings.
3. XBRL/XML files can be parsed and normalized.
4. Financial statements can be stored in MongoDB.
5. Three-year financial performance can be compared.
6. Financial ratios are calculated correctly.
7. Shareholding patterns can be extracted and analyzed.
8. Promoter, FII and DII trends are available.
9. Fundamental scores are calculated using transparent rules.
10. Financial risks are identified with supporting evidence.
11. The dashboard displays real validated information.
12. Reports can be exported.
13. The existing MarketLens modules continue working.
14. All major workflows pass automated and manual testing.

### Final Instruction

Work directly inside the existing application repository.

First inspect the project, then prepare the implementation plan, and finally execute the development phase by phase.

Do not stop after creating UI components or placeholder APIs.

Implement the complete backend, database, extraction engine, calculation services, frontend integration and testing.

After implementation, provide:

- Files created.
- Files modified.
- Database changes.
- API documentation.
- External data source details.
- Environment variables required.
- Tests executed and results.
- Known limitations.
- Steps to run the complete application.

**Primary Objective: Build a reliable, explainable and data-driven fundamental stock analysis system for Indian NSE/BSE companies, with a strong focus on long-term growth investing.**