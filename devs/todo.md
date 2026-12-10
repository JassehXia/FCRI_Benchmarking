# Migration to-do (handoff)

Who this is for: the teammate taking over the AWS migration, and their coding agent.

The full steps live in [`migration.md`](migration.md); this file says where we are and what's next, in order.
- Read [`setup.md`](setup.md) first: access, the `saml2aws` login and the agent rules.
- Handing the AWS deployment to Honda's account: [`honda-handover.md`](honda-handover.md).

Last updated: 2026-12-09.
- **Branch:** `aws_migration` (pushed), not merged into `main`.
- **`main`:** has teammates' work that `aws_migration` doesn't (direct Gemini, Google Search, the front page),
  and 25 files changed on both branches.
- **Render** deploys `production`, which is older than both.

## Where we are

The AWS app works end to end at **https://dyiqpvdyt5skt.cloudfront.net**: the dashboard, chat, scrapes, picture
checks and owner quotes. It runs **task definition revision 7**:
- **Models:** Bedrock, Amazon Nova 2 Lite for everything.
- **Web search:** the AgentCore Web Search API.
- **Browser:** AgentCore Browser; the image has no Chromium.
- **Data:** RDS for the database, S3 for pictures.

There is no fallback between providers. Rollbacks:
- **Rev 6:** Nova grounding instead of web search.
- **Rev 4:** Supabase instead of RDS.

**AWS resources** (account `746727375622`, us-east-1). They exist, so ask before re-creating any of them:

| Step | Resource |
|---|---|
| 1.1 | ECR repo `fcri-benchmarking` |
| 1.2 | Secret `fcri-benchmarking/app`: the Supabase keys. It also still holds `LITELLM_API_KEY`, which nothing on AWS reads any more. No AWS keys: the task role replaces them |
| 1.3 | Roles `fcri-benchmarking-exec` and `fcri-benchmarking-task`. The task role's inline policies are listed below the table |
| 1.4 | Security group `sg-0e1b41fdc926acfba`: port 8000, CloudFront only |
| 1.7 | ECS cluster `fcri-benchmarking`, log group `/ecs/fcri-benchmarking`, task definition rev 7 ([`aws/taskdef.json`](aws/taskdef.json)) |
| 1.8 | ECS service `fcri-benchmarking`, 1 task |
| 1.9 | GitHub OIDC role `fcri-benchmarking-github` (trusts `main` and `aws_migration`) |
| 1.10 | CloudFront `E1NXEE5SLJPBYY` → https://dyiqpvdyt5skt.cloudfront.net (`/media/*` from S3) |
| 2.1 | S3 bucket `fcri-benchmarking-media-746727375622` |
| 3.1 | RDS `fcri-benchmarking` (PostgreSQL 17); its password is managed by RDS in Secrets Manager |

The task role `fcri-benchmarking-task` has these inline policies:
- `bedrock`: model calls, plus `bedrock-agentcore:InvokeWebSearch` on `web-search.v1`;
- `agentcore-browser`: the browser sessions;
- `media`: the S3 bucket.

**Deploying:**
1. Run the workflow *Build and Deploy to AWS* on `aws_migration` from GitHub's Actions tab. A push to
   `aws_migration` doesn't trigger it.
2. Its Deploy step is skipped (see Next, item 1), so deploy by hand:
   ```sh
   aws ecs update-service --cluster fcri-benchmarking --service fcri-benchmarking --task-definition fcri-benchmarking:7 --force-new-deployment
   aws ecs wait services-stable --cluster fcri-benchmarking --services fcri-benchmarking
   CF_ID=E1NXEE5SLJPBYY bash devs/aws/point-cloudfront.sh
   ```
3. After changing [`aws/taskdef.json`](aws/taskdef.json), register a new revision first:
   `aws ecs register-task-definition --cli-input-json file://devs/aws/taskdef.json`.

## Next, in order

1. **Automatic deploys.**
   - Set the GitHub repository *variable* (not secret) `CF_ID` = `E1NXEE5SLJPBYY` under *Settings →
     Secrets and variables → Actions → Variables*, so the workflow's Deploy step runs.
   - Optionally, also trigger the workflow on pushes to `aws_migration`.
2. **Browser model.** Nova 2 Lite didn't find a complete trim table in any test run: it runs out of steps, or
   captures the same configurator page over and over.
   - Try Claude Haiku 5.5 for the browser only: `LLM_BROWSER_MODEL=us.anthropic.claude-haiku-5-5` in a new
     task definition revision.
   - First change `services/browser/browser_llm.py`: on Bedrock it forces the tool choice, which Nova needs but
     Claude 5.5 rejects. Skip forcing for `anthropic` model IDs.
   - Re-run the 2027 Chevrolet Equinox with `max_steps` 20 and `retry_discovery` on, and compare with run 303.
3. **Bad test data in RDS.** Run 298 (2027 Kia Sportage) saved a Mexican trim, "X-LINE Terracota", with a price
   of 647,900. Later Kia runs built on it.
   - Delete its rows from RDS: the run's `staging_scrapes` row, and the `fcri_features` rows that point to it.
   - Then re-scrape. RDS only: Supabase is never touched.
4. **Market filter gaps** (`services/agent/browsing.py`, `other_market`):
   - Spanish subdomains (`es.chevrolet.com`) still get through.
   - So do country folders below the first one (`kia.com/content/dam/kwcms/mx/es/...`).
5. **CloudFront's 60-second origin timeout** cuts off long requests. A picture search can take longer; it still
   finishes and saves on the server. Raise the origin read timeout, or make picture search return right away
   and poll.
6. **Access.** The site has no login, and anyone with the URL can start paid scrapes. See
   [migration.md, Later: restricting access](migration.md#later-restricting-access).
7. **Verify pictures on AWS** (migration.md 1.11 and 2.5): a new picture search should land in S3.
8. **Merge `aws_migration` into `main`.** Decide first what happens to `main`'s direct-Gemini and Google Search
   code. After the merge, remove `refs/heads/aws_migration` from the `fcri-benchmarking-github` role's trust
   policy.
9. **Phase 4: retire Render and Supabase** (migration.md 3.4 and Phase 4).
   - RDS and Supabase have separate data since 2026-12-02.
   - Re-copying with `--replace` empties RDS first, which drops the AWS-only test runs.
10. **One Fargate task.** Each deploy has a few minutes of downtime, and in-flight runs are marked failed on
    startup. Keep the desired count at 1 until runs survive restarts.

## Gotchas

These are the ones that cost time; the full list is in [migration.md, Known gotchas](migration.md#known-gotchas).
- The `saml2aws` login lasts 1 hour. Expired-token errors mean `saml2aws login -a fcri` again.
- `aws sts` works but Python says "security token is invalid": `.env` has old `AWS_*` key lines, which
  browser-use loads on import. Delete them.
- In Git Bash:
  - set `MSYS_NO_PATHCONV=1`;
  - `file:///tmp/x.json` doesn't work with the Windows AWS CLI; write temp files in the current folder and use
    `file://x.json`.
- From AWS addresses, most review sites answer sitemap requests with 403, so web search does the real page
  finding there.
- **A repeat scrape of the same vehicle skips the browser** if the last attempt found no new trims. Set
  `retry_discovery` to browse again.
- The GitHub CLI isn't logged in on Jason's machine, so workflows are started from the website.
