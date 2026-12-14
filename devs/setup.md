# Developer setup and agent rules

Who this is for: a teammate setting up FCRI Benchmarking, and the coding agent working alongside them.
Part 1 is for the human. Parts 2-4 are for the agent too: it should read them before doing setup, AWS,
LLM or scraping work.

- Migration status and the AWS plan: [`devs/migration.md`](migration.md), which is the single source of truth.
  When you finish a step there, tick its checklist.
- Install and run commands: [`README.md`](../README.md).

---

## 1. Access (human steps; an agent cannot do these)

1. **GitHub:** clone the repo and work on the `aws_migration` branch (or a branch off it).
2. **Secrets:** get the values for `.env` from Jason, over a private channel, never in the repo or a chat
   with an agent:
   - the Supabase keys (`SUPABASE_*`);
   - `LITELLM_API_KEY` for the OSU LiteLLM gateway (or request your own key from the gateway's owners).
3. **AWS:** ask OTDI (Cal King or Steve Fisk) to give your OSU name.# the `CIO-developer` role in account
   `746727375622`. Then set up `saml2aws` as described in [migration.md section 0.1](migration.md#01-log-the-aws-cli-in-through-osu),
   using your own name.# and the same `fcri` profile name.
4. **Log in** with `saml2aws login -a fcri`. It asks for your OSU password and a Duo push, so only you can
   do it. The session lasts 1 hour.

## 2. Local setup

Follow the README's setup (Python 3.12 virtualenv, `pip install -r requirements.txt`,
`python -m playwright install chromium`, `npm install` in `Frontend/Search_Dashboard`), then:

1. Copy `.env.example` to `.env` and fill in the secrets from step 1.2 (`LITELLM_API_KEY` for model calls).
2. Check each piece. Setup is **done** when all four pass:

   ```bash
   # Model gateway: prints a list of model names
   curl -s -H "Authorization: Bearer $LITELLM_API_KEY" https://litellm.cloud.osu.edu/v1/models | head -c 300
   # AWS: prints account 746727375622
   aws sts get-caller-identity --profile fcri
   # Tests: everything passes (the 3 Playwright tests fail only if Chromium isn't installed)
   python -m unittest discover -s tests
   # App: http://127.0.0.1:8000/health returns ok
   python -m uvicorn main:app --host 127.0.0.1 --port 8000
   ```

## 3. Rules for agents in this repo

**Secrets**
- `.env` is gitignored. Keys live only there and in AWS Secrets Manager. When you show config, show names
  with the values masked.
- To put a secret into AWS, write it to a temporary file and pass `file://`, as in
  [migration.md 1.2](migration.md#12-secrets), so it never appears on a command line.

**AWS**
- Always use `--profile fcri` (or `AWS_PROFILE=fcri`) and region `us-east-1`. In Git Bash also set
  `MSYS_NO_PATHCONV=1`; otherwise paths like `/ecs/fcri-benchmarking` get rewritten into Windows paths.
- `ExpiredToken` or "security token included in the request is invalid" means the 1-hour login ran out.
  Stop and ask the human to run `saml2aws login -a fcri`. If `aws sts get-caller-identity --profile fcri`
  works but Python still says the token is invalid, `.env` has stale `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`/
  `AWS_SESSION_TOKEN` lines (browser-use loads `.env` on import). Ask the human to delete them.
- Read-only calls (`describe-*`, `list-*`, `get-*`) are fine to run. **Ask the human before any call that
  creates, changes or deletes a resource:** the account is shared, and resources cost money.
- **Bedrock works** since OTDI lifted the SCP block (checked 2026-12-07). The AWS deployment uses it
  (`LLM_PROVIDER=bedrock`); Render and local dev default to the LiteLLM gateway. **Bedrock AgentCore** works too
  (browser sessions tested).

**Models**
- Locally and on Render, models come from the OSU LiteLLM gateway; `gemini-3-flash-preview` is the default for
  every job. Get the gateway's names from its `/v1/models` list; never guess them. On AWS (`LLM_PROVIDER=bedrock`)
  the default is `us.amazon.nova-2-lite-v1:0`; list Bedrock's with `aws bedrock list-inference-profiles`. Web
  search runs only on AWS, through the AgentCore Web Search API (`services/agent/web_search.py`); elsewhere pages
  come from sitemaps only.
- All model calls go through `services/llm/client.py` (`converse`, `extract`, `browser_llm`). Add new calls
  there so they count toward a run's call ceiling and cost tracker.
- Claude 5.5 models reject `temperature` and forced tool choice. `services/llm/gateway.py` already drops
  both. On Bedrock, `services/browser/browser_llm.py` forces the tool (Nova needs it), so a Claude browser model
  on Bedrock needs that changed first.

**Scraping**
- Keep `browser-use` **below 1.0** (pinned in `requirements.txt`). Version 1.0 removed the Converse (`browser_use.llm.aws`) adapter
  `services/browser/browser_llm.py` is built on; it sends through `services/llm/client.py` (gateway or Bedrock).
- On AWS, browsers run on AgentCore (`BROWSER_BACKEND=agentcore`); locally and on Render, on local Chromium
  ([migration.md, Scraping on AgentCore](migration.md#scraping-on-agentcore)).
  On AgentCore, **always set a normal Chrome user agent on the browser context**. AgentCore's default one
  gets a 403 from Honda.
- Stop every AgentCore browser session you start, also on errors, because open sessions keep billing.
  Use `with browser_session(...)` or `try/finally`.

**Running the app**
- Only **one** copy of the API may run against a database: at startup it marks every in-progress scrape
  as failed. That includes deploys, which stop a running scrape.
- Scrapes spend real model calls. For checks, use the README's bounded commands (`--max-model-calls`,
  `--audit-only`) and one vehicle, never a batch.

**Tests and commits**
- Tests use `unittest`: `python -m unittest discover -s tests`. Run them before committing; a change to
  existing behaviour updates its test in the same commit.
- Commit to a branch, never directly to `main` or `production`. Render deploys from `production`.

## 4. Map

| Path | What |
|---|---|
| `main.py` | FastAPI app; also serves the built dashboard |
| `db.py`, `db_postgres.py` | Database client: Supabase, or RDS through the same query interface when `DB_HOST` is set |
| `routers/` | HTTP endpoints, one file per area: `agent` (scrapes), `chat`, `features`, `media`, `verbatims`, `vision` |
| `schemas/` | Request and response models (`agent.py` holds every scrape option) |
| `services/` | The work behind the endpoints; each package is listed in `services/__init__.py`. Start at `services/agent/seat_pipeline.py` for a scrape |
| `config/` | Markets and languages (`locales.json`), seat field definitions, vehicles for batches, brand domains |
| `scripts/` | Command-line tools: one or many scrapes, Excel comparison, data copies to AWS, language drafts |
| `tests/` | Offline tests (`python -m unittest discover -s tests`) |
| `Frontend/Search_Dashboard/` | React dashboard (Vite); `src/App.tsx` and `src/VSCodeWorkspace.tsx` are the entry points |
| `migrations/` | SQL run by hand on the database |
| `devs/` | Developer docs: setup, AWS migration, to-do, feature pictures |
| `handoff/` | Handoff docs for Honda |
