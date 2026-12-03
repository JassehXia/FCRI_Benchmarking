# Migration to-do (handoff)

Who this is for: the teammate taking over the AWS migration, and their coding agent.
The full steps live in [`migration.md`](migration.md). This file says where we are and what's next, in order.
Read [`setup.md`](setup.md) first (access, `saml2aws` login, agent rules).
Handing the AWS deployment to Honda's account: [`honda-handover.md`](honda-handover.md).

Last updated: 2026-12-02. Branch: `aws_migration` (pushed). `main` and `production` are untouched.

## Where we are

**Done in AWS** (account `746727375622`, us-east-1). Ask before re-creating any of these; they exist:

| Step | Resource |
|---|---|
| 1.1 | ECR repo `fcri-benchmarking` |
| 1.2 | Secret `fcri-benchmarking/app`: the Supabase keys and `LITELLM_API_KEY`. No AWS keys: the task role replaces them |
| 1.3 | Roles `fcri-benchmarking-exec` and `fcri-benchmarking-task` (the task role already has the AgentCore browser permissions) |
| 1.4 | Security group `sg-0e1b41fdc926acfba`: port 8000, CloudFront only |
| 1.7 | ECS cluster `fcri-benchmarking`, log group `/ecs/fcri-benchmarking`, task definition revision 1 ([`aws/taskdef.json`](aws/taskdef.json)) |
| 1.8 | ECS service `fcri-benchmarking`, 1 task |
| 1.10 | CloudFront `E1NXEE5SLJPBYY` → https://dyiqpvdyt5skt.cloudfront.net |
| 1.9 | GitHub OIDC role `fcri-benchmarking-github` (trusts `main` and `aws_migration`); the workflow now builds into ECR |

**Decisions already made:**
- **No load balancer for now.** CloudFront talks straight to the Fargate task. [`aws/point-cloudfront.sh`](aws/point-cloudfront.sh)
  re-points CloudFront after every deploy (the workflow runs it). The cost is a few minutes of downtime per deploy.
- **LLM calls use the OSU LiteLLM gateway** only, because an OSU organization policy blocks Bedrock. The Bedrock
  code path was removed ([migration.md, LLM provider](migration.md#llm-provider-litellm-gateway)).
- **Scraping moves to AgentCore Browser**, after Phase 1 works ([migration.md, Scraping on AgentCore](migration.md#scraping-on-agentcore)).
  Phase 1 ships with the local Chromium that's already in the image.

## Next, in order

Steps 1.8 and 1.10 are done (2026-12-02): the app runs on Fargate and serves at
**https://dyiqpvdyt5skt.cloudfront.net** (CloudFront `E1NXEE5SLJPBYY`). `/health`, the dashboard and
`/api/features` (Supabase data) all work through it.

1. **Set the GitHub variable `CF_ID` = `E1NXEE5SLJPBYY`** (*Settings → Secrets and variables → Actions →
   Variables*). Until it's set, pushes to `main` build the image but don't deploy.
   - The first deploy after that also tests the untested half of `aws/point-cloudfront.sh`, the part that
     switches CloudFront to a new task. Check the workflow log ends with `CloudFront: <old> -> <new>`.
2. **1.11 Verify** in the browser with the checklist in [migration.md 1.11](migration.md#111-verify-phase-1):
   - Features data matches Render.
   - Chat answers and streams.
   - A one-vehicle scrape reaches `done` (`aws logs tail /ecs/fcri-benchmarking --follow`).
   - A picture search works.
3. Share the CloudFront URL with the team. Render stays up as the fallback.

Manual redeploy (for example after changing `aws/taskdef.json`): `aws ecs update-service --cluster
fcri-benchmarking --service fcri-benchmarking --force-new-deployment`, then `aws ecs wait services-stable ...`,
then `CF_ID=E1NXEE5SLJPBYY bash devs/aws/point-cloudfront.sh`.

## Phase 2 (pictures to S3): set up 2026-12-02

Bucket, CloudFront `/media/*`, code and copy are done ([migration.md Phase 2](migration.md#phase-2-pictures-to-s3)).
**Nothing in Supabase was changed or deleted, and nothing should be:** Render still runs on it as the fallback.
Left to do:
1. ~~Deploy revision 2~~: done 2026-12-02 (image `8ecf740`). The workflow's Deploy step was **skipped**, so the
   `CF_ID` repository *variable* (not secret) is probably still missing; Jason deployed by hand.
2. Verify (migration.md 2.5): a new picture search lands in S3, and old pictures still show on AWS and Render.

## Phase 3 (database to RDS): done 2026-12-02

The AWS app runs on RDS (revision 5); Render stays on Supabase, so **their data now diverges**. Before the final
cutover, re-copy with `--replace` (migration.md 3.3/3.4). Rollback to Supabase: deploy revision 4.

## After Phase 1 works

- **AgentCore Step 1:** code done 2026-12-02, behind `BROWSER_BACKEND=agentcore` (default `local`, so nothing
  changed yet). See [migration.md, Step 1](migration.md#scraping-on-agentcore). Left:
  1. ~~Full agent scrape on AgentCore~~: done (Honda HR-V 2027, run 295, $0.03, 17 model calls). It works; the run
     was partial for non-AgentCore reasons. **Look into:** fact extraction hit `stopReason=max_tokens` with
     `gemini-3-flash-preview`. Raise `LLM_EXTRACTION_MAX_OUTPUT_TOKENS` or check whether the gateway counts Gemini's
     thinking against it. Note that scrapes write to the Supabase Render shares; test with new vehicles and
     `--keep-history`.
  2. ~~`BROWSER_BACKEND=agentcore` live~~: revision 3, deployed 2026-12-02. The app's role starts and stops
     AgentCore sessions fine (run 296). The run itself failed on the gateway blocker above.
  3. Then remove `playwright install` from the Dockerfile (keep the `playwright` package: it's the client).
  - Unknown: cost per scrape, and the concurrent-session quota.
- **Before merging into `production`:** set `LITELLM_API_KEY` in Render's environment, or Render's model calls
  break (`render.yaml` already has the other gateway settings).
- **After `aws_migration` merges into `main`:** remove `refs/heads/aws_migration` from the
  `fcri-benchmarking-github` role's trust policy.
- Phases 2–4 (pictures to S3, database to RDS, retire Render and Supabase) are in migration.md, unchanged.

## Waiting on others

- **Blocker: the AWS app can't reach the LiteLLM gateway.** It's on a private OSU address (`172.17.49.16`), so
  every model call from Fargate times out (chat, scrapes, picture checks). Ask OTDI for network access from
  account `746727375622` to `litellm.cloud.osu.edu` (or a public endpoint), or choose another OpenAI-compatible
  API for `LITELLM_BASE_URL`. Details: [migration.md, LLM provider](migration.md#llm-provider-litellm-gateway).
  Proven: public DNS also gives the private address, and a Fargate test task times out on it while reaching
  google.com. **Decision 2026-12-02:** until then, scraping and chat run on Render + Supabase; AWS serves the
  dashboard only. The task was shrunk to 1 vCPU / 4 GB (revision 4) to save cost.


## Gotchas

These are the ones that cost time; the full list is in [migration.md, Known gotchas](migration.md#known-gotchas).
- `aws sts` works but Python says "security token is invalid": `.env` has old `AWS_*` key lines, which
  browser-use loads on import. Delete them.
- In Git Bash: set `MSYS_NO_PATHCONV=1`. Also `file:///tmp/x.json` doesn't work with the Windows AWS CLI; write
  temp files in the current folder and use `file://x.json`.
- The GitHub CLI wasn't logged in on Jason's machine, so workflows were started from the website.
