# FCRI_Benchmarking
## Database dashboard

The dashboard reads `fcri_features` using `/api/features` on the existing FastAPI
backend. Supabase keys stay on the server. All pages are loaded; filters run
locally. Year matches exactly; other fields use case-insensitive text matching.
Feature search matches populated feature columns and values; Other searches all
row values. Dropdowns are populated from the database.

From `FCRI_Benchmarking`, start the backend:

```sh
.venv-agent/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

Use the Python 3.12 `.venv-agent` environment for the agent backend. The older
Python 3.9 `.venv` environment lacks `browser-use` and fails during startup.

In a second terminal, from the dashboard directory:

```sh
npm install
npm run dev
```

Open http://localhost:8443. Install a Node.js version compatible with Vite 8 first.
Vite proxies `/api` to port 8000; override the backend address with `FCRI_API_URL`.
Production hosting must proxy `/api` to FastAPI on the same origin. This endpoint
uses the existing privileged Supabase client without application authentication;
keep it local or behind authenticated access. Never put secret keys in frontend
variables. For large datasets, move filtering and pagination to the server.

## Incremental seat collection

`/api/agent/collect` now defaults to `fill_missing_only: true`. It checks the
latest 30 matching staging runs and their structured feature rows, reuses raw
captures and cached extraction results, and supplies missing configurations and
fields to the browser. Matching requires the same brand, model, year, market,
starting URL and official domains. Existing feature rows need a matching staging
reference because the feature table does not have a market column. The request
schema currently supports the US market.

The browser is asked to record an official trim/drivetrain inventory with quotes.
Coverage reports an unknown expected total until that inventory is recorded as
complete; that completeness assertion still needs checking against the website.
Missing fields remain unresolved rather than being guessed as unavailable.
Supported values are preserved in incremental mode. Captures and extraction
caches are saved in the existing staging JSON; no database migration is needed.

First inspect Camry without model calls, browsing, or feature-table writes:

```sh
.venv-agent/bin/python -m scripts.collect --audit-only --no-web-search
```

This writes an audit record to staging and prints coverage. Older raw captures
without extraction caches cannot be interpreted for free. To attempt a small
paid incremental collection explicitly:

```sh
.venv-agent/bin/python -m scripts.collect --max-model-calls 8 --browser-step-limit 5 --no-web-search
```

Use `--brand`, `--model`, `--year` and `--url` for another vehicle. The defaults
are 20 model calls and at most 12 browser steps per collection; the same controls
are available as `max_model_calls`, `browser_step_limit`, and `allow_paid_calls`
on the API. Calls across browser navigation, extraction, and search share the
ceiling. These are work limits, **not dollar limits**. Local costs remain
estimates; check OSU gateway spend and use its budget controls for a dollar cap.

`--fresh` disables automatic reuse when a refresh is needed. `--reuse-run ID`
uses that run's saved captures without official navigation; pair it with
`--no-web-search` to avoid additional web retrieval. Saved evidence is not
currently expired automatically. The API serves `/api/agent/collect`, `/api/agent/collections/{id}`,
`/api/features` and the `/api/vision` endpoints.

Discovery now runs before paid extraction when the trim inventory is incomplete.
Up to one third of the total call allowance (maximum three calls) is reserved for
subsequent extraction. Newly captured pages are processed first; if discovery
captures nothing new, paid re-extraction and broad search are skipped. Explicit
`--reuse-run` still permits extraction-only work on saved captures.

The browser has manufacturer-independent selector inspection and interaction
helpers for native selects and accessible custom menus. Ambiguous or unsupported
custom options fall back to visible browser clicks; no trim names or model IDs
are hardcoded. Official pages are captured after navigation steps, including
selector state changes. Terminal output reports newly inserted configurations
and newly supported fields. These controls do not guarantee a site's inventory
is complete or that a small call budget can finish a vehicle.

## Collection token efficiency

Incremental runs reuse saved captures and extraction caches. Cache matching ignores
capture timestamps but retains source IDs and content, so a changed page is still
processed. Runs with a verified complete inventory and no researchable gaps finish
without browsing or model calls. Missing-field searches have no time-based cooldown.
`--fresh` bypasses saved-data reuse.

Search first: before the browser agent, one grounded search looks for the official spec or comparison pages
(of the missing trims, or the whole lineup), official site first, then spec sites. Results open in plain
Playwright without model calls; pages that mention the model year are kept. Official pages are read as usual;
pages from other sites may add trims and values, all labelled `third_party`, and official evidence replaces them
later. Pages describing another model year are not used. If they add trims, the browser agent is
skipped for that run. A search that found no new pages is not repeated unless `--retry-discovery` is set; the
browser agent then runs as before.

One staging row per vehicle: each run copies the earlier runs' pages, cached readings, trims and notes into its
own row. When it finishes, `fcri_features` rows are pointed at it and the older staging rows of the same scope
(brand, model, year, start page) are deleted. Rows from another start page are kept. `--keep-history` keeps the
old rows; a failed delete is only logged.
Older cached fact results may need one extraction to populate the new compact key.

Gemini Flash is the default for browsing and extraction. Extraction output is capped
at 16384 tokens; set `LLM_EXTRACTION_MAX_OUTPUT_TOKENS` to override. Truncated output
is rejected, not saved as evidence. Call allowances remain per run, not dollar or
batch token limits. This pipeline collects the configured benchmark fields, one
model/year at a time; it does not automatically collect an entire manufacturer.

## Segment batches

`config/vehicles.json` lists the MPV, HD3 and AD3 models from the FCRI spreadsheet, with their class,
the target model years (newest first) and an official starting URL. Only the MPV start pages are set; a
vehicle without one gets it automatically during `--run`: one search call finds the model's page on the brand's
site (`config/brand_domains.json`) and writes it back to `vehicles.json` (`url_source: search`), so later runs
match their saved history. Entries with `"skip": true` are left out. Without `--run` the batch only prints its
plan; it makes no browser or model calls:

```sh
.venv-agent/bin/python -m scripts.collect_batch --class MPV
.venv-agent/bin/python -m scripts.collect_batch --class MPV --run --total-calls 100
```

Vehicles run one at a time with a short pause between them (`--pause`, default 10 s). Each is capped by `--max-model-calls`, and the
batch stops before it could pass `--total-calls`. A site that shows an older model year is retried for
the next year on its already captured pages. The batch stops at the first sign of bot blocking. Rows
are saved with `class`, and a report is written to `output/`.

`/api/features` serves `2025_data` and `fcri_features` together (`FEATURES_TABLES`), tagging each row
`data_source` = `excel` or `scraped`. The dashboard can filter and group by Source.

Each vehicle runs in two passes. Pass 1 reads the official site only. Pass 2 (gap fill, at most
`--gap-fill-calls`, default 6) reuses pass 1's saved pages without browsing and uses Gemini grounded web
search for the fields still missing. `--no-web-search` skips pass 2. `--year 2026` collects the
spreadsheet's year so the results can be checked against it without model calls:

```sh
.venv-agent/bin/python -m scripts.compare_excel --class MPV --year 2026
```

This prints missing trim rows, coverage and agreement with `2025_data`, and writes every disagreement,
with the scraper's quote and source link, to `output/compare_<class>_<year>.csv`.

## Status and next steps (2026-10-07)

Goal: replace the Excel (`2025_data`) with scraped data (`fcri_features`), segment by segment, MY2026 only.
Order: MPV → HD3 → AD3. Every model call goes through the OSU LiteLLM gateway (Gemini 3 Flash, about $0.01
per call). Do not run collections without checking the call ceiling first.

### MPV status

| Model | Trims (Excel) | Status |
| --- | --- | --- |
| Honda Odyssey | 4/4 | Done |
| Chrysler Pacifica | 3/3 | Done. Hybrid discontinued after MY2025; Excel rows logged in `config/excel_known_issues.json` |
| Chrysler Voyager | n/a | Collected; no 2026 Excel rows to check against |
| Kia Carnival | 5/9 | Gas trims done (38/40 checked values match kia.com). Hybrids missing. kia.com now shows MY2027 |
| Toyota Sienna | 4/6 | Limited and Woodland Edition missing |

Latest check (`compare_excel --class MPV --year 2026`): 16/22 Excel trims, 58% coverage, about 92% agreement.

### To finish MPV

1. **Sienna Limited and Woodland Edition.** On
   `https://www.toyota.com/sienna/features/mpg_other_price/5402/5410/5419`, use "Change Model" to show Limited
   and Woodland Edition, then copy the address. Known IDs: 5402 LE FWD, 5403 LE AWD, 5408 XLE, 5410 XSE FWD,
   5419 Platinum AWD. Then: add direct comparison URLs to the Sienna entry in `config/vehicles.json` (code
   still to be written) and re-run Sienna (about 8 calls).
2. **Carnival Hybrid.** kia.com → Vehicles → Carnival Hybrid → Specs/Compare. Record the address and the
   model year shown. If it is 2027, skip it for now.
3. **Carnival LX/LXS `as_height`.** Stored as PWR, but kia.com lists a 4-way manual passenger seat on those
   trims. Set them to ERR (not found) after confirming.
4. **Ask the Excel team** how they code an "8-way power passenger seat" (the scraper uses slide, recline,
   height, tilt = PWR; the Excel often has height and tilt = NA). This explains most remaining disagreements.
5. **Review** `output/compare_MPV_2026.csv` and mark which side is wrong. Add confirmed Excel errors to
   `config/excel_known_issues.json`.

Re-run and re-check:

```sh
.venv-agent/bin/python -m scripts.collect_batch --class MPV --model SIENNA --run --total-calls 40
.venv-agent/bin/python -m scripts.compare_excel --class MPV --year 2026
```

### Before HD3

- HD3 start pages are found automatically by search on the first `--run` (1 call per model) and saved to `config/vehicles.json`.
- Pilot three models first: Honda Pilot, Toyota Highlander (same 3-trims-at-a-time comparison as Sienna),
  Kia Telluride (box layout, now read from page text). At most about 96 calls:

  ```sh
  .venv-agent/bin/python -m scripts.collect_batch --class HD3 --model PILOT --model HIGHLANDER --model TELLURIDE --run --total-calls 96
  .venv-agent/bin/python -m scripts.compare_excel --class HD3 --year 2026
  ```
- Some sites may already show MY2027 (as kia.com does). Pages for another year are skipped, not saved as 2026.

### Viewing scraped data on the dashboard

```sh
FEATURES_TABLES=fcri_features FEATURES_CLASSES=MPV .venv-agent/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

Leave out `FEATURES_TABLES` to show Excel and scraped rows together (filter or group by Source). Reload the
browser tab after a collection run.

### Pipeline behaviour added this round

- A trim/drivetrain counts as recorded when the page address or title names the trim and the page states the
  drive type (per-trim spec pages); recording is limited to two attempts.
- About 8 calls of each pass-1 budget are kept for reading pages; web search leaves one call to read results.
- A later or failed run never erases a documented value.
- Premium equipment missing from a complete official spec page is NA with status `not_listed`; basic
  functions (recline, slide, walk-in, rear entertainment) still need a source.
- Box-layout comparisons (kia.com) are read from page text.
- A vehicle whose last browsing attempt found no new trims is not browsed again unless `--retry-discovery`.
- Official first: search first looks only on the manufacturer site, and the browser agent runs until the official
  trim selectors confirm the lineup (an attempt cut short by the call budget is retried). Third-party pages never add
  trims; they only fill fields still missing for official trims, and those values show as "unofficial" on the dashboard.
  Only when the official pages name no trims at all are third-party trims used, marked "unofficial trim".
- A fact that names no trim reaches every trim only from an official page, and never for MSRP, seat counts or weight.
- Trim names are matched loosely ("sx-prestige" = "SX Prestige", "LX FWD" = "LX [gas]" on an all-FWD van,
  "MPV Hybrid LXS" = "LXS [Hybrid]"); duplicate rows left by older runs are merged and deleted on the next run.
