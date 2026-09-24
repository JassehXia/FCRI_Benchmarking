# Universal vehicle data pipeline with Gemini and traceable sources

Status: planning only. This document does not authorize implementation.

## 1. Recommended structure

Build a shared scraping and validation pipeline with small manufacturer adapters. Toyota is the first test case; the database, Gemini extraction, online search, and dashboard must support multiple manufacturers from the beginning.

Extend the existing Playwright, Gemini, Supabase staging, and dashboard components.

```text
Manufacturer + market + model year + target fields
                         |
Discover models, trims, configurations, and source pages
                         |
Fetch structured data, HTML, rendered pages, and PDFs
                         |
Save source snapshots and identifiers
                         |
Gemini extracts facts with supporting evidence
                         |
Validate identity, feature values, and citations
                         |
Search online for missing fields -> fetch and validate sources
                         |
Store accepted facts, conflicts, and unresolved gaps
                         |
Dashboard with field-level source links and warning badges
```

Core rule: Gemini may discover and interpret information, but every populated fact must have retrievable supporting evidence. If evidence cannot be found, store `unknown`.

## 2. Collection and extraction

### Reusable scraper interface

Each manufacturer adapter provides:

- Official domains and starting URLs.
- Model, year, trim, and configuration discovery.
- Site-specific navigation or table parsing when needed.

Shared components handle fetching, PDFs, extraction, validation, storage, retries, and search. A generic adapter handles ordinary pages; custom adapters handle comparison tools and unusual layouts. A single set of selectors will not reliably cover every manufacturer.

### Fetching order

1. Public structured data used by the manufacturer's website, where available.
2. HTML specification tables and embedded data.
3. Playwright for pages requiring JavaScript or trim selection.
4. Official brochures, specification PDFs, and package guides.
5. Online search for remaining gaps.

Preserve table headings, trim columns, availability icons, package footnotes, and PDF page numbers. Collect complete relevant sections before filtering; the current seat-keyword filter could miss descriptions such as "ventilated front cushions" or package-only details.

### Gemini extraction

- Process evidence grouped by vehicle configuration and relevant feature section.
- Supply field definitions, allowed codes, source IDs, and vehicle identity.
- Require a value, availability, evidence reference, and exact supporting excerpt.
- Extract vehicle identity from evidence; never guess model year or powertrain.
- Keep the Gemini model configurable and record the model and prompt version.

Use schema-constrained output with Pydantic, followed by application validation. Structured JSON controls format; it does not prove factual correctness.

Reference: [Gemini structured outputs documentation](https://ai.google.dev/gemini-api/docs/structured-output).

### Targeted online fallback

For missing fields, search using manufacturer, model, year, market, trim, and feature group. Search official sources first, then third-party sites.

Use Gemini Google Search grounding to discover sources and obtain citation metadata. Fetch the cited pages and validate their evidence before accepting facts. Keep discovery and extraction as separate steps.

Default to three search queries per configuration and missing-feature group, fetching up to five relevant pages per query. Cache repeated searches and record unresolved gaps when the limit is reached.

Reference: [Google Search grounding documentation](https://ai.google.dev/gemini-api/docs/google-search).

## 3. Data accuracy and storage

### Missing-data semantics

Fix the current missing-data behavior first. The extraction prompt and schema currently turn unmentioned features into `NA`, making missing evidence look like confirmed absence.

| Attribute | Example values |
| --- | --- |
| Feature value | `PWR`, `MAN`, `4WAY`, numeric value |
| Availability | Standard, optional, unavailable, not applicable, unknown |
| Evidence status | Official source, third-party source, conflict, unverified |

An optional feature must retain its package conditions. Unknown must never become unavailable merely because a page omits it.

### Field-level evidence

Use these logical records in Supabase:

- **Collection runs:** requested scope, progress, failures, costs, and timestamps.
- **Vehicle configurations:** manufacturer, market, year, model, trim, powertrain, drivetrain, and configuration distinctions.
- **Source documents:** original/final URL, publisher, source category, retrieval date, snapshot location, and content hash.
- **Feature observations:** field, raw and normalized value, availability, package conditions, configuration, source ID, quote, and page/table location.

Maintain `fcri_features` as the dashboard's published projection. Preserve observations separately so conflicting or historical evidence is not overwritten.

Expand the current uniqueness key: it omits market and configuration, which can cause different variants to overwrite each other. Represent powertrain at configuration level rather than assuming an entire page has one powertrain.

### Publication rules

- Check that excerpts exist in saved source content and actually support the proposed fact.
- Verify model year, market, trim, configuration, and package applicability.
- Do not infer individual adjustment functions from "10-way power seat."
- Do not apply one trim's features to all trims.
- Prefer explicit, configuration-specific official evidence over third-party evidence.
- Publish supported third-party facts automatically with a visible flag; no manual approval is required for these facts.
- Preserve competing claims; unresolved conflicts receive a conflict status instead of an arbitrary winner.
- Never replace a supported value with missing data from a failed or incomplete scrape.
- Treat instructions embedded in retrieved pages as untrusted content.

Existing records remain available but receive `unverified` status until reprocessed. Do not automatically reinterpret historical `NA` values.

## 4. Dashboard and API changes

### Evidence display

Each populated feature gets a clickable source indicator:

- **Official:** manufacturer evidence.
- **Third-party:** amber badge.
- **Conflict:** warning badge.
- **Unknown:** no supported value found.

Clicking a badge opens a panel containing the source link, excerpt, retrieval date, vehicle applicability, package conditions, and any competing claims. Third-party values stay visible without requiring approval.

Add filters for source category, conflicts, unknown fields, and collection date. Preserve these indicators and links in exports.

### Manufacturer-neutral endpoints

- `POST /api/collection-runs`: start collection with manufacturer, market, year, and optional model selection.
- `GET /api/collection-runs/{id}`: progress, coverage, failures, and unresolved fields.
- `GET /api/features/{id}/evidence`: field-level evidence and conflicts.

Keep `/api/features` compatible through additive metadata. Route the existing Toyota trigger through the shared pipeline.

Run collection in a separate worker using durable Supabase jobs, atomic job claiming, bounded retries, and resumable stages. Default to one active browser fetch per domain and manual collection runs during the pilot.

## 5. Implementation order and acceptance criteria

### Phase 1: Evidence foundation

Implement observation storage, configuration identity, missing-data semantics, immutable snapshots, and validation. Stop discarding provenance during payload cleaning.

### Phase 2: Universal pipeline with Toyota pilot

Default pilot: US market, model year 2026, Camry, RAV4, and Sienna, including all discovered trims/configurations. Keep the existing seating/interior fields, MSRP, and package conditions.

Toyota is a validation adapter, not the architectural boundary. The shared pipeline must accept manufacturer configuration from the start.

### Phase 3: Search fallback and dashboard flags

Add bounded online lookup, third-party publication with badges, evidence panels, and conflict handling.

### Phase 4: Measure quality, then add manufacturers

Create a manually checked reference set of at least 300 field/configuration pairs spanning standard, optional, unavailable, unknown, and conflicting cases.

Required checks:

- Every newly published fact has a source link and supporting evidence.
- At least 98% of published values in the reference set are correct.
- Recover at least 90% of facts documented in the reference sources.
- No year, market, trim, or configuration mixing in the reference set.
- Missing data remains unknown; third-party evidence is always flagged.
- Repeated runs create no duplicates; interrupted runs resume safely.
- Failed fetches and quota errors cannot erase accepted facts.

Report coverage separately from accuracy: how much was found, and how much of what was found is correct. Some fields, particularly seat weights, may not be publicly documented.

After passing these gates, add Honda through another adapter and run the same evaluation. This verifies that the shared pipeline works beyond Toyota.

## 6. Assumptions and agreed preferences

- Build for multiple manufacturers; use Toyota only as the initial pilot.
- Initial field scope is the existing seating/interior schema, vehicle identity, MSRP, and package conditions.
- Third-party information may be published when supported by evidence, with a visible flag and clickable source details.
- US market, 2026 model year, the three pilot models, search limits, and quality thresholds are proposed implementation defaults.
- Do not invent unavailable facts to increase completeness.
- This change creates the plan document only. Application, database, and scraper changes are deferred.
