# Roadmap: future work

Who this is for: Honda's product owners setting priorities, and the engineers doing the work. Items are in the
order we'd do them. Size is a rough guide: **S** is a day or less, **M** a few days, **L** a week or more. The
engineering detail for the first items is in [`devs/todo.md`](../devs/todo.md).

## Before wider use

| # | Work                                                                       | Why                                                                                                                                                           | Size                                 |
| - | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| 1 | **Add a login** (Cognito, or a CloudFront IP allowlist as a stopgap) | Today anyone with the address can edit data and start paid scrapes. Options: [migration.md, restricting access](../devs/migration.md#later-restricting-access) | M                                    |
| 2 | **Move to Honda's AWS account and a Honda domain**                   | The deployment lives in OSU's account; picture links depend on the address                                                                                    | L ([plan](../devs/honda-handover.md)) |
| 3 | **Automatic deploys, one main branch**                               | Set the GitHub variable `CF_ID` so the workflow deploys. Merge `aws_migration` into `main`, and decide what happens to `main`'s Gemini-only code      | S–M                                 |
| 4 | **Clean the test data and close the market-filter gaps**             | Delete run 298's Mexican Kia rows. Drop Spanish subdomains and deeper country folders (`services/agent/browsing.py`)                                        | S                                    |
| 5 | **Measure accuracy on AWS**                                          | Re-run `scripts/compare_excel.py` for one segment against the Excel, so the data's reliability is known for this setup                                      | S                                    |

## Better data

| #  | Work                                                              | Why                                                                                                                                                                                                                                                                                           | Size         |
| -- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 6  | **Stronger browser model**                                  | Nova 2 Lite rarely confirms the full trim lineup. Try Claude Haiku 5.5 on Bedrock for the browser agent only (`LLM_BROWSER_MODEL`). First stop forcing the tool choice for Claude models in `services/browser/browser_llm.py`, which Claude rejects. Expect about 2–3× the cost per run | S–M         |
| 7  | **Keep model variants apart**                               | EV, hybrid and gas versions with their own model pages (Equinox vs Equinox EV) should be separate vehicles                                                                                                                                                                                    | M            |
| 8  | **Site-specific capture fixes for Honda's key competitors** | Configurators that need clicks (Chevy) are where the agent loses most steps; a saved route per site makes runs cheaper and fuller                                                                                                                                                             | M per site   |
| 9  | **Fill rear-row fields**                                    | Second- and third-row details are the most often missing; read owner's manual sections for them more directly                                                                                                                                                                                 | M            |
| 10 | **Other markets**                                           | CN, DE and JP are configured; verify each on AWS and review the drafted German and Japanese vocabulary (`config/locales.draft.*.json`)                                                                                                                                                      | M per market |

## Operations

| #  | Work                                                   | Why                                                                                                                                                                                                                                      | Size |
| -- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 11 | **Retire Render and Supabase**                   | Two copies of the data have diverged since 2026-12-02. Final copy, then switch off ([migration.md 3.4 and Phase 4](../devs/migration.md#34-final-cutover-later))                                                                          | M    |
| 12 | **Budget alert and cost view**                   | Set an AWS Budget alert, and show actual Bedrock, AgentCore and search spend per month                                                                                                                                                   | S    |
| 13 | **Long requests**                                | Make picture search return right away and update when done, or raise CloudFront's 60-second limit                                                                                                                                        | S–M |
| 14 | **Runs that survive deploys, and parallel runs** | Move the scrape agent to AgentCore Runtime ([migration.md, Step 2](../devs/migration.md#step-2-agent-on-agentcore-runtime-bigger-after-step-1-works)), or run scrapes as separate ECS tasks; then deploys no longer fail runs in progress | L    |
| 15 | **Zero-downtime deploys**                        | A load balancer and two tasks                                                                                                                                                                                                            | M    |

## New features

| #  | Work                            | Why                                                                                                                   | Size |
| -- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---- |
| 16 | **Scheduled refresh**     | Re-collect a segment monthly (EventBridge schedule → `collect_batch` task) and report what changed since last time | M    |
| 17 | **Change alerts**         | Notify when a competitor adds or drops a seat feature or changes price                                                | M    |
| 18 | **BI access**             | A read-only database user or a nightly export (CSV/Parquet to S3) for Power BI or Tableau                             | S    |
| 19 | **Server-side filtering** | The dashboard loads every row and filters in the browser; fine today, slow beyond tens of thousands of rows           | M    |
|    |                                 |                                                                                                                       |      |
