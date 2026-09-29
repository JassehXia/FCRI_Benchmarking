# FCRI Benchmarking — Agentic Seating Research

Collect vehicle seating specifications with a browser agent, save source evidence,
and review the findings in a dashboard. It works from any manufacturer's official
feature comparison (US market) and has been tested end to end on the **2026 Toyota Camry**.
Browser Use finds the pages, code reads the comparison tables, and models accessed through
**OSU LiteLLM** explain the table rows and read web pages for anything the manufacturer doesn't list.

The text collection flow requires no Google API key and performs no seat-image
classification. Collection, missing-field research, extraction, and saving run
from one dashboard action. You do not need to run extraction separately in Swagger.

## Quick start — existing installation

Use two terminals. These commands assume you start from the repository directory
named `FCRI_Benchmarking` and have completed the setup below.

### Terminal 1: backend

```sh
cd /Users/solanki.45/Desktop/Honda/Autonomous_Seat_Benchmaking/FCRI_Benchmarking
source .venv-agent/bin/activate
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Wait for `Application startup complete`. Keep this terminal open.
Do not use `--reload` during collection: a code change could interrupt the job.

### Terminal 2: dashboard

```sh
cd "/Users/solanki.45/Desktop/Honda/Autonomous_Seat_Benchmaking/FCRI_Benchmarking/Frontend/Database Search Dashboard"
npm run dev
```

Open the URL printed by Vite, normally `http://localhost:8443`.
The frontend directory contains spaces, so keep the quotes around its path.

### Start your first collection

1. Find **Collect seat data** in the dashboard. It is pre-filled with Toyota / Camry /
   2026 / `https://www.toyota.com/camry/features/`.
2. Click **Collect Toyota Camry seat data** once and leave both terminals running.
   A first run takes about 5–8 minutes; a repeat run of the same vehicle is faster
   because it re-opens the pages the first run found.
3. When it finishes, the dashboard searches the database for that vehicle.
4. Open **Review seating evidence** on a record to see each value's quote and source link.

Terminal alternative (same pipeline, prints a summary table):

```sh
python -m scripts.collect                         # 2026 Toyota Camry
python -m scripts.collect --reuse-run 85          # re-read a run's saved pages, no browsing
```

## First-time setup

### Prerequisites

- Python 3.12 for the backend environment. The older Python 3.9 `.venv` is not the
  environment used for this workflow.
- `uv` available on your terminal PATH.
- Node.js compatible with the project's Vite 8 dependency, and npm.
- Access to the OSU LiteLLM gateway, an API key, and authorized model IDs.
- A configured Supabase project with the tables described below.

### Install backend dependencies and browsers

From `FCRI_Benchmarking`, with `uv` installed:

```sh
uv venv --python 3.12 .venv-agent
uv pip install --python .venv-agent/bin/python -r requirements.txt
uv pip install --python .venv-agent/bin/python uv
source .venv-agent/bin/activate
browser-use install
python -m playwright install chromium
```

Create the environment only if it does not already exist. Installing `uv` into
`.venv-agent` makes `uvx` available to Browser Use's installer.

If `uv` was previously installed only in the old `.venv`, use `.venv/bin/uv`
in place of `uv` for the first three commands. Otherwise install uv using its
[official installation instructions](https://docs.astral.sh/uv/getting-started/installation/).

### Configure backend credentials

Create or edit `FCRI_Benchmarking/.env`. Preserve any existing valid credentials.
Use the following settings, replacing the placeholders locally:

```dotenv
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_backend_supabase_key

LITELLM_BASE_URL=https://litellm.cloud.osu.edu
LITELLM_API_KEY=your_osu_key
LLM_BROWSER_MODEL=gemini-3-flash-preview   # browser agent: ~5 s per step
LLM_EXTRACTION_MODEL=claude-sonnet-5       # table rows and page text
LLM_SEARCH_MODEL=gemini-3-flash-preview    # optional; web search via Google Search grounding
```

Use model IDs your OSU account can access. `claude-opus-5.5` does not work for browsing:
the gateway's content filter rejects its responses. Model responses must validate against the application schemas. Claude aliases
use prompt-based JSON to avoid unsupported forced-tool requests. If the gateway rejects forced tool choice, extraction retries
without API-enforced structured output and still validates JSON locally. Browser
Use defaults to prompt-based schema output for Claude aliases; optionally set
`LLM_BROWSER_OUTPUT_MODE=schema` for a deployment that supports enforcement.
There is no silent fallback to Google.

The database client chooses the first configured key in this order:
`SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PUBLISHABLE_KEY`.
An old higher-priority value can override the key you intended to use.

Keep credentials in the backend only. Do not commit `.env` or place secrets in
frontend `VITE_*` variables. Restart the backend after changing environment values.
The retained, separate legacy vision endpoints still use Gemini, but the agentic
text collection does not call those endpoints.

### Install frontend dependencies

From the repository root:

```sh
cd "Frontend/Database Search Dashboard"
npm install
```

Then follow the two-terminal quick start above.

## How the agentic scraper works

```text
1. Find official pages   re-open the pages an earlier run found (no AI), else the browser agent
                         navigates to the feature comparison and captures every trim
2. Read tables           code reads each trim column's cell: standard / option / not available
3. Understand rows       the LLM explains each seat row once ("8-way power seat w/ lumbar" ->
                         dr_slide=PWR, dr_lumbar=O ...); code applies it to every trim's cell
4. Web search            for fields still missing: Google Search grounding finds pages, code opens
                         them, the LLM reads them; a fact counts only if its quote is on the page
5. Settle and save       every field gets a value, NA or ERR; upsert into fcri_features
```

The agent never reads values itself and the LLM never matches trims to columns, so trims
cannot be mixed up. Each LLM answer is checked against the captured text.

### What goes in a cell

| Value | Meaning |
| --- | --- |
| `PWR`, `MAN`, `O`, `5`, `CLOTH` … | Documented value (`O` = has it, standard) |
| `OPTION`, `MAN (PWR OPTION)` | Only with an option or package (package name in provenance) |
| `NA` | The car doesn't have it: the table says not available, equipment missing from the full official comparison, or it cannot apply (e.g. 3rd-row fields on a 5-seat car) |
| `ERR` | No source gave the information, including after web search |

Numeric columns (`msrp`, weights) cannot hold text: they stay empty and provenance says why.
Weights given in pounds are converted to kg. Each field's `provenance` holds the quote,
source URL, retrieval time, `status` (`official`, `third_party`, `conflict`, `not_applicable`,
`not_found`) and `na_reason`. A later run never replaces a documented value with `ERR`.

Field rules live in `services/seat_fields.py`: which fields are equipment (not listed means
`NA`) and which need a source (else `ERR`). `mid_*` is the 2nd seating row (a sedan's back
seat) and `rr_*` the 3rd row, following the meanings in `config/seat_features.json`.
A seat described only by its way-count ("6-way manual") gives slide and recline but not
height or tilt, so those stay `ERR` unless a source names them.

### Limits

- One model year per run, US market, up to 20 trim/drivetrain configurations.
- The agent has 45 steps; the whole run has 12 minutes by default (`total_timeout`).
- A page route is reused only when the agent confirmed it captured every trim.
- Sites that block automated browsers (e.g. automobiles.honda.com showed "Access Denied")
  cannot be collected; the pipeline does not try to get around bot protection.
- Tables must be real `<table>` or ARIA table markup. Pages without them are read as text.

## Reviewing results

The dashboard reads saved `fcri_features` records. **Search Database** filters saved
records; it does not start a new scrape.

Inside **Review seating evidence**, you can:

- Search field names and source wording.
- Filter official, third-party, conflicting, or missing information.
- Read quotes, configuration evidence, and optional-package conditions.
- Open original source links and check retrieval dates.
- Expand competing observations when more than one source supports a field.

“Official” identifies the publisher, not independently verified accuracy. Older
records may have incomplete provenance and show as unverified. Review is manual;
there is currently no persisted approve/reject action.

The collection card downloads the run's JSON, including saved source snapshots,
configuration inventory, results, and limitations. The most recent run ID is
remembered in the browser's local storage.

## API reference

Swagger is available at `http://127.0.0.1:8000/docs` for optional API testing.

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Process health; does not test Supabase or model access |
| `GET /api/agent/feature-definitions` | Shared feature dictionary |
| `POST /api/agent/collect` | Start a background collection; returns a run ID |
| `GET /api/agent/collections/{run_id}` | Saved progress, pages, and results |
| `GET /api/features` | Paginated saved vehicle records |

Example body for `POST /api/agent/collect` (only `brand`, `model`, `site_url` and `years` are needed):

```json
{
  "brand": "Toyota",
  "model": "Camry",
  "site_url": "https://www.toyota.com/camry/features/",
  "years": [2026],
  "web_search": true,
  "use_saved_route": true
}
```

`official_domains` defaults to the starting page's domain. `reuse_run_id` re-reads the
official pages saved by an earlier run of the same vehicle and year, without browsing.

## Storage and run lifecycle

The application uses existing Supabase tables; it does not run database migrations.

- `staging_scrapes`: run requests, snapshots, progress, results, and limitations.
  Its payload must support JSON objects and its status column must accept `queued`,
  `processing`, `partial`, `success`, and `failed`.
- `fcri_features`: published candidate values and evidence. Requires `provenance`
  and `verbatim_citations` JSONB columns and the existing unique key
  `(maker, model, my, trim, pt)`. Configuration labels are appended to trim names
  when needed to preserve distinctions within this legacy key.

Jobs run inside the backend process, not a durable worker queue. Restarting the
backend interrupts collection. Checkpoints remain saved, but automatic resume is
not implemented. An interrupted job may remain `processing`; inspect its evidence
and start a new narrowed run after confirming the original process has stopped.

Status meanings:

| Status | Meaning |
| --- | --- |
| `queued` | Request saved, waiting to run |
| `processing` | Collection in progress |
| `success` | Run finished within its reported scope; accuracy still needs review |
| `partial` | Some results saved, with coverage or search limitations |
| `failed` | Run stopped with an error; earlier checkpoints/results may remain |

## Project structure

```text
config/seat_features.json            Seat field meanings and example codes
schemas/agent.py                     Collection request
schemas/evidence.py                  LLM answer shapes
services/seat_pipeline.py            The five stages, NA/ERR decisions, saving
services/seat_fields.py              Field groups and cell-value rules
services/browsing.py                 Browser agent, saved-route replay, page opening
services/page_capture.py             Table/text capture script and cell reading
services/interpret.py                LLM calls: name columns, explain rows, read page text
services/web_search.py               Google Search grounding for missing fields
services/llm_service.py              OSU gateway clients
services/validation_service.py       URL and quote checks
scripts/collect.py                   Run a collection from the terminal
routers/agent.py                     Collection API
routers/features.py                  Dashboard data API
Frontend/Database Search Dashboard/
  src/CollectionPanel.tsx            Collection form and progress
  src/EvidencePanel.tsx              Source and feature review
  src/App.tsx                        Database search dashboard
```

The vision (YOLO), interpretation and `/api/scrapes` endpoints are separate features and
are not part of seat collection.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| npm reports missing `package.json` | Run npm inside `Frontend/Database Search Dashboard`, not the repository root |
| `browser-use` is not found | Activate `.venv-agent` and install requirements there |
| Installer cannot find `uvx` | Install uv into `.venv-agent` as shown above |
| Browser executable is missing or startup waits for a password | Collection resolves the installed Playwright Chromium directly. Run `python -m playwright install chromium` in `.venv-agent` if missing. Optional `BROWSER_EXECUTABLE_PATH` selects another executable. Default extension downloads are disabled. |
| Port 8000 is already in use | Stop the older backend with Ctrl+C before starting another |
| Missing LiteLLM key | Set `LITELLM_API_KEY` in backend `.env` and restart |
| Gateway rejects the model or JSON schema | Check your OSU model alias, permissions, quota, and structured-output support; inspect the backend error |
| `/api/features` returns 502 | Read the exception above the request log; verify Supabase credentials and schema |
| Supabase reports `JWT issued at future` | Retry, confirm credentials, and investigate persistent server-side token timing errors; the 502 alone is not the cause |
| No configurations found | Check the official URL and year; open the run's pages (download button) to see what was captured |
| Page shows "Access Denied" | The site blocks automated browsers; that manufacturer can't be collected this way |
| Many `ERR` values | Expected for details manufacturers don't publish (seat weights, seat height on way-count seats); see provenance for what was searched |
| Status is stuck after restarting | Jobs do not resume automatically; inspect saved progress and start a new run |

Keep API keys out of shared logs and error reports. The current API has no
application authentication and uses backend database credentials: keep this pilot
local or behind authenticated access.

Vite proxies `/api` to port 8000; `FCRI_API_URL` can override the backend address.
A production host must provide the equivalent proxy. The dashboard currently loads
all result pages and filters locally; large datasets will need server-side filtering.

## Local verification

From the repository root:

```sh
.venv-agent/bin/python -m unittest tests.test_seat_pipeline tests.test_llm_service tests.test_browser_runtime
```

From the frontend directory:

```sh
npx tsc --noEmit
npm run build
```

The unit tests use mocked LLM answers and a Toyota-shaped table; they do not spend OSU
quota, browse live websites, or touch Supabase.
