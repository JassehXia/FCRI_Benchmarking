# FCRI_Benchmarking

## Setup

Requirements: Python 3.12, Node.js 22 (for the dashboard), a Supabase project, and AWS credentials with
Amazon Bedrock access.

```sh
python3.12 -m venv .venv-agent
.venv-agent/bin/pip install -r requirements.txt
.venv-agent/bin/python -m playwright install chromium
cp .env.example .env        # then fill it in
```

On Windows the interpreter is `.venv-agent\Scripts\python.exe`; use it wherever this README says
`.venv-agent/bin/python`.

### Environment (`.env`)

`.env.example` lists every variable. What you need:

| Variable | Needed for | Notes |
| --- | --- | --- |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | everything | Keys stay on the server |
| `AWS_REGION` | model calls | `us-east-1` |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` | model calls | Or any other AWS credential source (`~/.aws/credentials`, `aws sso login`, an IAM role) |
| `LLM_BROWSER_MODEL`, `LLM_EXTRACTION_MODEL`, `LLM_VISION_MODEL`, `LLM_CHAT_MODEL` | optional | Bedrock model IDs; defaults below |

All model calls go through Amazon Bedrock's Converse API (`services/llm/client.py`):

| Job | Default model | Variable |
| --- | --- | --- |
| Browser agent (sees a screenshot of the page each step) | Kimi K3, `us.moonshotai.kimi-k3` | `LLM_BROWSER_MODEL` |
| Reading pages into seat fields; dashboard chat | DeepSeek V3.2, `deepseek.v3.2` | `LLM_EXTRACTION_MODEL` (`LLM_CHAT_MODEL` for chat) |
| Feature pictures | Nova Pro, `us.amazon.nova-pro-v1:0` | `LLM_VISION_MODEL` |

The account needs `bedrock:InvokeModel` for these models in the region. On the OSU Innovation Sandbox, Claude
models (Marketplace subscription) and Nova web grounding (`bedrock:InvokeTool`) are not permitted; the defaults
avoid both. Sandbox keys come from the SSO portal ("Access keys"), are temporary, and need
`AWS_SESSION_TOKEN`; refresh them in `.env` when calls start failing with expired-token errors. Check access with:

```sh
.venv-agent/bin/python -c "from dotenv import load_dotenv; load_dotenv(); from services.llm import converse; from services.llm.client import EXTRACTION_MODEL, text_of; print(text_of(converse(EXTRACTION_MODEL, [{'text': 'Say ok'}])))"
```

Specification search uses no API: official and review-site pages are found from the sites' own sitemaps
(`services/agent/web_search.py`). Many US review sites refuse scripted reads (403), so most data comes from the
manufacturer's site.

### Running

```sh
.venv-agent/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload   # API + agent
.venv-agent/bin/python -m unittest discover -s tests                              # tests
```

Collect one vehicle (about 5–15 minutes and $0.05–0.20 of Bedrock usage; the browser agent takes ~50 s a step):

```sh
.venv-agent/bin/python -m scripts.collect --brand Toyota --model Camry --year 2027 \
  --url https://www.toyota.com/camry/features/ --fresh --max-steps 20 --max-model-calls 45
```

Use the model year the manufacturer's site currently shows (toyota.com, kia.com and hyundaiusa.com show MY2027
as of November 2026); a run for a year the site no longer shows reports that and stops. Each browser step's
screenshot is saved to `output/agent_screens/<time>-<kind>/` for checking what the agent saw.

## Database dashboard

### Seating feedback (Voice of Customer)

Apply `migrations/vehicle_verbatims.sql` in the Supabase SQL editor before using
the feature. It creates an independent, RLS-protected table; the backend needs
the existing secret/service-role key. No frontend database keys are needed.
Missing migration or permissions are reported as a verbatim-phase error and do
not change saved specifications or their success/partial status.

Normal scrapes default to `collect_verbatims: true`. After specifications, they
attempt US English owner/expert seating feedback using at most **three leftover
model calls**, six candidate pages, and ten stored quotes per vehicle/year/market.
The original call ceiling and deadline still apply. Audits, non-US markets,
disabled collection, and exhausted budgets are skipped. This is a small sample
of accessible feedback, not an estimate of customer sentiment across all owners.

The Start Scrape form and chat confirmation offer a feedback toggle and optional
review/forum URLs. API callers can send `verbatim_urls` (up to six public HTTP(S)
URLs). The equivalent CLI options work on both collection entrypoints:

```sh
.venv-agent/bin/python -m scripts.collect --brand Honda --model Odyssey --year 2026 --url https://automobiles.honda.com/odyssey --verbatim-url https://example.com/owner-review
.venv-agent/bin/python -m scripts.collect_batch --class MPV --run --total-calls 100 --no-verbatims
```

Batch collection attempts feedback once, after its specification passes, using
the final pass's remaining budget and time. No extra calls are allocated.
Verbatim research discovers its own sites independently of specification scraping.
It searches public web results for the vehicle/year and seating feedback across
Reddit, X/Twitter, owner forums, and independent automotive reviews. No search API
key or extra model call is needed: DuckDuckGo HTML and Bing RSS provide discovery
links only. Search snippets are never accepted as quote evidence; the linked page
must be fetched and validated. Public search may block requests or return irrelevant
results, in which case the run reports that no eligible sources were found.

Eligible saved captures are reused, with half the page allowance left for new
sources on normal runs. Manufacturer/dealer pages do not fill that allowance.
Reddit comments, X posts and forum posts are classified as owner feedback;
expert reviews must come from the independent review sites already configured
for the US market. Social posts cannot be relabeled as expert reviews.
`--no-web-search` and `--reuse-run` disable automatic discovery for feedback,
while supplied URLs may still be read. Login-required or blocked Reddit/X/forum
pages are skipped without signing in or bypassing access controls.

Amazon Nova web grounding is wired in behind `VERBATIM_SEARCH_PROVIDER=bedrock`;
the default remains `public` until the AWS account is ready. It uses one of the
existing three feedback model calls, retaining at least one for extraction, and
falls back to public search on failure or no eligible citations. No database or
frontend migration is required for this switch. See
[AWS search activation](docs/aws-web-grounding.md) for permissions, configuration,
cost limitations, and rollback. `WEB_GROUNDING` separately controls specification
search; switching feedback discovery does not enable it.

After retrieval, the extraction model returns a small JSON quote list rather than
browser-agent actions. Both each quote and its requested-model-year excerpt must
match captured text exactly, but they can be separate passages. Owner evidence
and the quote must still come from the same individual review/post; a thread
title does not establish every reply's year. Invalid JSON/evidence can be corrected
within the existing three-call allowance; the overall call ceiling is unchanged.
Unknown trim and publication date stay empty. Quotes are capped at 75 words
each and 200 quoted words per source page per run, with duplicates preserved
only once. Stored feedback never becomes specification evidence.

Chat progress reports specification and seating-feedback outcomes separately,
including no-results, skipped collection, errors, rejected quotes, and discovery
details. A successful specification run does not imply successful verbatim collection.
Database reads and idempotent quote/progress writes retry transport failures at
most twice; authentication, schema and validation failures are not retried.

`GET /api/verbatims` supports `make`, `model`, `year`, `market`, `topic`,
`sentiment`, `offset`, and `limit` (maximum 500), returning `{ "rows": [...] }`.
Voice of Customer now reads this table, links each collected source, and refreshes
when scraping finishes. Previous browser-local manual quotes remain marked
manual/unverified and do not enter collected-source counts. Sample quotes have
been removed. Chat retrieval, video transcripts, embeddings, and Amazon search
are not included.

Verification: run `python -m unittest discover -s tests`. After building the
dashboard with `npm run build`, run `python tests/check_verbatims_browser.py`
from the repository root for real Chromium checks with fixture APIs (no paid
calls). This checks loading/errors, source links, filters, scrape controls,
manual entries, refresh, and desktop/mobile rendering.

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
ceiling. These are work limits, **not dollar limits**. Local costs are
estimates from public Bedrock prices; check AWS Billing / Cost Explorer for actual spend.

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

Search first: before the browser agent, the official site's sitemap (then review sites' sitemaps) gives the
spec or comparison pages whose address names the model; no model call or search API is used. Results open in
plain Playwright; pages that mention the model year are kept. Official pages are read as usual;
pages from other sites may add trims and values, all labelled `third_party`, and official evidence replaces them
later. Pages describing another model year are not used. If they add trims, the browser agent is
skipped for that run. A search that found no new pages is not repeated unless `--retry-discovery` is set; the
browser agent then runs as before.

One staging row per vehicle: each run copies the earlier runs' pages, cached readings, trims and notes into its
own row. When it finishes, `fcri_features` rows are pointed at it and the older staging rows of the same scope
(brand, model, year, start page) are deleted. Rows from another start page are kept. `--keep-history` keeps the
old rows; a failed delete is only logged.
Older cached fact results may need one extraction to populate the new compact key.

Kimi K3 (browsing) and DeepSeek V3.2 (extraction) on Bedrock are the defaults. Extraction output is capped
at 8192 tokens; set `LLM_EXTRACTION_MAX_OUTPUT_TOKENS` to override. Truncated output
is rejected, not saved as evidence. Call allowances remain per run, not dollar or
batch token limits. This pipeline collects the configured benchmark fields, one
model/year at a time; it does not automatically collect an entire manufacturer.

## Segment batches

`config/vehicles.json` lists the MPV, HD3 and AD3 models from the FCRI spreadsheet, with their class,
the target model years (newest first) and an official starting URL. Only the MPV start pages are set; a
vehicle without one gets it automatically during `--run`: the brand site's sitemap gives the model's page
(no model call) on the brand's site (`config/brand_domains.json`) and writes it back to `vehicles.json` (`url_source: search`), so later runs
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
`--gap-fill-calls`, default 6) reuses pass 1's saved pages without browsing and reads review-site pages
found in their sitemaps for the fields still missing. `--no-web-search` skips pass 2. `--year 2026` collects the
spreadsheet's year so the results can be checked against it without model calls:

```sh
.venv-agent/bin/python -m scripts.compare_excel --class MPV --year 2026
```

This prints missing trim rows, coverage and agreement with `2025_data`, and writes every disagreement,
with the scraper's quote and source link, to `output/compare_<class>_<year>.csv`.

## Status and next steps (2026-10-07)

Goal: replace the Excel (`2025_data`) with scraped data (`fcri_features`), segment by segment, MY2026 only.
Order: MPV → HD3 → AD3. Every model call goes through Amazon Bedrock (see Setup; about $0.05–0.20 per
vehicle). Do not run collections without checking the call ceiling first. The MPV results below were collected
with the earlier Gemini setup.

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
  drive type (per-trim spec pages); recording is limited to three attempts.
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

### Pipeline behaviour added with the Bedrock move (2026-11)

- The browser agent sees a screenshot of the page with each step. Its tools take plain arguments and each reply
  names the next call. `record_inventory(year, configurations)` finds the proof on the captured pages itself and
  lists what is still missing. A lineup with one drivetrain stated once ("Drivetrain: Front-Wheel Drive") counts
  for every trim on the comparison.
- Capture presses a comparison's "Expand all" control and reads unlabelled icon cells (check = standard,
  dash = not available).
- The browser agent keeps its full step budget until the trim lineup is confirmed.
- A price or weight that names only the trim is not copied to each of its drivetrains; it is used only when the
  trim has one drivetrain.
- MSRP is stored in USD; a foreign price is converted and the original price and rate are kept in provenance.
