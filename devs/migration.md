# Migrating FCRI Benchmarking to AWS

This plan moves the app from Render and Supabase to our own AWS account in four phases. After every phase
the app still works. Render keeps running until the last phase, so we can always switch back.

|             |                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AWS account | `746727375622` ("FCRI Benchmarking Data Purpose"), a standard account without Innovation Sandbox restrictions                                                                                                                                                                                                                                                                                                                                                               |
| Region      | `us-east-1` for everything. The console may open in Ohio (us-east-2): switch it to N. Virginia.                                                                                                                                                                                                                                                                                                                                                                             |
| Sign-in     | OSU Shibboleth (go.osu.edu/awsconsole), role `CIO-developer`                                                                                                                                                                                                                                                                                                                                                                                                                |
| Status      | **Phases 1–3 live; models on Bedrock, web search on AgentCore (task definition rev 7, 2026-12-08).** OTDI lifted the Bedrock block (SCP `p-jdlnfjq9`) in December 2026. The AWS deployment calls Bedrock (Amazon Nova 2 Lite) and the AgentCore Web Search API through its task role; Render and local dev keep the OSU LiteLLM gateway by default. See [LLM provider](#llm-provider). Open items: [`todo.md`](todo.md). Update the checklist at the bottom as you go. |

## Contents

- [What runs today](#what-runs-today)
- [Target architecture](#target-architecture)
- [Phase 0: Access and account checks](#phase-0-access-and-account-checks)
- [LLM provider](#llm-provider)
- [Scraping on AgentCore](#scraping-on-agentcore)
- [Phase 1: Run the container on ECS Fargate](#phase-1-run-the-container-on-ecs-fargate)
- [Phase 2: Pictures to S3](#phase-2-pictures-to-s3)
- [Phase 3: Database to RDS](#phase-3-database-to-rds)
- [Phase 4: Cut over and clean up](#phase-4-cut-over-and-clean-up)
- [Later: restricting access](#later-restricting-access)
- [Operating the app](#operating-the-app)
- [Known gotchas](#known-gotchas)
- [Rough monthly cost](#rough-monthly-cost)
- [Progress checklist](#progress-checklist)

---

## What runs today

| Piece                                                                                                                        | Where                                                                     | Code                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| FastAPI API, which also serves the built React dashboard at `/`                                                            | One Docker container on Render (`render.yaml`)                          | `main.py`, `Dockerfile`                                                  |
| Scrape runs: Playwright + browser-use, minutes each                                                                          | Background threads **inside the web process**                       | `routers/agent.py` (`run_collection`)                                    |
| Dashboard chat                                                                                                               | Server-sent events (SSE) stream                                           | `routers/chat.py`                                                          |
| Database: `fcri_features`, `2025_data`, `staging_scrapes`, `chat_messages`, `vehicle_verbatims`, `feature_media` | Supabase Postgres, accessed through `supabase-py` (about 30 call sites) | `db.py`, `routers/*`, `services/agent/*`, `services/media/finder.py` |
| Pictures                                                                                                                     | Supabase Storage, public bucket `vehicle-media`                         | `services/storage/storage.py`                                              |
| LLM calls                                                                                                                    | OSU LiteLLM gateway (Render, local); Bedrock on AWS | `services/llm/client.py`                                                   |
| Docker image build                                                                                                           | GitHub Actions to Docker Hub (`jassehxia/fcri-benchmarking`)            | `.github/workflows/docker-publish.yml`                                     |

**Why this matters for the design:**

- **Run exactly one task.** On startup the app marks every `queued` or `processing` run as failed
  (`fail_interrupted_runs`). A second copy of the app would mark the first copy's live runs as failed.
- **Use Fargate, not App Runner.** Scrapes keep running after the HTTP request returns, and App Runner throttles
  the CPU between requests, which would stall them.
- **Chat streams for a long time.** CDN timeouts must allow it.

## Target architecture

```
Browser ──HTTPS──> CloudFront (xxxx.cloudfront.net)
                     ├── /*        ──HTTP:8000──> ECS Fargate task (1 copy, public IP, no load balancer)
                     │                                  ├── Bedrock (IAM task role, no keys)
                     │                                  ├── Secrets Manager (DB / Supabase secrets)
                     │                                  ├── Supabase Postgres  → RDS Postgres  (Phase 3)
                     │                                  └── Supabase Storage   → S3            (Phase 2)
                     └── /media/*  ──────────> S3 bucket (private, CloudFront-only)  (Phase 2)

GitHub Actions ──OIDC role──> ECR (image) ──> ECS deploy
CloudWatch Logs <── container stdout
```

**Choices, and why:**

- **Default VPC, public subnets, no NAT gateway.** The task gets a public IP so it can reach websites and
  Bedrock. A NAT gateway would cost about $35/month for nothing extra. The task's security group only
  accepts traffic from CloudFront.
- **No load balancer (for now).** With one task it would only add about $20/month. The catch: the task's
  public address changes on every deploy, so after each deploy `devs/aws/point-cloudfront.sh` points
  CloudFront at the new task (the deploy workflow runs it). The site is down for a few minutes per deploy
  while CloudFront updates. Add an ALB if that downtime starts to matter, or for Cognito login.
- **CloudFront in front.** It gives us free HTTPS on a `*.cloudfront.net` address without buying a domain
  or setting up a certificate. It also serves pictures from S3 in Phase 2.
- **No AWS keys in the app.** The ECS task role grants Bedrock (and later S3) access. The app's
  `credentials_available()` uses boto3's normal credential chain, so it picks up the role automatically.
- **Simple setup.** Every step below is an AWS CLI command or a console click, and there is no
  Terraform or CDK. Resource names all start with `fcri-benchmarking`, so they are easy to find.

---

## Phase 0: Access and account checks

### 0.1 Log the AWS CLI in through OSU

OSU uses Shibboleth SAML, not AWS IAM Identity Center, so `aws configure sso` **does not work**.
OSU's supported tool is `saml2aws` (see OSU IT's page,
[Using your name.# credentials with AWS CLI](https://it.osu.edu/ohio-state-amazon-web-services/using-your-name-credentials-with-aws-command-line-interface)).

1. Install the AWS CLI v2 (Windows: `winget install Amazon.AWSCLI`; Mac: `brew install awscli`).
2. Install `saml2aws`:

   - Windows: download the `windows_amd64` zip from
     [Versent/saml2aws releases](https://github.com/Versent/saml2aws/releases), unzip `saml2aws.exe` into a
     folder on your PATH, and restart the terminal.
   - Mac: `brew install saml2aws`.
3. Configure it once. Replace `name.#` with your OSU username:

   ```bash
   saml2aws configure \
     --idp-account=fcri \
     --idp-provider=ShibbolethECP \
     --mfa=push \
     --url=https://webauth.service.ohio-state.edu/idp/profile/SAML2/SOAP/ECP \
     --username=name.# \
     --profile=fcri \
     --session-duration=3600 \
     --skip-prompt
   ```
4. Log in. Enter your password, approve the Duo push, and pick the `746727375622` / `CIO-developer` role if
   asked:

   ```bash
   saml2aws login -a fcri
   aws sts get-caller-identity --profile fcri     # should show account 746727375622
   ```

Sessions last **1 hour**. When commands start failing with `ExpiredToken`, run `saml2aws login -a fcri` again.

If `saml2aws` fails, use **CloudShell** instead: it's the terminal icon at the bottom left of the AWS console,
and it is already logged in. Every command in this doc works there too. For help, contact OTDI at 614-688-4357
or OTDI@osu.edu.

### 0.2 Shell variables used by every command below

Run these in **Git Bash** (Windows) or any bash/zsh shell, in every new terminal:

```bash
export AWS_PROFILE=fcri AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1
export MSYS_NO_PATHCONV=1          # Git Bash only: stops it rewriting "/ecs/..." into C:/Program Files/...
ACCOUNT=746727375622
APP=fcri-benchmarking
```

In CloudShell, skip `AWS_PROFILE` and `MSYS_NO_PATHCONV`.

### 0.3 Check what our role is allowed to do

The `CIO-developer` role must be able to create IAM roles, ECS, ELB, ECR, CloudFront, S3, RDS and Secrets
Manager resources. A quick test:

```bash
aws iam list-roles --max-items 1 >/dev/null && echo "IAM read ok"
aws iam create-role --role-name $APP-permcheck \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ecs-tasks.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  && aws iam delete-role --role-name $APP-permcheck && echo "IAM create ok"
```

If `create-role` is denied, stop here and ask Cal King or Steve Fisk (OTDI) to either grant IAM role
creation, or create the three roles in [1.3](#13-iam-roles) and [1.9](#19-github-actions-deploy-role-oidc)
for us. Send them the JSON from those sections.

**Results of the access check (2026-12-02, us-east-1, `CIO-developer`, read-only list calls):**

| Status                                      | Services                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Blocked by org SCP `p-jdlnfjq9` (lifted by 2026-12-07)** | Bedrock: every action tried, including model calls (Claude Haiku/Sonnet 5.5, Nova Lite/Pro, Kimi, DeepSeek), listing models/profiles/guardrails, and Bedrock Agents/Knowledge Bases                                                                                                                                |
| Allowed                                     | ECS, ECR, App Runner, EC2/VPC, ELB, RDS, S3, CloudFront, Secrets Manager, SSM, IAM (including creating roles), CloudWatch Logs/metrics, Lambda, Cognito, ACM, Route 53, WAF, CodeBuild, SQS, Cost Explorer, KMS, Textract, Kendra, **Bedrock AgentCore** (`bedrock-agentcore-control`, a separate service) |

These were list and read calls only, so a `create-*` call can still be denied. The first real create in each
phase is the real test.

### 0.4 Model access

Bedrock works in this account since early December 2026: Converse calls to `us.amazon.nova-micro-v1:0`,
`us.amazon.nova-2-lite-v1:0` (with web grounding) and `us.anthropic.claude-haiku-5-5` answered on 2026-12-07.
See [LLM provider](#llm-provider) for which provider runs where.

**Local development** uses the LiteLLM gateway by default (`LITELLM_API_KEY` in `.env`). To try Bedrock locally,
set `LLM_PROVIDER=bedrock` and run `saml2aws login -a fcri` with `AWS_PROFILE=fcri` set in your shell. Keep `AWS_*`
key lines out of `.env`.

---

## LLM provider

`LLM_PROVIDER` picks one backend. There is no fallback between them: if the chosen one fails, the call fails.

| Where | `LLM_PROVIDER` | Models | Credentials |
|---|---|---|---|
| AWS deployment | `bedrock` | Amazon Nova 2 Lite (`us.amazon.nova-2-lite-v1:0`) for every job, for now | the task role (`bedrock` policy) |
| Render, local dev | `litellm` (default) | `gemini-3-flash-preview` through the OSU LiteLLM gateway | `LITELLM_API_KEY` |

- `services/llm/client.py` builds Bedrock Converse requests. With `bedrock` they go to boto3's
  `bedrock-runtime` client; with `litellm`, `services/llm/gateway.py` turns them into OpenAI chat requests and
  turns the replies back. Extraction, dashboard chat (streaming), picture checks and the browser agent all go
  through it.
- The browser agent (`services/browser/browser_llm.py`) gets its client from `client.py` too: browser-use's own
  Bedrock client only reads access keys from env vars, which a task role doesn't set. On Bedrock it forces the
  structured-output tool.
- **Page search:** on Bedrock, the **AgentCore Web Search API** (`bedrock-agentcore` `invoke_web_search`, tool
  `web-search.v1`, $0.007 a query, tracked as cost, not as a model call), plus sitemaps; elsewhere sitemaps only.
  Used for: reconnaissance, the manufacturer's pages, missing fields (one query per field, up to 4), the model
  start page, the picture finder (model page, manual, photos) and owner quotes. Results come back with
  `country=US` and a domain filter, but other markets' folders still appear (`kia.com/mx/`), so `other_market`
  drops any first folder that names another country. A failed search stops the run (no silent skip). Many sites
  return 403 for sitemaps from AWS addresses, so on AWS the search does the real work. The task role allows
  `bedrock-agentcore:InvokeWebSearch` on `arn:aws:bedrock-agentcore:us-east-1:aws:tool/web-search.v1`.
- Models (override with the env vars; the task definition sets them explicitly):

  | Env var | Bedrock | LiteLLM gateway |
  |---|---|---|
  | `LLM_BROWSER_MODEL` | `us.amazon.nova-2-lite-v1:0` | `gemini-3-flash-preview` |
  | `LLM_EXTRACTION_MODEL` (and chat, unless `LLM_CHAT_MODEL`) | `us.amazon.nova-2-lite-v1:0` | `gemini-3-flash-preview` |
  | `LLM_VISION_MODEL` | `us.amazon.nova-2-lite-v1:0` | `gemini-3-flash-preview` |

  Claude models also answer on Bedrock (e.g. `us.anthropic.claude-haiku-5-5`, `us.anthropic.claude-sonnet-5-5`);
  switching is an env-var change.

> **Resolved: the OSU LiteLLM gateway is private.** `litellm.cloud.osu.edu` resolves to `172.17.49.16`, reachable
> only on the OSU network or VPN, so from AWS every gateway call timed out (`httpcore.ConnectTimeout`, run 296;
> public DNS returns the same address). The AWS deployment therefore uses Bedrock and has no gateway settings.

**AgentCore:** our role can use Bedrock AgentCore (Browser, Code Interpreter, Runtime, Gateway, Memory,
Identity), and a managed browser session started and stopped successfully. AgentCore is a separate service from
Bedrock models.

---

## Scraping on AgentCore

**Goal:** stop running our own Chromium (Playwright's browser install, and browser-use launching it) and do
all scraping and agent browsing on **AWS Bedrock AgentCore** instead.

**Is it possible? Yes, tested 2026-12-02** from account 746727375622 (`CIO-developer`, us-east-1):

| Test | Result |
|---|---|
| Start and stop a managed browser session (`aws.browser.v1`) | Works; a session is ready in ~2 s |
| Playwright connects to it over CDP (`connect_over_cdp` with AgentCore's signed headers) | Works |
| toyota.com, kia.com, hyundaiusa.com load | 200, full pages (Toyota: 1.1 MB of HTML) |
| automobiles.honda.com loads with AgentCore's **default** user agent | **403 Access Denied**: the default user agent contains `Amazon-Bedrock-AgentCore` |
| automobiles.honda.com and honda.com with a normal Chrome user agent set on the context | 200 |
| browser-use 0.13 attached to an AgentCore browser (`BrowserProfile(cdp_url=..., headers=...)`) | Connects and navigates. `BrowserProfile(user_agent=...)` is **ignored** for a remote browser, so Honda 403s. |
| Same, plus DevTools `Network.setUserAgentOverride` on the tab before navigating | 200, Honda Pilot page loads |

### What AgentCore does and doesn't do

AgentCore **Browser** is a managed, isolated Chromium in AWS. You start a session and get a WebSocket
(CDP) URL plus signed headers. It also offers a **live view** (watch or take over the browser from the AWS
console), session recording to S3, and **Web Bot Auth** (signed bot identity that some sites honor).

It is a browser, not a scraper. **Something still has to drive it**, meaning choose what to click and read
pages:

- **The Playwright Python library** stays as the client for our step-by-step capture code (expanding
  sections, reading tables, icon-font cells, styled selects). It only *connects* to AgentCore, so the
  Chromium download, `playwright install --with-deps` and the browser's OS packages all go away. Rewriting
  that code against raw CDP would gain nothing.
- **The browsing agent** (today browser-use, in `services/agent/browsing.py`) either attaches to the
  AgentCore browser (step 1) or is replaced by an agent built for AgentCore (step 2).

### Step 1: Browser on AgentCore (small change, do first)

**Built 2026-12-02** (in `services/browser/runtime.py`, no new dependency): `agentcore_session()` starts a
session with boto3 and signs the websocket itself (SigV4, the same thing the AgentCore SDK does);
`launch_chromium()` gives the three Playwright sites a local or AgentCore browser; `set_user_agent()` hooks
browser-use's `NavigationStartedEvent`/`TabCreatedEvent`, so every navigation and new tab gets the Chrome user
agent. All of it is off unless `BROWSER_BACKEND=agentcore`. Live-tested without model calls: page capture and
picture search on Honda, and a browser-use second tab (Honda loads, Chrome user agent); no session left open.
The plan below is kept for reference; items 1-2 were done differently.

Replace the four places that launch a local Chromium with one helper.

| Launch site | What it does |
|---|---|
| `services/agent/browsing.py` (`async_playwright` ~line 125) | Deterministic page capture |
| `services/agent/browsing.py` `run_agent` (`BrowserSession`) | The browser-use agent |
| `services/agent/verbatims.py` ~line 160 | Owner-feedback page capture |
| `services/media/finder.py` ~line 368 | Feature-picture search |

1. Add `bedrock-agentcore` to `requirements.txt`.
2. New `services/browser/agentcore.py` with:
   - `remote_browser()`, an async context manager: `browser_session(region())` → `generate_ws_headers()` →
     `playwright.chromium.connect_over_cdp(ws_url, headers=headers)` → `browser.new_context(user_agent=<normal Chrome UA>,
     locale=..., extra_http_headers={"Accept-Language": ...})`. It stops the session on exit, **including on
     errors**, because a session left open keeps billing until it times out.
   - `browser_use_profile()`, which returns a `BrowserProfile(cdp_url=ws_url, headers=headers,
     user_agent=<same UA>, ...)` for `run_agent`.
3. `BROWSER_BACKEND=agentcore` (default on AWS) or `local` (laptops without AWS access, and the unit tests).
   `services/browser/runtime.py` keeps the local path.
4. **Set the user agent on every context.** Without it Honda returns 403 (see the test table). Playwright:
   `new_context(user_agent=...)`. browser-use ignores `BrowserProfile(user_agent=...)` on a remote browser, so
   after `session.start()` send it over DevTools, and again for every tab the agent opens:

   ```python
   cdp = await session.get_or_create_cdp_session()
   await cdp.cdp_client.send.Network.setUserAgentOverride(params={'userAgent': UA}, session_id=cdp.session_id)
   ```
5. Task role ([1.3](#13-iam-roles)) gets:

   ```json
   {"Effect":"Allow",
    "Action":["bedrock-agentcore:StartBrowserSession","bedrock-agentcore:StopBrowserSession",
              "bedrock-agentcore:GetBrowserSession","bedrock-agentcore:ListBrowserSessions",
              "bedrock-agentcore:ConnectBrowserAutomationStream","bedrock-agentcore:ConnectBrowserLiveViewStream",
              "bedrock-agentcore:UpdateBrowserStream"],
    "Resource":"arn:aws:bedrock-agentcore:us-east-1:aws:browser/aws.browser.v1"}
   ```

6. `Dockerfile`: the Chromium install runs only when the build argument `INSTALL_CHROMIUM` is `true` (the default,
   for Render). The ECR build in the GitHub workflow passes `INSTALL_CHROMIUM=false`. The `playwright` pip package stays.
7. Verify on Fargate: one full scrape of a Honda and a Toyota model gives the same rows as a local-browser
   run, and the AgentCore console shows the sessions closing at the end.

**What changes for the rest of the plan:**
- The image loses Chromium and its OS packages. PyTorch and YOLO still make it large.
- Fargate needs less memory. Try 1 vCPU / 4 GB in [1.7](#17-cluster-logs-and-task-definition) after measuring.
- Pages now load from AWS addresses, the same as they would from Fargate. Sites that block cloud IPs block
  both.

### Step 2: Agent on AgentCore Runtime (bigger, after step 1 works)

Move the browsing agent out of the web app:

- **AgentCore Runtime** hosts the scrape agent in its own container. The API starts a run with
  `InvokeAgentRuntime` and keeps polling `staging_scrapes` exactly as today.
- Write the agent with **Strands Agents** (AWS's agent framework, which has a built-in AgentCore Browser
  tool). Port our custom browser actions (`capture_page`, `interact_selector`, `record_inventory`, and the
  verbatim collector) as Strands tools that reuse the Playwright capture code from step 1. This replaces
  browser-use.
- Models: Strands can call the LiteLLM gateway, so this step does not wait for Bedrock.

**Why it's worth it:** scrapes stop running inside the web process. The API can then run more than one task,
and a deploy no longer kills a running scrape (both are listed under [Known gotchas](#known-gotchas)).

**Cost of it:**
- A rewrite of `run_agent` and its tools (`services/agent/browsing.py`, `selectors.py`), plus new tests.
- A second image to build and deploy.
- An execution role for the runtime.

Check the Runtime docs for the container requirements before building; they include a required CPU
architecture. Creating a Runtime has not been tested in this account yet.

### Open questions and costs

- **Cost:** AgentCore Browser bills per second for each session's CPU and memory, and Runtime the same way.
  Check current AWS pricing, and watch for leaked sessions in *Cost Explorer → Service = Bedrock AgentCore*.
- **Quotas:** check the concurrent browser session limit in *Service Quotas → Bedrock AgentCore* before
  running batch collection (`scripts/collect_batch.py`).
- **Nova Act** (AWS's browser-agent model) is another way to drive AgentCore Browser. It is a separate
  service and hasn't been checked against the org policy.

---

## Phase 1: Run the container on ECS Fargate

At the end of Phase 1, `https://<id>.cloudfront.net` serves the full app from AWS, still using Supabase for
data and pictures.

### 1.1 ECR repository

```bash
aws ecr create-repository --repository-name $APP --image-scanning-configuration scanOnPush=true
# Keep the last 10 images only (each is ~3-4 GB)
aws ecr put-lifecycle-policy --repository-name $APP --lifecycle-policy-text \
  '{"rules":[{"rulePriority":1,"selection":{"tagStatus":"any","countType":"imageCountMoreThan","countNumber":10},"action":{"type":"expire"}}]}'
```

### 1.2 Secrets

Phase 1 still talks to Supabase, so its keys go into Secrets Manager. **Don't** type secrets on the command
line (they end up in shell history). Put them in a file and delete the file afterwards:

```bash
cat > /tmp/app-secret.json <<'EOF'
{
  "SUPABASE_URL": "https://<ref>.supabase.co",
  "SUPABASE_SECRET_KEY": "<service role / secret key>",
  "SUPABASE_PUBLISHABLE_KEY": "<publishable key>",
  "SUPABASE_JWKS_URL": "https://<ref>.supabase.co/auth/v1/.well-known/jwks.json"
}
EOF
# edit the file with the real values (copy them from Render → Environment), then:
SECRET_ARN=$(aws secretsmanager create-secret --name $APP/app \
  --secret-string file:///tmp/app-secret.json --query ARN --output text)
rm /tmp/app-secret.json
echo $SECRET_ARN
```

**No** `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` or `AWS_SESSION_TOKEN` goes into this secret. The task
role replaces them.

### 1.3 IAM roles

Two roles: the **execution role** lets ECS pull the image, read the secret and write logs. The
**task role** is what the app itself runs as.

```bash
cat > /tmp/ecs-trust.json <<'EOF'
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ecs-tasks.amazonaws.com"},"Action":"sts:AssumeRole"}]}
EOF

# Execution role
aws iam create-role --role-name $APP-exec --assume-role-policy-document file:///tmp/ecs-trust.json
aws iam attach-role-policy --role-name $APP-exec \
  --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy
aws iam put-role-policy --role-name $APP-exec --policy-name read-app-secret --policy-document "{
  \"Version\":\"2012-10-17\",
  \"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"secretsmanager:GetSecretValue\",\"Resource\":\"$SECRET_ARN\"}]}"

# Task role (what the app can do)
aws iam create-role --role-name $APP-task --assume-role-policy-document file:///tmp/ecs-trust.json
aws iam put-role-policy --role-name $APP-task --policy-name bedrock --policy-document '{
  "Version":"2012-10-17",
  "Statement":[
    {"Effect":"Allow","Action":["bedrock:InvokeModel","bedrock:InvokeModelWithResponseStream"],"Resource":"*"},
    {"Effect":"Allow","Action":"bedrock-agentcore:InvokeWebSearch","Resource":"arn:aws:bedrock-agentcore:us-east-1:aws:tool/web-search.v1"}
  ]}'
```

`Resource: "*"` on the Bedrock models is deliberate. The `us.` model IDs are cross-region inference
profiles, which route calls to several regions' foundation models. Listing every ARN breaks whenever we
switch models.

### 1.4 Network: default VPC and security groups

```bash
VPC=$(aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text)
echo $VPC     # if "None": aws ec2 create-default-vpc, then re-run this line
SUBNETS=$(aws ec2 describe-subnets --filters Name=vpc-id,Values=$VPC Name=default-for-az,Values=true \
  --query 'Subnets[].SubnetId' --output text)
CF_PREFIX=$(aws ec2 describe-managed-prefix-lists \
  --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
  --query 'PrefixLists[0].PrefixListId' --output text)

# App: only CloudFront may connect, on port 8000
APP_SG=$(aws ec2 create-security-group --group-name $APP-app --description "Fargate task, CloudFront only" \
  --vpc-id $VPC --query GroupId --output text)
aws ec2 authorize-security-group-ingress --group-id $APP_SG \
  --ip-permissions "IpProtocol=tcp,FromPort=8000,ToPort=8000,PrefixListIds=[{PrefixListId=$CF_PREFIX}]"

echo "VPC=$VPC SUBNETS=\"$SUBNETS\" APP_SG=$APP_SG"   # save these in your notes
```

If `authorize-security-group-ingress` fails with a rules-limit error, the CloudFront prefix list (about 55
entries) is too big for the security group's rule quota. Raise the quota, or allow `0.0.0.0/0` on port 8000
for now and add CloudFront's origin header check later.

### 1.5 (removed: no load balancer)

We skip the ALB for now; see [Target architecture](#target-architecture). CloudFront talks to the task
directly, and `devs/aws/point-cloudfront.sh` keeps it pointed at the current task.

### 1.6 Push the first image to ECR

Neither our laptops nor CloudShell are good places to build the image: it is ~3-4 GB (PyTorch, Chromium,
YOLO weights), and CloudShell has only 1 GB of disk. **Build it in GitHub Actions.** Do
[1.9](#19-github-actions-deploy-role-oidc) now, run the workflow once by hand (*Actions → Build and Push →
Run workflow*), then come back here.

If you do have Docker locally:

```bash
aws ecr get-login-password | docker login --username AWS --password-stdin $ACCOUNT.dkr.ecr.us-east-1.amazonaws.com
docker build --platform linux/amd64 -t $ACCOUNT.dkr.ecr.us-east-1.amazonaws.com/$APP:latest .
docker push $ACCOUNT.dkr.ecr.us-east-1.amazonaws.com/$APP:latest
```

(`--platform linux/amd64` matters on Apple-silicon Macs.)

### 1.7 Cluster, logs, and task definition

```bash
aws iam create-service-linked-role --aws-service-name ecs.amazonaws.com 2>/dev/null   # "already exists" is fine
aws ecs create-cluster --cluster-name $APP
aws logs create-log-group --log-group-name /ecs/$APP
aws logs put-retention-policy --log-group-name /ecs/$APP --retention-in-days 30

cat > /tmp/taskdef.json <<EOF
{
  "family": "$APP",
  "requiresCompatibilities": ["FARGATE"],
  "networkMode": "awsvpc",
  "cpu": "2048",
  "memory": "8192",
  "runtimePlatform": {"cpuArchitecture": "X86_64", "operatingSystemFamily": "LINUX"},
  "executionRoleArn": "arn:aws:iam::$ACCOUNT:role/$APP-exec",
  "taskRoleArn": "arn:aws:iam::$ACCOUNT:role/$APP-task",
  "containerDefinitions": [{
    "name": "app",
    "image": "$ACCOUNT.dkr.ecr.us-east-1.amazonaws.com/$APP:latest",
    "essential": true,
    "portMappings": [{"containerPort": 8000, "protocol": "tcp"}],
    "environment": [
      {"name": "AWS_REGION", "value": "us-east-1"},
      {"name": "LLM_PROVIDER", "value": "bedrock"},
      {"name": "LLM_BROWSER_MODEL", "value": "us.amazon.nova-2-lite-v1:0"},
      {"name": "LLM_EXTRACTION_MODEL", "value": "us.amazon.nova-2-lite-v1:0"},
      {"name": "LLM_VISION_MODEL", "value": "us.amazon.nova-2-lite-v1:0"}
    ],
    "secrets": [
      {"name": "SUPABASE_URL", "valueFrom": "$SECRET_ARN:SUPABASE_URL::"},
      {"name": "SUPABASE_SECRET_KEY", "valueFrom": "$SECRET_ARN:SUPABASE_SECRET_KEY::"},
      {"name": "SUPABASE_PUBLISHABLE_KEY", "valueFrom": "$SECRET_ARN:SUPABASE_PUBLISHABLE_KEY::"},
      {"name": "SUPABASE_JWKS_URL", "valueFrom": "$SECRET_ARN:SUPABASE_JWKS_URL::"}
    ],
    "healthCheck": {
      "command": ["CMD-SHELL", "curl -f http://localhost:8000/health || exit 1"],
      "interval": 30, "timeout": 5, "retries": 3, "startPeriod": 60
    },
    "logConfiguration": {
      "logDriver": "awslogs",
      "options": {"awslogs-group": "/ecs/$APP", "awslogs-region": "us-east-1", "awslogs-stream-prefix": "app"}
    }
  }]
}
EOF
aws ecs register-task-definition --cli-input-json file:///tmp/taskdef.json
```

**Sizing:** 2 vCPU and 8 GB fits one scrape (Chromium plus YOLO) alongside the API. If CloudWatch shows
memory above 80% during scrapes, go to `"cpu": "4096", "memory": "16384"`.

Copy the final `taskdef.json` into `devs/aws/taskdef.json` (with real ARNs, which aren't secret) so the
team has it in git.

### 1.8 ECS service

```bash
aws ecs create-service --cluster $APP --service-name $APP \
  --task-definition $APP --desired-count 1 --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[${SUBNETS// /,}],securityGroups=[$APP_SG],assignPublicIp=ENABLED}" \
  --deployment-configuration "maximumPercent=100,minimumHealthyPercent=0,deploymentCircuitBreaker={enable=true,rollback=true}"

aws ecs wait services-stable --cluster $APP --services $APP && echo "running"
# Health is checked by the container healthCheck in the task definition (no load balancer).
# The security group only lets CloudFront in, so test /health through CloudFront after 1.10.
```

`maximumPercent=100, minimumHealthyPercent=0` means a deploy **stops the old task before starting the new
one**, so two copies never run at once (see [What runs today](#what-runs-today)). The cost is about 1-2
minutes of downtime per deploy.

### 1.9 GitHub Actions deploy role (OIDC)

This lets the existing workflow push to ECR and redeploy without any stored AWS keys.

```bash
# One-time: trust GitHub's OIDC issuer (an "EntityAlreadyExists" error is fine)
aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com --thumbprint-list 6938fd4d98bab03faadb97b34396831e3780aea1

aws iam create-role --role-name $APP-github --assume-role-policy-document "{
  \"Version\":\"2012-10-17\",
  \"Statement\":[{\"Effect\":\"Allow\",
    \"Principal\":{\"Federated\":\"arn:aws:iam::$ACCOUNT:oidc-provider/token.actions.githubusercontent.com\"},
    \"Action\":\"sts:AssumeRoleWithWebIdentity\",
    \"Condition\":{
      \"StringEquals\":{\"token.actions.githubusercontent.com:aud\":\"sts.amazonaws.com\",
        \"token.actions.githubusercontent.com:sub\":[
        \"repo:JassehXia@232271709/FCRI_Benchmarking@1374549582:ref:refs/heads/main\",
        \"repo:JassehXia@232271709/FCRI_Benchmarking@1374549582:ref:refs/heads/aws_migration\"]}}}]}"
# GitHub puts the owner and repo IDs in the token subject (owner@id/repo@id). Without them, AWS answers
# "Not authorized to perform sts:AssumeRoleWithWebIdentity". CloudTrail's failed event shows the exact subject.
# aws_migration is allowed while the migration is built; drop it once that branch is merged.

aws iam put-role-policy --role-name $APP-github --policy-name deploy --policy-document "{
  \"Version\":\"2012-10-17\",
  \"Statement\":[
    {\"Effect\":\"Allow\",\"Action\":\"ecr:GetAuthorizationToken\",\"Resource\":\"*\"},
    {\"Effect\":\"Allow\",\"Action\":[\"ecr:BatchCheckLayerAvailability\",\"ecr:InitiateLayerUpload\",\"ecr:UploadLayerPart\",\"ecr:CompleteLayerUpload\",\"ecr:PutImage\",\"ecr:BatchGetImage\",\"ecr:GetDownloadUrlForLayer\"],
     \"Resource\":\"arn:aws:ecr:us-east-1:$ACCOUNT:repository/$APP\"},
    {\"Effect\":\"Allow\",\"Action\":[\"ecs:UpdateService\",\"ecs:DescribeServices\"],\"Resource\":\"arn:aws:ecs:us-east-1:$ACCOUNT:service/$APP/$APP\"},
    {\"Effect\":\"Allow\",\"Action\":[\"ecs:ListTasks\",\"ecs:DescribeTasks\",\"ec2:DescribeNetworkInterfaces\"],\"Resource\":\"*\"},
    {\"Effect\":\"Allow\",\"Action\":[\"cloudfront:GetDistributionConfig\",\"cloudfront:UpdateDistribution\"],\"Resource\":\"arn:aws:cloudfront::$ACCOUNT:distribution/*\"}]}"
```

The last two statements let the workflow run `point-cloudfront.sh` after a deploy.

Then change `.github/workflows/docker-publish.yml`: keep the disk-cleanup, checkout and Buildx steps,
and replace the Docker Hub login and push steps with:

```yaml
permissions:
  id-token: write   # OIDC
  contents: read

# ...inside steps, after "Set up Docker Buildx":
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::746727375622:role/fcri-benchmarking-github
          aws-region: us-east-1

      - id: ecr
        uses: aws-actions/amazon-ecr-login@v2

      - uses: docker/build-push-action@v5
        with:
          context: .
          push: true
          tags: |
            ${{ steps.ecr.outputs.registry }}/fcri-benchmarking:latest
            ${{ steps.ecr.outputs.registry }}/fcri-benchmarking:${{ github.sha }}
          cache-from: type=gha
          cache-to: type=gha,mode=max

      - name: Deploy
        # skipped on the very first run, before the ECS service and CloudFront exist (CF_ID unset)
        if: vars.CF_ID != ''
        env:
          CF_ID: ${{ vars.CF_ID }}
        run: |
          aws ecs update-service --cluster fcri-benchmarking --service fcri-benchmarking --force-new-deployment
          aws ecs wait services-stable --cluster fcri-benchmarking --services fcri-benchmarking
          bash devs/aws/point-cloudfront.sh
```

After 1.10, save the distribution id as a GitHub repository variable: *Settings → Secrets and variables →
Actions → Variables → `CF_ID`*.

Keep the Docker Hub steps too if Render still pulls from Docker Hub. (Render currently builds from the
`production` branch itself, so it probably doesn't.)

### 1.10 CloudFront (console; it's easier than the CLI here)

*CloudFront → Create distribution:*

| Setting                | Value                                                                         |
| ---------------------- | ----------------------------------------------------------------------------- |
| Origin domain          | the task's public DNS name: run the `TASK`/`ENI`/`HOST` lines of `devs/aws/point-cloudfront.sh` and use `$HOST` (`ec2-...compute-1.amazonaws.com`) |
| Protocol               | **HTTP only**, HTTP port **8000**                                       |
| Origin read timeout    | **60** (the max without a quota increase; see [gotchas](#known-gotchas)) |
| Viewer protocol policy | Redirect HTTP to HTTPS                                                        |
| Allowed HTTP methods   | GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE                                  |
| Cache policy           | **CachingDisabled**                                                     |
| Origin request policy  | **AllViewerExceptHostHeader**                                           |
| WAF                    | Do not enable (for now)                                                       |
| Price class            | North America and Europe                                                      |

Wait until the status is *Deployed* (about 5 minutes), then:

```bash
CF=<the dxxxx.cloudfront.net domain>
curl -s https://$CF/health
```

Save the distribution id (`E...`) as the `CF_ID` GitHub variable (see 1.9). After any manual redeploy, run
`CF_ID=E... bash devs/aws/point-cloudfront.sh`.

### 1.11 Verify Phase 1

- [x] `https://$CF/` loads the dashboard, and the Features data matches Render.
- [x] Chat answers and streams without cutting off.
- [x] Start a short scrape (one vehicle, one year) and watch it finish:
  `aws logs tail /ecs/$APP --follow` (2026-12-08: runs 297–303 finish, `partial` because of data gaps, not errors)
- [ ] A feature-picture search finds and shows an image (still on Supabase Storage).
- [x] The task logs show model calls going to Bedrock, with no `AccessDenied` errors.
- [ ] Share the CloudFront URL with the team. Render stays up as the fallback.

---

## Phase 2: Pictures to S3

At the end of Phase 2, new pictures from the AWS app go to S3, CloudFront serves them at `https://$CF/media/...`,
and old pictures have a copy in S3.

**Rule: nothing in Supabase is changed or deleted.** Render keeps running on the same Supabase database and
storage as a fallback. Old picture links in the database keep pointing at Supabase Storage and keep working
on both Render and AWS. New pictures uploaded by the AWS app get CloudFront links, which Render can show too.
Links are rewritten only in Phase 3, in the RDS copy of the data.

Done 2026-12-02: bucket `fcri-benchmarking-media-746727375622`, OAC `E3HY5O7358BUU4`, 48 pictures copied.

### 2.1 Bucket

```bash
BUCKET=$APP-media-$ACCOUNT
aws s3api create-bucket --bucket $BUCKET          # us-east-1 needs no LocationConstraint
aws s3api put-public-access-block --bucket $BUCKET   --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

aws iam put-role-policy --role-name $APP-task --policy-name media --policy-document "{
  \"Version\":\"2012-10-17\",
  \"Statement\":[{\"Effect\":\"Allow\",\"Action\":[\"s3:PutObject\",\"s3:GetObject\"],\"Resource\":\"arn:aws:s3:::$BUCKET/media/*\"}]}"
```

### 2.2 Serve it through CloudFront

```bash
OAC=$(aws cloudfront create-origin-access-control --origin-access-control-config   "Name=$BUCKET,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3"   --query OriginAccessControl.Id --output text)
# Only our distribution may read the bucket
aws s3api put-bucket-policy --bucket $BUCKET --policy "{\"Version\":\"2012-10-17\",\"Statement\":[{
  \"Effect\":\"Allow\",\"Principal\":{\"Service\":\"cloudfront.amazonaws.com\"},\"Action\":\"s3:GetObject\",
  \"Resource\":\"arn:aws:s3:::$BUCKET/media/*\",
  \"Condition\":{\"StringEquals\":{\"AWS:SourceArn\":\"arn:aws:cloudfront::$ACCOUNT:distribution/$CF_ID\"}}}]}"
```

Then add to the distribution (we did it by editing `get-distribution-config` output and running
`update-distribution`; the console works too):
- an origin `media` → `$BUCKET.s3.us-east-1.amazonaws.com` with the OAC;
- a behavior `/media/*` → origin `media`, redirect to HTTPS, GET/HEAD, cache policy **CachingOptimized**,
  placed before the default `*`.

Keys are `media/<path>`, so `https://$CF/media/<path>` maps to `s3://$BUCKET/media/<path>`.
`point-cloudfront.sh` only touches the port-8000 origin, so it leaves this one alone.

### 2.3 Code change

`services/storage/storage.py` uses S3 **only when `MEDIA_BUCKET` is set**. Otherwise it uses Supabase Storage
exactly as before, so Render and local runs are unchanged. Callers don't change. Test: `tests/test_storage.py`.
The task definition sets `MEDIA_BUCKET=fcri-benchmarking-media-746727375622` and
`MEDIA_BASE_URL=https://<CF domain>` (revision 2).

Local dev stays on Supabase Storage unless a developer sets both variables, and their `saml2aws` role then
needs S3 access.

### 2.4 Copy old pictures (read-only on Supabase)

```bash
AWS_PROFILE=fcri python scripts/copy_media_to_s3.py --dry-run   # count
AWS_PROFILE=fcri python scripts/copy_media_to_s3.py             # copy; skips what's already in S3
```

The script only reads from Supabase. Re-run it before the Phase 4 cutover to pick up pictures Render
uploaded in the meantime. **Don't** rewrite the links in Supabase: that would change what Render shows.
Rewrite them in the RDS copy during Phase 3 (the old Supabase prefix is
`https://<ref>.supabase.co/storage/v1/object/public/vehicle-media/` → `https://<CF>/media/`; check
`feature_media.image_url` and `fcri_features.provenance`).

### 2.5 Verify Phase 2

- [x] A copied picture loads from `https://$CF/media/...` (200, image/jpeg).
- [ ] Old pictures still load in the dashboard (from Supabase Storage) on both AWS and Render.
- [ ] A new picture search uploads to S3 (`aws s3 ls s3://$BUCKET/media/ --recursive | tail`).
- [x] `https://<bucket>.s3.amazonaws.com/media/...` returns **403** (the bucket isn't public).

---

## Phase 3: Database to RDS

**Done 2026-12-02.** The AWS app reads and writes RDS (task definition revision 5). Supabase was only read, and
Render still runs on it, so **AWS and Render now have separate data**. Re-copy before the final cutover (3.4).

| Piece | Value |
|---|---|
| Instance | `fcri-benchmarking`, PostgreSQL 17, `db.t4g.micro`, 20 GB gp3, encrypted, 7-day backups, deletion protection |
| Endpoint | `fcri-benchmarking.co1ouwke89he.us-east-1.rds.amazonaws.com`, database `fcri`, user `fcri_admin` |
| Password | Managed by RDS in Secrets Manager (`rds!db-c70233da-...`), rotated by AWS; the task reads key `password` |
| Network | Private. Security group `sg-0e58d0c141a2b347e` allows 5432 only from the app's group `sg-0e1b41fdc926acfba` |

### 3.1 Create the database

```bash
DB_SG=$(aws ec2 create-security-group --group-name $APP-db --description "RDS, app tasks only"   --vpc-id $VPC --query GroupId --output text)
aws ec2 authorize-security-group-ingress --group-id $DB_SG --protocol tcp --port 5432 --source-group $APP_SG
aws rds create-db-instance --db-instance-identifier $APP --engine postgres --engine-version 17   --db-instance-class db.t4g.micro --allocated-storage 20 --storage-type gp3   --master-username fcri_admin --manage-master-user-password --db-name fcri   --vpc-security-group-ids $DB_SG --no-publicly-accessible --backup-retention-period 7   --deletion-protection --storage-encrypted
```

Then allow the execution role to read the RDS secret (`read-app-secret` policy lists both secrets).

### 3.2 Code: one adapter, no call-site changes

`db_postgres.py` runs the existing supabase-py query-builder calls (`table/select/eq/ilike/in_/is_/not_/order/
limit/range/insert/upsert/update/delete/rpc`) as parameterized SQL and returns PostgREST-style rows. `db.py` uses
it only when `DB_HOST` is set, so Render and laptops keep Supabase. Tests: `tests/test_db_postgres.py`. A new
query-builder method in the code needs adding there too (it raises `AttributeError` otherwise).

### 3.3 Copy the data (read-only on Supabase, no database password)

Nobody had the Supabase database password, so `scripts/copy_db_to_rds.py` copies through the **REST API** with
the service key: tables from the API's schema, `migrations/*.sql` (functions, triggers, the fcri unique key),
the constraints declared inline in those migrations, then all rows and id sequences, and prints a count check.

It runs inside AWS (RDS is private) as a one-off task of `devs/aws/taskdef-tools.json`
(family `fcri-benchmarking-tools`: same image, RDS settings, Supabase URL and key):

```bash
aws ecs run-task --cluster $APP --task-definition fcri-benchmarking-tools --launch-type FARGATE   --network-configuration "awsvpcConfiguration={subnets=[<one subnet>],securityGroups=[$APP_SG],assignPublicIp=ENABLED}"   --overrides '{"containerOverrides":[{"name":"app","command":["python","-m","scripts.copy_db_to_rds","--replace"]}]}'
aws logs tail /ecs/$APP --since 10m      # look for "copied N, Supabase N, RDS N" per table
```

Without `--replace` it refuses to touch tables that already have rows. Result on 2026-12-02: fcri_features 168,
2025_data 710, feature_media 62, staging_scrapes 87, chat_messages 139, vehicle_verbatims 0, all matching.

### 3.4 Final cutover (later)

1. Freeze: no scrapes or manual edits on Render.
2. Re-run 3.3 with `--replace` (it empties RDS first: anything written only on AWS is lost, so check first).
3. Rewrite Supabase picture links to `https://<CF>/media/` **in RDS** (see 2.4), after re-running
   `scripts/copy_media_to_s3.py`.
4. Point people at the CloudFront URL; Render becomes read-only, then Phase 4.

Rollback: deploy task definition revision 4 (Supabase).

---

## Phase 4: Cut over and clean up

After a week on AWS with no problems:

- [ ] Suspend the Render service. Delete `render.yaml` once you're sure.
- [ ] Remove the Docker Hub steps and secrets from the workflow if they're still there.
- [ ] Remove `SUPABASE_*` from the Secrets Manager secret and the task definition (delete the
  `$APP/app` secret if nothing else is left in it).
- [ ] Take a final Supabase backup, then pause or delete the Supabase project.
- [ ] Update `README.md` and `.env.example`: they describe Render, sandbox keys
  and Supabase.
- [ ] Set an AWS Budget alert: *Billing → Budgets → monthly cost budget*, e.g. $200, with email alerts at 80%.

---

## Later: restricting access

Right now anyone with the URL can use the app, **including starting paid Bedrock scrapes**. Options,
from least to most work:

1. **CloudFront + WAF IP allowlist:** only OSU (and Honda) IP ranges get in. No code changes, but
   VPN or off-campus users get blocked.
2. **Cognito login at a load balancer:** first add an ALB (skipped in Phase 1), with an HTTPS listener,
   which needs a custom domain and an ACM certificate. CloudFront would then forward to `https://` on the ALB.
3. **App-level login:** the app already has `SUPABASE_JWKS_URL` wired for Supabase Auth JWTs. Cognito
   issues compatible JWTs, so the check could point at a Cognito user pool's JWKS instead.

Until then, keep an eye on Bedrock spend (*Cost Explorer → filter Service = Bedrock*).

---

## Operating the app

| Task                         | How                                                                                                                                                                                                                                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deploy new code              | Push to `main`. GitHub Actions builds, pushes to ECR, and forces a new ECS deployment.                                                                                                                                                                                                           |
| Deploy by hand               | `aws ecs update-service --cluster $APP --service $APP --force-new-deployment`, wait for it, then `CF_ID=E... bash devs/aws/point-cloudfront.sh`                                                                                                                                                                                                                    |
| Change an env var            | Edit `devs/aws/taskdef.json`, run `aws ecs register-task-definition --cli-input-json file://devs/aws/taskdef.json`, then `aws ecs update-service --cluster $APP --service $APP --task-definition $APP`                                                                                       |
| Change a secret              | `aws secretsmanager put-secret-value --secret-id $APP/app --secret-string file://...`, then force a new deployment                                                                                                                                                                               |
| Live logs                    | `aws logs tail /ecs/$APP --follow` (or *CloudWatch → Log groups → /ecs/fcri-benchmarking*)                                                                                                                                                                                                   |
| Shell into the container     | Enable once: `aws ecs update-service --cluster $APP --service $APP --enable-execute-command --force-new-deployment` (the task role also needs the `ssmmessages:*` channel permissions), then `aws ecs execute-command --cluster $APP --task <id> --container app --interactive --command sh` |
| Roll back                    | `aws ecs update-service --cluster $APP --service $APP --task-definition $APP:<previous revision>`                                                                                                                                                                                                |
| Stop everything (save money) | `aws ecs update-service --cluster $APP --service $APP --desired-count 0` (CloudFront and RDS still cost money)                                                                                                                                                                          |

**A deploy kills any scrape that is running.** The new task marks it failed on startup. Deploy when no
scrape is running.

---

## Known gotchas

- **The LiteLLM gateway is private to OSU's network** (`172.17.49.16`). It works from laptops on campus or VPN,
  not from AWS, which is why the AWS deployment uses Bedrock. See [LLM provider](#llm-provider).
- **browser-use's Bedrock client wants access keys in env vars**, which a task role doesn't set; the browser
  agent uses our own client from `services/llm/client.py` instead.
- **Never set `desired-count` above 1** until scrapes move out of the web process
  ([AgentCore step 2](#step-2-agent-on-agentcore-runtime-bigger-after-step-1-works)). Two copies mark each other's runs as failed.
- **CloudFront origin read timeout is 60 s by default.** If no bytes arrive for 60 s, the request fails
  with a 504. Chat SSE keeps sending tokens, so it's fine, but any endpoint that thinks silently for over
  a minute will break. Fix it in the code (stream or poll), or ask AWS Support to raise the quota (up to 180 s).
- **Old AWS keys in `.env` override your login.** browser-use loads `.env` when it is imported, so any
  `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_SESSION_TOKEN` there beat `--profile fcri`. If those keys
  are expired, you get "security token included in the request is invalid" even right after logging in.
  Remove those three lines from `.env` and use the profile.
- **`file:///tmp/...` fails with the Windows AWS CLI** in Git Bash: `aws.exe` can't see Git Bash's `/tmp`.
  Write the temp files in the current folder and pass `file://name.json` instead.
- **GitHub OIDC "Not authorized to perform sts:AssumeRoleWithWebIdentity"**: the role's trust must use GitHub's
  ID form of the subject, `repo:JassehXia@232271709/FCRI_Benchmarking@1374549582:ref:refs/heads/<branch>` (see 1.9).
- **Git Bash path mangling:** without `MSYS_NO_PATHCONV=1`, `/ecs/fcri-benchmarking` turns into
  `C:/Program Files/Git/ecs/...`.
- **`saml2aws` sessions expire after 1 hour.** Long command sequences may need a re-login partway through.
  Every step above is safe to re-run, except the `create-*` calls, which fail with "already exists". That
  error is fine.
- **Shell variables are lost** when you close the terminal. Save the IDs printed in 1.4 and 1.5, or look
  them up again with the same `describe-*` commands.
- **CORS is `*`** (`main.py`). It's harmless while the dashboard is served from the same origin. Tighten it when
  access is restricted.
- **browser-use must stay below 1.0** (`requirements.txt` pins `<1.0`). Version 1.0 removed the
  `browser_use.llm.aws` adapter the browser agent is built on, and an unpinned install breaks the app.
- **The LiteLLM key is a secret** (Render and local dev; the AWS task doesn't use it). Keep it in `.env` (gitignored) and Secrets Manager, never in
  `render.yaml`, the task definition's `environment` list, or chat.
- **Image size:** ~3-4 GB. Fargate pulls it on every task start, which takes 1-2 minutes. Normal.
- **The `us-east-2` console default:** resources created in Ohio by accident won't show up in us-east-1.
  Check the region dropdown.

## Rough monthly cost

Estimates for us-east-1, running 24/7, at light team usage:

| Item                                                  | ~USD/month                              |
| ----------------------------------------------------- | --------------------------------------- |
| Fargate, 2 vCPU / 8 GB, 1 task                        | 85                                      |
| RDS db.t4g.small + 20 GB gp3 + backups (Phase 3)      | 30                                      |
| CloudFront, S3, ECR, CloudWatch Logs, Secrets Manager | 5-10                                    |
| **Infrastructure total**                        | **~120**                          |
| Bedrock (models + grounding)                          | depends on scrapes; check Cost Explorer |

To halve the Fargate cost, scale to 0 outside working hours (scheduled scaling), or try 1 vCPU / 4 GB once
memory use is known.

---

## Progress checklist

Phase 0: Access

- [X] 0.1 `saml2aws` login works (`aws sts get-caller-identity` shows 746727375622)
- [X] 0.3 Role can create IAM roles
- [x] 0.4 Bedrock models answer (2026-12-07: Nova Micro, Nova 2 Lite with web grounding, Claude Haiku 5.5). The SCP block was lifted

Phase 1: Fargate

- [x] 1.1 ECR repo
- [x] 1.2 Secret `fcri-benchmarking/app`
- [x] 1.3 Roles `-exec`, `-task` (task role also has the AgentCore browser permissions)
- [x] 1.4 Security group `-app` (`sg-0e1b41fdc926acfba`)
- [x] 1.9 GitHub OIDC role + workflow change
- [x] 1.9 First image in ECR
- [x] 1.7 Cluster, log group, task definition (copied to `devs/aws/taskdef.json`)
- [x] 1.8 ECS service stable
- [x] 1.10 CloudFront deployed: `E1NXEE5SLJPBYY`, https://dyiqpvdyt5skt.cloudfront.net (created with the CLI; same settings as the table)
- [ ] 1.11 Verified, including web search (all but the picture search, which hasn't found a picture on AWS yet)

AgentCore scraping
- [x] Managed browser session + Playwright over CDP works; OEM pages load with a normal user agent
- [x] browser-use attached to an AgentCore browser (needs the DevTools user-agent override, see Step 1.4)
- [x] Step 1 code: four launch sites switched behind `BROWSER_BACKEND=agentcore`; task role permissions (in 1.3)
- [x] Step 1: full agent scrape on AgentCore (2026-12-02, Honda HR-V 2027, new vehicle, `--keep-history`): browsing, capture and saving work. Run 295 was partial: 10 steps weren't enough for every drivetrain, and one extraction hit `max_tokens` on Gemini. Both are model/limit issues, not AgentCore
- [x] Step 1: `BROWSER_BACKEND=agentcore` in the task definition, deployed (rev 3); the AWS image is built without Chromium (`INSTALL_CHROMIUM=false`)
- [ ] Step 1 verified on Fargate (Honda + Toyota scrape match a local run; no leaked sessions)
- [ ] Step 2: scrape agent on AgentCore Runtime with Strands

Phase 2: S3

- [x] 2.1 Bucket + task role permission
- [x] 2.2 CloudFront `/media/*` behavior with OAC
- [x] 2.3 `storage.py` on S3 when `MEDIA_BUCKET` is set; taskdef revision 2 registered
- [x] 2.3 Deployed (image `8ecf740` + revision 2, 2026-12-02; `point-cloudfront.sh` re-pointed CloudFront on a real deploy)
- [x] 2.4 Old pictures copied (48). Links are **not** rewritten in Supabase; that happens in RDS in Phase 3
- [ ] 2.5 Verified

Phase 3 reminder: rewrite Supabase picture links to `https://$CF/media/` **in the RDS copy only** (see 2.4).

Phase 3: RDS

- [x] 3.1 RDS instance
- [x] 3.2 Adapter (`db_postgres.py`), tests pass, AWS app on RDS (revision 5); reads and writes checked on RDS
- [x] 3.3 Data copied through the API, counts match (2026-12-02)
- [ ] 3.4 Final cutover (model access on AWS is in place since 2026-12-07)

Phase 4: Clean up

- [ ] Render suspended, Supabase backed up and paused, docs updated, budget alert set
