# MongoDB data model draft

## `stocks`
- `symbol` (unique normalized ticker), `companyName`, `isin`, `exchange`, `sector`, `industry`, timestamps.

## `filings`
Common metadata for both filing types:
- `symbol`, `filingType` (`shareholding|financial_xbrl`), `sourceFile`, `sourceMember`, `mimeType`, `fileSize`, `sha256`, `parserName`, `parserVersion`, `uploadedAt`, `reportingDate`, `basis`, `companyIdentity`, `storagePath`, `parseStatus`, `warnings`, `errors`.
- Unique dedupe index: `{ symbol: 1, filingType: 1, sha256: 1 }`.

## `shareholding_categories`
- `filingId`, `symbol`, `reportingDate`, `categoryCode`, `categoryName`, `parentCategoryCode`, `isParent`, `isAggregate`, `sharesHeld`, `percentage`, `sourceContext`, `sourceConcept`, `rawValue`, `normalizedValue`.
- Indexes: `{ symbol: 1, reportingDate: -1 }`, `{ filingId: 1, categoryCode: 1 }`.
- Parent/child hierarchy is retained; total calculations include only explicit non-overlapping categories.

## `xbrl_facts`
- `filingId`, `symbol`, `conceptQName`, `mappedConcept`, `valueNumeric`, `valueText`, `unitRef`, `unitMeasure`, `decimals`, `contextId`, `periodType`, `periodStart`, `periodEnd`, `instantDate`, `dimensions[]`, `segment`, `scenario`, `isMapped`, `rawFact`.
- Indexes: `{ filingId: 1, contextId: 1 }`, `{ symbol: 1, mappedConcept: 1, periodEnd: -1 }`.
- Preserve all numeric facts, including unmapped facts. Never flatten away the exact context/dimensions.

## `research_runs`
- `symbol`, `requestedFilingIds[]`, `usedEvidence[]`, `marketSnapshot`, `technicalSnapshot`, `agentResults`, `providerStatus`, `modelMetadata`, `dataQuality`, `createdAt`, `status`, `errorSummary`.
- Each evidence reference includes `filingId`, `sha256`, `sourceFile`, `reportingDate`, `basis`, `contextIds` and the exact fact/category identifiers supplied to the agent.

## `monitoring_checks`
- `symbol`, `checkedAt`, `priceSnapshot`, `newsSnapshot`, `analysis`, `sources`.

## Storage policy
Original upload bytes are saved under a configured local upload directory using generated IDs, not user-provided filenames as paths. MongoDB stores the safe original filename and storage metadata. Backups must include both MongoDB and the upload directory. Define retention and deletion behavior before multi-user deployment.
