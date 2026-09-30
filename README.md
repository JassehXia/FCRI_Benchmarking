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
