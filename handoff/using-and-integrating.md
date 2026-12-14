# Using and integrating FCRI Benchmarking

Who this is for: Honda people using the dashboard, and engineers connecting it to other systems.

**Contents**
- [Using the dashboard](#using-the-dashboard)
- [Collecting a vehicle](#collecting-a-vehicle)
- [The data](#the-data)
- [API reference](#api-reference)
- [Integration patterns](#integration-patterns)
- [Configuration](#configuration)

## Using the dashboard

Open the app's address (today https://dyiqpvdyt5skt.cloudfront.net). The home page has these areas; several can
be open side by side:

| Area | What it shows |
|---|---|
| **Executive Overview** | Segment-level summary charts and price tiers |
| **Wins and Losses** | Head-to-head comparison of a Honda model against a competitor (e.g. CR-V vs RAV4) |
| **Database** | Every row, Excel and scraped, with filters by make, model, year, trim, class and source |
| **Graphs** | Your own charts from any field; export as PNG, SVG or CSV |
| **Voice of Customer** | Owner and expert seating quotes found during scrapes, with links |
| **Feature Pictures** | Pictures found for seat features, grouped by what they show |
| **Chat** (right side) | Ask questions about the data in plain English, or ask it to start a scrape |
| **Slides** | Collect charts and pictures into a PowerPoint deck |

**Reading a value.**
- Click a cell to see its **evidence**: the exact quote, the page it came from, and whether that page is
  official.
- Values from review sites are marked **unofficial**.
- Hand edits are marked **manual**, with the editor's name and note.
- **📷 Find image** looks for a picture of that feature (see [`feature-pictures.md`](../devs/feature-pictures.md)).

**Editing.** You can edit a cell or add a row in the Database view. You're asked for a note saying where the
value came from; it becomes the value's evidence. A later scrape never overwrites a documented value.

**Source.** Rows are tagged `excel` (the imported 2025 benchmark) or `scraped`, so you can filter or group by
where the data came from.

## Collecting a vehicle

Use **Start Scrape** in the chat panel, or ask in chat ("scrape the 2027 Honda Pilot"). You give:
- **Brand, model and model year.** Use the year the manufacturer's site currently shows.
- **Starting page:** the model's page on the official site. The form suggests one for known vehicles.
- **Market:** US by default. CN, DE and JP exist but are less tested on AWS.

**What happens.** A run takes about 5–10 minutes and costs about $0.10–0.20, and progress shows live in chat.
1. **Search first.** It searches the web for the official spec and comparison pages, owner's manuals and review
   sites.
2. **Browser agent.** It browses the official site to confirm the trim lineup.
3. **Reading.** It reads every page into the seat fields, quote by quote.
4. **Gap filling.** It fills missing fields from review sites, marked unofficial.
5. **Owner quotes.** It collects a few owner and expert seating quotes.

A run ends as `success`, `partial` or `failed`. Partial means some trims or fields weren't found; the run's notes say which.
Running the same vehicle again reuses what was found and only looks for what's missing.

**Batches.** For a whole segment, `scripts/collect_batch.py` runs the vehicles in `config/vehicles.json` (MPV,
HD3, AD3) one at a time within a call budget. See [`README.md`](../README.md#segment-batches).

## The data

Main tables in PostgreSQL:

| Table | Holds |
|---|---|
| `fcri_features` | Scraped rows: one per vehicle, model year, trim and powertrain |
| `2025_data` | The imported 2025 Excel benchmark, with the same columns |
| `staging_scrapes` | One row per collection run: the pages captured, readings, notes, cost (`raw_text_payload`, JSON) |
| `feature_media` | Pictures found for seat features (links to S3) |
| `vehicle_verbatims` | Owner and expert seating quotes, each with its source link |
| `chat_messages` | Chat history per session |

A feature row has identity columns, then 62 seat fields:
- **Identity:** `maker`, `model`, `my` (model year), `trim`, `pt` (powertrain), `market`, `class` (segment) and
  `msrp` (USD).
- **Driver and passenger seats** (`dr_*`, `as_*`): recline, slide, height, tilt, lumbar, cushion extension,
  bolster, memory, massage, other, weight.
- **Front row** (`fr_*`): heat, ventilation (`fr_avs`), rear entertainment, headrest speakers, haptics.
- **Second row** (`mid_*`): layout, recline, slide, fold, walk-in, removable, remote fold, heat, ventilation,
  massage, zero-gravity, ottoman.
- **Third row** (`rr_*`): layout, passengers, recline, remote fold, heat, ventilation, massage.
- **Whole vehicle:** `positions`, `trim_matl`, `total_weight`.

The full list and each field's meaning are in `services/interpretation/seat_fields.py` (`FIELDS`, `DICTIONARY`).

**Values** use the Excel benchmark's codes, plus `ERR` from the scraper:

| Value | Meaning |
|---|---|
| `PWR` / `MAN` | Power or manual adjustment |
| `2WAY`, `4WAY` | Number of lumbar directions |
| `O` | Equipped |
| `OPTION`, `MAN (PWR OPTION)` | Optional, or a standard value with an optional upgrade |
| `NA` | Not available on this trim |
| `ERR` | Not found: researched, but no source stated it. It does **not** mean the feature is absent |
| free text | `*_other`, `trim_matl` and layouts such as `60/40` or `CAPTAIN` |

**Evidence per value.** Two JSON columns hold it:
- **`provenance`:** the source URL, the exact quote, availability (standard or optional), status (`official`,
  `third_party`, `not_found`, `manual`) and retrieval time.
- **`verbatim_citations`:** field → quote.

`staging_id` links a row to the run that produced it.

## API reference

The same API the dashboard uses, under `/api`. JSON in and out. Interactive docs are at `/docs` (Swagger) on any
running instance. **There's no authentication today** (see [limitations](limitations.md#security-and-access)).

### Features

| Method and path | What it does |
|---|---|
| `GET /api/features?offset=0&limit=500` | Excel and scraped rows (`{"rows": [...]}`), at most 500 per page. Each row has `data_source` and an id like `scraped-123` |
| `PATCH /api/features/{id}` | Edit cells: `{"changes": {"dr_lumbar": "4WAY"}, "note": "Honda spec sheet p.4", "editor": "name"}` |
| `POST /api/features` | Add a row: `{"row": {...}, "note": "...", "editor": "..."}` |
| `POST /api/features/columns` | Add a seat column to a group: `{"group": "...", "name": "..."}` |

### Collection (scrapes)

| Method and path | What it does |
|---|---|
| `POST /api/agent/collect` | Start a run. Returns `202 {"run_id": 301, "status": "queued"}` |
| `GET /api/agent/collections/{run_id}?summary=1` | Progress: status, phase, steps, cost (`token_usage`). Without `summary`, the full record, which can be hundreds of KB |
| `GET /api/agent/suggest-url?brand=Honda&model=Pilot` | The starting page the form would use |

The main fields of a `collect` request (the full list with defaults is in `schemas/agent.py`):

```json
{
  "brand": "Honda", "model": "Pilot", "years": [2027], "market": "US",
  "site_url": "https://automobiles.honda.com/pilot", "official_domains": ["honda.com"],
  "max_model_calls": 40, "max_steps": 20, "browser_step_limit": 20,
  "collect_verbatims": true, "keep_history": true, "retry_discovery": false
}
```

- **`max_model_calls`:** caps the model calls. It counts calls, not dollars. Web searches cost $0.007 each and
  aren't counted.
- **`retry_discovery`:** browse again even if the last run found no new trims.
- **`keep_history`:** keep older run records instead of replacing them.

Run status is `queued`, `processing`, `success`, `partial` or `failed`. Only one task runs, so start runs a few at
a time.

### Other endpoints

| Method and path | What it does |
|---|---|
| `POST /api/chat` | Chat, streamed as server-sent events: `{"message": "...", "session_id": "..."}` |
| `GET /api/chat/sessions`, `GET /api/chat/history`, `DELETE /api/chat/sessions/{id}` | Chat sessions |
| `GET /api/verbatims?make=&model=&year=&market=&topic=&sentiment=&offset=&limit=` | Owner and expert quotes (`limit` at most 500) |
| `GET /api/media?maker=&model=&my=&field=&value=&trim=&pt=` | The saved picture for one feature cell |
| `GET /api/media/gallery` | All saved pictures and the picture groups |
| `POST /api/media/find` | Search for a picture: `{"maker", "model", "my", "field", "value", "trim"}` |
| `POST /api/vision/detect`, `/detect-and-crop`, `/inspect` | Find seat parts in an uploaded image (YOLO). The dashboard doesn't use these |
| `GET /health` | `{"status": "ok"}` |

## Integration patterns

- **Read the data into another tool** (Power BI, Tableau, Excel): page through `GET /api/features`. Or, inside
  AWS, give the tool read-only access to the RDS database and query `fcri_features` directly. Create a
  read-only database user for that; the app's user can write.
- **Refresh a segment on a schedule:** call `POST /api/agent/collect` for each vehicle, then poll the run until
  it's no longer `queued` or `processing`. Or run `scripts/collect_batch.py` as a one-off ECS task
  (`devs/aws/taskdef-tools.json`). Start runs one or two at a time.
- **Add Honda's own spec data:** use `PATCH` or `POST /api/features` with a note naming the source. Those values
  are marked manual and are never overwritten by a scrape.
- **Embed the dashboard:** it's a static React app served by the same backend. Serve it under a Honda domain
  with CloudFront in front (see [`honda-handover.md`](../devs/honda-handover.md)).

Before connecting anything outside the team, **add authentication** (see the [roadmap](roadmap.md)).

## Configuration

Set as environment variables in the ECS task definition (`devs/aws/taskdef.json`); secrets come from AWS Secrets
Manager.

| Variable | Purpose |
|---|---|
| `LLM_PROVIDER` | `bedrock` on AWS; `litellm` is the OSU gateway, used on Render and locally |
| `LLM_BROWSER_MODEL`, `LLM_EXTRACTION_MODEL`, `LLM_VISION_MODEL`, `LLM_CHAT_MODEL` | Model per job (Bedrock inference profile IDs) |
| `BROWSER_BACKEND` | `agentcore` on AWS; `local` uses Chromium in the container |
| `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | RDS. When `DB_HOST` is unset, the app uses Supabase |
| `MEDIA_BUCKET`, `MEDIA_BASE_URL` | S3 bucket and public address for pictures |
| `FEATURES_TABLES`, `FEATURES_CLASSES` | Which tables and segments `/api/features` serves |

Markets, languages and review sites per market: `config/locales.json`. Vehicles for batches:
`config/vehicles.json`. Brand → official domain: `config/brand_domains.json`.
