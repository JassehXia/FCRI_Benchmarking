# FCRI Benchmarking

Collects seat-feature data for vehicles from manufacturer and review sites and shows it in a dashboard.
- A browser agent reads the official pages.
- An LLM turns them into seat fields, and every value keeps the exact quote and source link it came from.
- The dashboard (`Frontend/Search_Dashboard`) shows the data and adds chat, feature pictures and owner feedback.

FastAPI backend (`main.py`, `routers/`, `services/`) and a React/Vite dashboard, built into one Docker image.

| Where | Database | Models | Browser |
|---|---|---|---|
| AWS (`aws_migration`, https://dyiqpvdyt5skt.cloudfront.net) | RDS | Bedrock (Amazon Nova) and AgentCore Web Search | AgentCore Browser |
| Render (`production`) and local | Supabase | OSU LiteLLM gateway | local Chromium |

**Docs:**
- [`handoff/README.md`](handoff/README.md): handoff to Honda (use, integration, limitations, roadmap).
- [`devs/setup.md`](devs/setup.md): setup, secrets, AWS login, model providers, tests. Read it first.
- [`devs/todo.md`](devs/todo.md): where the work stands and what's next.
- [`devs/migration.md`](devs/migration.md): the AWS migration, step by step.
- [`devs/honda-handover.md`](devs/honda-handover.md): moving to Honda's AWS account.
- [`devs/feature-pictures.md`](devs/feature-pictures.md): the feature picture finder.

## Run locally

Requirements: Python 3.12 and Node.js 22.

```sh
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m playwright install chromium
cp .env.example .env        # then fill it in; .env.example explains each variable
```

On Windows the interpreter is `.venv\Scripts\python.exe`.

Model calls go to the OSU LiteLLM gateway by default (`LITELLM_API_KEY`, OSU network or VPN only). With
`LLM_PROVIDER=bedrock` they go to Amazon Bedrock through your AWS login instead. See
[`devs/setup.md`](devs/setup.md).

```sh
.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload   # API
.venv/bin/python -m unittest discover -s tests                               # tests
cd Frontend/Search_Dashboard && npm install && npm run dev                    # dashboard, http://localhost:8443
```

Vite proxies `/api` to port 8000; set `FCRI_API_URL` to use another backend. The API has no login: keep a
local backend local.

**Local scrapes write to Supabase,** which Render also uses. Test with vehicles that aren't saved yet, and
with `--keep-history`.

## Collect seat data

One vehicle takes about 5–15 minutes and $0.05–0.20:

```sh
.venv/bin/python -m scripts.collect --brand Toyota --model Camry --year 2027 \
  --url https://www.toyota.com/camry/features/ --max-steps 20 --max-model-calls 40
```

The dashboard's Start Scrape button does the same thing through `POST /api/agent/collect`. Options, on the
command line and in the API:
- **Model-call ceiling:** `--max-model-calls` / `max_model_calls`. It counts calls, not dollars.
- **Browser step limit:** `--max-steps` / `max_steps`.
- **Reuse:** `--fresh` skips the saved pages and readings.
- **Keep old runs:** `--keep-history` keeps the older staging rows. By default a finished run replaces the older
  rows for the same vehicle.
- **Browse again:** `--retry-discovery` re-runs the browser for a vehicle whose last attempt found no new trims.
- **Other options:** `--no-web-search`, `--reuse-run ID` and `--audit-only` (no paid calls).

Use the model year the manufacturer's site currently shows. Each browser step's screenshot is saved under
`output/agent_screens/`.

**How a run works:**
1. **Reuse.** Saved pages, readings and trims for the same vehicle are reused, and only missing trims and fields
   are researched.
2. **Search first.** Web search on AWS, plus the sites' sitemaps, finds the manufacturer's spec and comparison
   pages before the browser agent runs.
3. **Browser agent.** It browses the official site until the trim lineup is confirmed or its step limit runs
   out.
4. **Gap filling.** Pages from other sites only fill fields still missing for official trims, and are marked
   unofficial on the dashboard.
5. **Other markets and years.** Pages for another market or model year are dropped.
6. **Evidence.** A value is kept only if its quote is on the captured page. Missing values stay unresolved
   rather than guessed.

### Owner feedback (Voice of Customer)

After the specifications, a run collects US owner and expert seating quotes from Reddit, X, owner forums and
independent reviews, using at most three leftover model calls and six pages. Turn it off with
`--no-verbatims` (or `collect_verbatims: false`); `--verbatim-url` adds pages to read.
- **Validation:** a quote is kept only if it and its model-year evidence appear on the fetched page. Search
  snippets never count.
- **Storage:** quotes go to `vehicle_verbatims` (`migrations/vehicle_verbatims.sql`), served by
  `GET /api/verbatims`. They are never used as specification evidence.

### Segment batches

`config/vehicles.json` lists the MPV, HD3 and AD3 models from the FCRI spreadsheet. Without `--run` the
batch only prints its plan:

```sh
.venv/bin/python -m scripts.collect_batch --class MPV
.venv/bin/python -m scripts.collect_batch --class MPV --run --total-calls 100
.venv/bin/python -m scripts.compare_excel --class MPV --year 2026   # compare with the Excel answer key
```

**How a batch runs:**
- **Order and limits:** vehicles run one at a time, each capped by `--max-model-calls`, and the batch stops
  before passing `--total-calls`.
- **Two passes per vehicle:** pass 1 reads the official site; pass 2 fills gaps from other sites, at most
  `--gap-fill-calls`.
- **Output:** `compare_excel` writes every disagreement, with the scraper's quote, to
  `output/compare_<class>_<year>.csv`.

`/api/features` serves the Excel table (`2025_data`) and scraped rows (`fcri_features`) together, chosen by
`FEATURES_TABLES` and tagged `data_source`.
