# Universal vehicle data pipeline with Gemini and traceable sources

Status: planning only. This document does not authorize implementation.

## 1. Recommended structure

Build a universal, adapter-free scraping and validation pipeline driven by `browser-use` (visual multimodal navigation) and deterministic data extraction. Instead of maintaining fragile, brand-specific CSS/DOM adapters that break whenever an OEM redesigns their website, `browser-use` leverages Gemini 2.5 Flash and Playwright to navigate any manufacturer portal.

Extend the existing Playwright, Gemini, Supabase staging, vision inspection, and dashboard components.

```text
Manufacturer + market + model year + target vehicle
                         |
Browser-Use Navigator (Gemini 2.5 Flash + Playwright SoM)
                         |
Visually steers browser to Specs & Gallery pages
                         |
Hybrid Handoff: Access live Playwright page for deterministic extraction
                         |
Raw APIs/DOM to staging_scrapes | Raw Gallery Images to Supabase S3 (vehicle-media/raw/)
                         |
Save source snapshots, cropped switchpack proofs, and identifiers
                         |
Gemini extracts facts with supporting evidence & visual reasoning
                         |
Validate identity, feature values, citations, and missing-data semantics
                         |
Search online for missing fields -> fetch and validate sources
                         |
Store accepted facts, JSONB provenance, conflicts, and unresolved gaps
                         |
Dashboard with field-level source links, image proof crops, and warning badges
```

Core rule: Gemini may discover, navigate, and interpret information, but every populated fact must have retrievable supporting evidence (either verbatim source text citations or localized image crop proofs). If evidence cannot be found, store `unknown`.

## 2. Collection and extraction

### Universal visual navigation via `browser-use` (The Driver)

Rather than writing per-brand scrapers (Toyota adapter, Honda adapter, Ford adapter), navigation is handled universally through `browser-use` connected to Gemini 2.5 Flash:

1. **Navigation Engine:** `browser-use` operates as the visual steering layer. It utilizes Playwright under the hood to manage the browser session, dismiss cookie/location popups, and automatically tag interactive elements (buttons, links, dropdowns, tabs) with Set-of-Marks (SoM) overlays.
2. **Visual Brain:** Gemini 2.5 Flash serves as the LLM driving `browser-use`. It inspects the annotated screenshots to execute clicks, open custom React dropdown menus, select trim options, and scroll below the fold.
3. **The "Good Enough" Evaluation:** The agent is instructed to navigate until the full vehicle specifications matrix and trim comparison table are visible on screen.
4. **Hybrid Handoff to Deterministic Extraction (The Harvester):** 
   - Once `browser-use` lands on the specs page, it halts navigation.
   - We extract the live Playwright `page` instance directly from the `browser-use` session (`await browser.get_current_page()`).
   - We do **not** rely on LLM vision to OCR or transcribe complex 68-column tables. Instead, our deterministic code immediately grabs the raw HTML DOM and background intercepted API payloads (JSON/GraphQL).

### Fetching order & Supabase S3 media storage

1. **Public structured data:** Intercept internal JSON/GraphQL APIs used by the manufacturer's SPA in background network traffic.
2. **Rendered HTML specification tables:** Dump semantic DOM text from the target container once located by the visual navigator.
3. **Direct Supabase S3 media streaming (`vehicle-media/raw/`):** 
   - When the navigator identifies and accesses the interior media gallery or 360-viewer, Playwright captures high-resolution cabin and seating photo URLs.
   - The pipeline streams these full-resolution images directly into Supabase Storage (S3-compatible bucket **`vehicle-media`**) under the path:
     ```text
     vehicle-media/raw/{manufacturer}/{model}/{model_year}/{timestamp}_{image_hash}.jpg
     ```
   - Public CDN URLs are linked to the staged payload in `staging_scrapes` before physical feature verification.
4. **Official brochures and specification PDFs:** Download official PDF guides and pass pages directly to Gemini multimodal document parsing.
5. **Targeted online search fallback:** Bounded search queries for remaining unverified gaps.

Preserve table headings, trim columns, availability icons, package footnotes, and PDF page numbers. Collect complete relevant sections before filtering; avoid premature keyword filters that could miss descriptions such as "ventilated front cushions" or package-only details.

### Two-stage physical vision inspection subsystem

For fine-grained physical seating features that are frequently omitted or ambiguously phrased in marketing brochures (e.g. 2-way vs 4-way circular lumbar disks, power switchpack levers, seat memory buttons):

1. **Stage 1 (Localization & Crop):** Run open-vocabulary localization (YOLO-World / Gemini spatial grounding) on the raw cabin photos stored in `vehicle-media/raw/` to locate the driver and passenger seat control switchpacks. Crop the region with 15% contextual padding and upload to Supabase Storage (`vehicle-media/crops/`).
2. **Stage 2 (Micro-Prompt Multimodal Inspection):** Pass the sharp crop to Gemini 2.5 Flash with feature-specific micro-prompts (`dr_lumbar`, `dr_recline`, `dr_memory`, `dr_cush_ext`) to extract definitive codes (`4WAY`, `PWR`, `MAN`) backed by visual evidence links.

### Gemini extraction

- Process evidence grouped by vehicle configuration and relevant feature section.
- Supply field definitions, allowed codes, source IDs, and vehicle identity.
- Require a value, availability, evidence reference, and exact supporting excerpt (or image crop URL).
- Extract vehicle identity from evidence; never guess model year or powertrain.
- Keep the Gemini model configurable and record the model and prompt version.

Use schema-constrained output with Pydantic, followed by application validation. Structured JSON controls format; it does not prove factual correctness.

Reference: [Gemini structured outputs documentation](https://ai.google.dev/gemini-api/docs/structured-output).

### Targeted online fallback

For missing fields, search using manufacturer, model, year, market, trim, and feature group. Search official sources first, then third-party sites.

Use Gemini Google Search grounding to discover sources and obtain citation metadata. Fetch the cited pages and validate their evidence before accepting facts. Keep discovery and extraction as separate steps.

Default to three search queries per configuration and missing-feature group, fetching up to five relevant pages per query. Batch missing fields into a single search request per trim to conserve quota, cache repeated searches, and record unresolved gaps when the limit is reached.

Reference: [Google Search grounding documentation](https://ai.google.dev/gemini-api/docs/google-search).

## 3. Data accuracy and storage

### Missing-data semantics

Fix the current missing-data behavior first. The extraction prompt and schema currently turn unmentioned features into `NA`, making missing evidence look like confirmed absence.

| Attribute | Example values |
| --- | --- |
| Feature value | `PWR`, `MAN`, `4WAY`, numeric value |
| Availability | Standard, optional, unavailable, not applicable, unknown |
| Evidence status | Official source, third-party source, visual proof, conflict, unverified |

- **Unavailable:** Explicitly stated as unavailable or absent in the source (e.g., "-" on a spec grid or "Not Available").
- **Unknown:** Omitted or unmentioned in the source document. Unknown must never become unavailable merely because a page omits it.
- **Optional:** Must retain its package or standalone option conditions.

### Field-level evidence via JSONB Provenance Mapping

To avoid doubling the table schema (which would bloat the table from 68 to 140+ sparse columns), store all field-level audit provenance inside a dedicated `provenance` column of type `JSONB` directly on the `fcri_features` table:

```json
{
  "dr_lumbar": {
    "quote": "8-way power-adjustable driver's seat with 4-way power lumbar support",
    "source_url": "https://toyota.com/camry/features",
    "source_type": "official_html",
    "visual_proof_url": "https://ibvndcezfnclqffutqra.supabase.co/storage/v1/object/public/vehicle-media/crops/camry_lumbar.jpg",
    "retrieved_at": "2026-09-24T10:00:00Z",
    "status": "official"
  },
  "dr_recline": {
    "quote": "Power vertical toggle switch with backrest icon",
    "source_url": "https://toyota.com/camry/features",
    "source_type": "visual_switchpack_crop",
    "visual_proof_url": "https://ibvndcezfnclqffutqra.supabase.co/storage/v1/object/public/vehicle-media/crops/camry_recline.jpg",
    "retrieved_at": "2026-09-24T10:00:00Z",
    "status": "visual_proof"
  }
}
```

Benefits of the JSONB Provenance Architecture:
- **Zero Schema Bloat:** The `fcri_features` table retains its canonical 68 feature columns plus exactly one `JSONB` column (`provenance`), keeping the column count at 69 rather than 140+.
- **Instant Frontend Tooltips:** The React dashboard can look up hoverable source citations and visual proof crop URLs directly via `row.provenance?.[featureKey]`, requiring zero relational joins.
- **Indexable & Queryable:** PostgreSQL natively supports fast operators on JSONB (e.g. `provenance->'dr_lumbar'->>'quote'`) for automated validation scripts.
- **Conflict Tracking:** If third-party sources or visual evidence conflict with official text, the JSONB object preserves both under `conflicts: [...]` without altering table structure.

Maintain `fcri_features` as the dashboard's published view. Expand the uniqueness composite key to include `(maker, model, my, trim, powertrain, drivetrain)` so variant combinations (e.g. FWD vs AWD) never overwrite each other.

### Publication rules

- Check that excerpts exist in saved source content and actually support the proposed fact.
- Verify model year, market, trim, configuration, and package applicability.
- Do not infer individual adjustment functions from "10-way power seat."
- Do not apply one trim's features to all trims.
- Prefer explicit, configuration-specific official evidence and visual crop proofs over third-party text evidence.
- Publish supported third-party facts automatically with a visible flag; no manual approval is required for these facts.
- Preserve competing claims; unresolved conflicts receive a conflict status instead of an arbitrary winner.
- Never replace a supported value with missing data from a failed or incomplete scrape.
- Treat instructions embedded in retrieved pages as untrusted content.

Existing records remain available but receive `unverified` status until reprocessed. Do not automatically reinterpret historical `NA` values.

## 4. Dashboard and API changes

### Evidence display

Each populated feature gets a clickable source indicator:

- **Official:** manufacturer text evidence.
- **Visual Proof:** clickable camera badge opening cropped high-res switchpack proof.
- **Third-party:** amber badge.
- **Conflict:** warning badge.
- **Unknown:** no supported value found.

Clicking a badge opens a panel containing the source link, excerpt or crop image, retrieval date, vehicle applicability, package conditions, and any competing claims. Third-party values stay visible without requiring approval.

Add filters for source category, conflicts, unknown fields, and collection date. Preserve these indicators and links in exports.

### Universal endpoints

- `POST /api/agent/scrape`: start autonomous visual collection with natural language prompt or structured parameters (manufacturer, model, year).
- `GET /api/agent/jobs/{id}`: progress, visual navigation trace, coverage, failures, and unresolved fields.
- `GET /api/features/{id}/evidence`: field-level text evidence, visual crop proofs, and conflicts.

Keep `/api/features` compatible through additive metadata so the existing dashboard remains functional.

Run collection in a separate worker using durable Supabase jobs, atomic job claiming, bounded retries, and resumable stages. Default to one active browser session per domain and manual collection runs during the pilot.

## 5. Implementation order and acceptance criteria

### Phase 1: Evidence foundation & schema migration

Implement the single `provenance` JSONB column migration on `fcri_features`, update configuration identity (including drivetrain/powertrain composite uniqueness keys), enforce strict missing-data semantics (`unknown` vs `unavailable`), and validate schema serialization. Stop discarding provenance during payload cleaning.

### Phase 2: Universal navigation with browser-use & hybrid handoff

Integrate `browser-use` connected to Gemini 2.5 Flash to handle autonomous navigation, Set-of-Marks element tagging, and interactive dropdown selection. Verify that `browser-use` steers Playwright to the specification tables across both Toyota and Honda, and seamlessly hands off the live `page` for deterministic extraction.

### Phase 3: Extraction, PDF parsing, and vision inspection

Add deterministic DOM/API table extraction upon navigation arrival, Gemini multimodal PDF specification ingestion, and automated two-stage cabin image switchpack verification.

### Phase 4: Search fallback and dashboard flags

Add bounded online lookup with Gemini search grounding, third-party publication with badges, evidence panels (quotes and image crops), and conflict handling.

### Phase 5: Measure quality, then scale across brands

Create a manually checked reference set of at least 300 field/configuration pairs spanning standard, optional, unavailable, unknown, and conflicting cases across pilot models (e.g. Camry, RAV4, Sienna, Accord, Civic).

Required checks:

- Every newly published fact has a source link and supporting evidence (quote or crop).
- At least 98% of published values in the reference set are correct.
- Recover at least 90% of facts documented in the reference sources.
- No year, market, trim, or configuration mixing in the reference set.
- Missing data remains unknown; third-party evidence is always flagged.
- Repeated runs create no duplicates; interrupted runs resume safely.
- Failed fetches and quota errors cannot erase accepted facts.

Report coverage separately from accuracy: how much was found, and how much of what was found is correct. Some fields, particularly seat weights, may not be publicly documented.

## 6. Assumptions and agreed preferences

- Build an adapter-free universal system; eliminate brand-specific scraping scripts.
- Navigation relies on `browser-use` (Playwright + Gemini 2.5 Flash) for visual element tagging and action steering, not hardcoded CSS selectors.
- Extraction relies on deterministic DOM tables, intercepted JSON APIs, native PDF multimodal parsing, and two-stage image switchpack crops.
- Initial field scope is the existing seating/interior schema, vehicle identity, MSRP, and package conditions.
- Third-party information may be published when supported by evidence, with a visible flag and clickable source details.
- US market, current model years, pilot models, search limits, and quality thresholds are proposed implementation defaults.
- Do not invent unavailable facts to increase completeness.
- This change updates the plan document only. Application, database, and scraper code modifications are deferred.
