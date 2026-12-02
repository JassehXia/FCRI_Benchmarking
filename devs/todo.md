# Migration to-do (handoff)

Who this is for: the teammate taking over the AWS migration, and their coding agent.
The full steps live in [`migration.md`](migration.md). This file says where we are and what's next, in order.
Read [`setup.md`](setup.md) first (access, `saml2aws` login, agent rules).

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
| 1.9 | GitHub OIDC role `fcri-benchmarking-github` (trusts `main` and `aws_migration`); the workflow now builds into ECR |

**Decisions already made:**
- **No load balancer for now.** CloudFront talks straight to the Fargate task. [`aws/point-cloudfront.sh`](aws/point-cloudfront.sh)
  re-points CloudFront after every deploy (the workflow runs it). The cost is a few minutes of downtime per deploy.
- **LLM calls use the OSU LiteLLM gateway** (`LLM_PROVIDER=litellm`), because an OSU organization policy blocks
  Bedrock. Switch back once OTDI unblocks it ([migration.md, LLM provider](migration.md#llm-provider-litellm-now-bedrock-later)).
- **Scraping moves to AgentCore Browser**, after Phase 1 works ([migration.md, Scraping on AgentCore](migration.md#scraping-on-agentcore)).
  Phase 1 ships with the local Chromium that's already in the image.

## Next, in order

1. **Build the first image.** GitHub → Actions → *Build and Push Docker Image* → **Run workflow** → branch
   **`aws_migration`** → Run. About 15–20 min.
   - If `configure-aws-credentials` fails, the OIDC trust is wrong. GitHub sends the subject with IDs
     (`JassehXia@232271709/FCRI_Benchmarking@1374549582`); CloudTrail's failed `AssumeRoleWithWebIdentity` event shows it.
   - Done when `aws ecr list-images --repository-name fcri-benchmarking --profile fcri` shows a `latest` tag.
2. **Log in to AWS again** (`saml2aws login -a fcri`). Sessions last 1 hour.
3. **1.8 Start the service.** It's the command in [migration.md 1.8](migration.md#18-ecs-service) with these values:

   ```bash
   export AWS_PROFILE=fcri AWS_REGION=us-east-1 MSYS_NO_PATHCONV=1
   aws ecs create-service --cluster fcri-benchmarking --service-name fcri-benchmarking \
     --task-definition fcri-benchmarking --desired-count 1 --launch-type FARGATE \
     --network-configuration "awsvpcConfiguration={subnets=[subnet-0e55dfe55e1a08d32,subnet-060d2947ca9b5ab53,subnet-0082476a704d5916c,subnet-0c21d95ed1035db72,subnet-0a750f8efc28ae828,subnet-014fcc273a1215566],securityGroups=[sg-0e1b41fdc926acfba],assignPublicIp=ENABLED}" \
     --deployment-configuration "maximumPercent=100,minimumHealthyPercent=0,deploymentCircuitBreaker={enable=true,rollback=true}"
   aws ecs wait services-stable --cluster fcri-benchmarking --services fcri-benchmarking && echo running
   ```

   If it never becomes stable, read `aws logs tail /ecs/fcri-benchmarking --since 15m`. A missing secret or a
   crash at startup shows up there.
   - **Never set desired-count above 1.** At startup the app marks all in-progress scrapes as failed.
4. **1.10 Create CloudFront.** Follow the console table in [migration.md 1.10](migration.md#110-cloudfront-console-its-easier-than-the-cli-here).
   The origin is the task's public DNS name on **HTTP port 8000**. Get the name with the `TASK`/`ENI`/`HOST`
   lines of `aws/point-cloudfront.sh`.
   - Then save the distribution id (`E...`) as the GitHub repository variable `CF_ID` (*Settings → Secrets and
     variables → Actions → Variables*). Until it's set, the workflow builds but skips the deploy.
   - Done when `curl https://<dxxxx>.cloudfront.net/health` returns `{"status":"ok"}`.
5. **1.11 Verify** with the checklist in [migration.md 1.11](migration.md#111-verify-phase-1): dashboard data
   matches Render, chat streams, a one-vehicle scrape reaches `done`, and a picture search works.
6. Tick the boxes in [migration.md's progress checklist](migration.md#progress-checklist) as each step finishes.

## After Phase 1 works

- **AgentCore Step 1:** write `services/browser/agentcore.py` and switch the four browser launch sites
  ([migration.md, Step 1](migration.md#scraping-on-agentcore)). Tested and known:
  - Playwright `connect_over_cdp` to AgentCore works. Set a normal Chrome user agent on every context,
    because Honda returns 403 for AgentCore's default one.
  - browser-use 0.13 connects too, but **ignores** `BrowserProfile(user_agent=...)` on a remote browser.
    Set the user agent over DevTools (`Network.setUserAgentOverride`, code in Step 1 item 4).
  - **Not done yet:** applying that override to every new tab the agent opens. Also untested: a full agent
    scrape on AgentCore, cost per scrape, and the concurrent-session quota.
- **Before merging into `production`:** set `LITELLM_API_KEY` in Render's environment, or Render's model calls
  break (`render.yaml` already has the other gateway settings).
- **After `aws_migration` merges into `main`:** remove `refs/heads/aws_migration` from the
  `fcri-benchmarking-github` role's trust policy.
- Phases 2–4 (pictures to S3, database to RDS, retire Render and Supabase) are in migration.md, unchanged.

## Waiting on others

- **OTDI (Cal King / Steve Fisk):** lift the Bedrock block (SCP `p-jdlnfjq9`) and enable Claude Haiku 5.5,
  Sonnet 5.5, Nova Lite/Pro and Nova Web Grounding. Until then, keep `LLM_PROVIDER=litellm`.

## Gotchas

These are the ones that cost time; the full list is in [migration.md, Known gotchas](migration.md#known-gotchas).
- `aws sts` works but Python says "security token is invalid": `.env` has old `AWS_*` key lines, which
  browser-use loads on import. Delete them.
- In Git Bash: set `MSYS_NO_PATHCONV=1`. Also `file:///tmp/x.json` doesn't work with the Windows AWS CLI; write
  temp files in the current folder and use `file://x.json`.
- The GitHub CLI wasn't logged in on Jason's machine, so workflows were started from the website.
