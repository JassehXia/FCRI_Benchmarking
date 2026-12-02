# Migrating FCRI Benchmarking to AWS

This plan moves the app from Render and Supabase to our own AWS account in four phases. After every phase
the app still works. Render keeps running until the last phase, so we can always switch back.

| | |
|---|---|
| AWS account | `746727375622` ("FCRI Benchmarking Data Purpose"), a standard account without Innovation Sandbox restrictions |
| Region | `us-east-1` for everything. The console may open in Ohio (us-east-2): switch it to N. Virginia. |
| Sign-in | OSU Shibboleth (go.osu.edu/awsconsole), role `CIO-developer` |
| Status | Phase 0 not started. Update the checklist at the bottom as you go. |

## Contents

- [What runs today](#what-runs-today)
- [Target architecture](#target-architecture)
- [Phase 0: Access and account checks](#phase-0-access-and-account-checks)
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

| Piece | Where | Code |
|---|---|---|
| FastAPI API, which also serves the built React dashboard at `/` | One Docker container on Render (`render.yaml`) | `main.py`, `Dockerfile` |
| Scrape runs: Playwright + browser-use, minutes each | Background threads **inside the web process** | `routers/agent.py` (`run_collection`) |
| Dashboard chat | Server-sent events (SSE) stream | `routers/chat.py` |
| Database: `fcri_features`, `2025_data`, `staging_scrapes`, `chat_messages`, `vehicle_verbatims`, `feature_media` | Supabase Postgres, accessed through `supabase-py` (about 30 call sites) | `db.py`, `routers/*`, `services/agent/*`, `services/media/finder.py` |
| Pictures | Supabase Storage, public bucket `vehicle-media` | `services/storage/storage.py` |
| LLM calls | Bedrock, using temporary sandbox keys in env vars | `services/llm/client.py` |
| Docker image build | GitHub Actions to Docker Hub (`jassehxia/fcri-benchmarking`) | `.github/workflows/docker-publish.yml` |

**Why this matters for the design:**

- **Run exactly one task.** On startup the app marks every `queued` or `processing` run as failed
  (`fail_interrupted_runs`). A second copy of the app would mark the first copy's live runs as failed.
- **Use Fargate, not App Runner.** Scrapes keep running after the HTTP request returns, and App Runner throttles
  the CPU between requests, which would stall them.
- **Chat streams for a long time.** Load-balancer and CDN timeouts must allow it.

## Target architecture

```
Browser ──HTTPS──> CloudFront (xxxx.cloudfront.net)
                     ├── /*        ──HTTP──> ALB ──> ECS Fargate task (1 copy, port 8000)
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
  Bedrock. A NAT gateway would cost about $35/month for nothing extra. Security groups only accept traffic
  coming through the ALB, and the ALB only accepts traffic from CloudFront.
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

### 0.4 Check Bedrock model access

The app uses these model IDs (defaults in `services/llm/client.py`, overrides in `render.yaml`):

| Env var | Model | Used for |
|---|---|---|
| `LLM_BROWSER_MODEL` | `us.moonshotai.kimi-k3` | Browser agent (reads screenshots) |
| `LLM_EXTRACTION_MODEL` | `deepseek.v3.2` | Turning page text into seat fields; dashboard chat |
| `LLM_VISION_MODEL` | `us.amazon.nova-pro-v1:0` | Picking and checking feature pictures |
| `LLM_SEARCH_MODEL` | `us.amazon.nova-2-lite-v1:0` | Nova web grounding (verbatim and spec search) |

Call each model once:

```bash
for m in us.moonshotai.kimi-k3 deepseek.v3.2 us.amazon.nova-pro-v1:0 us.amazon.nova-2-lite-v1:0; do
  echo "== $m"
  aws bedrock-runtime converse --model-id "$m" \
    --messages '[{"role":"user","content":[{"text":"Say ok"}]}]' \
    --query 'output.message.content[0].text' --output text
done
```

- **`AccessDeniedException` for a third-party model (Kimi, DeepSeek):** open
  *Bedrock console → Model catalog → (model) → Request access / Subscribe* once. A marketplace subscription
  can take a few minutes to activate.
- **Nova web grounding:** this was the restriction in the sandbox, and it needs `bedrock:InvokeTool`.
  We give that permission to the task role in [1.3](#13-iam-roles). To test it from your own login, set
  `VERBATIM_SEARCH_PROVIDER=bedrock` in your local `.env` and run one bounded scrape (see
  `docs/aws-web-grounding.md`).

**Local development** works against the new account with no code changes. Remove the three `AWS_*` key
lines from `.env` and run `saml2aws login -a fcri` first, with `AWS_PROFILE=fcri` set in your shell.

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
    {"Effect":"Allow","Action":"bedrock:InvokeTool","Resource":"arn:aws:bedrock::746727375622:system-tool/amazon.nova_grounding"}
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

# ALB: only CloudFront may connect
ALB_SG=$(aws ec2 create-security-group --group-name $APP-alb --description "ALB, CloudFront only" \
  --vpc-id $VPC --query GroupId --output text)
aws ec2 authorize-security-group-ingress --group-id $ALB_SG \
  --ip-permissions "IpProtocol=tcp,FromPort=80,ToPort=80,PrefixListIds=[{PrefixListId=$CF_PREFIX}]"

# App: only the ALB may connect
APP_SG=$(aws ec2 create-security-group --group-name $APP-app --description "Fargate task, ALB only" \
  --vpc-id $VPC --query GroupId --output text)
aws ec2 authorize-security-group-ingress --group-id $APP_SG \
  --protocol tcp --port 8000 --source-group $ALB_SG

echo "VPC=$VPC SUBNETS=\"$SUBNETS\" ALB_SG=$ALB_SG APP_SG=$APP_SG"   # save these in your notes
```

If `authorize-security-group-ingress` fails with a rules-limit error, the CloudFront prefix list (about 55
entries) is too big for the security group's rule quota. Raise the quota, or allow `0.0.0.0/0` on port 80
for now and add CloudFront's origin header check later.

### 1.5 Load balancer

```bash
ALB_ARN=$(aws elbv2 create-load-balancer --name $APP --type application --scheme internet-facing \
  --subnets $SUBNETS --security-groups $ALB_SG --query 'LoadBalancers[0].LoadBalancerArn' --output text)
# Chat streams (SSE) and slow pages need more than the 60 s default
aws elbv2 modify-load-balancer-attributes --load-balancer-arn $ALB_ARN \
  --attributes Key=idle_timeout.timeout_seconds,Value=300

TG_ARN=$(aws elbv2 create-target-group --name $APP --protocol HTTP --port 8000 --vpc-id $VPC \
  --target-type ip --health-check-path /health --health-check-interval-seconds 30 \
  --healthy-threshold-count 2 --unhealthy-threshold-count 5 \
  --query 'TargetGroups[0].TargetGroupArn' --output text)
aws elbv2 modify-target-group-attributes --target-group-arn $TG_ARN \
  --attributes Key=deregistration_delay.timeout_seconds,Value=30

aws elbv2 create-listener --load-balancer-arn $ALB_ARN --protocol HTTP --port 80 \
  --default-actions Type=forward,TargetGroupArn=$TG_ARN

ALB_DNS=$(aws elbv2 describe-load-balancers --load-balancer-arns $ALB_ARN \
  --query 'LoadBalancers[0].DNSName' --output text); echo $ALB_DNS
```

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
      {"name": "LLM_BROWSER_MODEL", "value": "us.moonshotai.kimi-k3"},
      {"name": "LLM_EXTRACTION_MODEL", "value": "deepseek.v3.2"},
      {"name": "LLM_VISION_MODEL", "value": "us.amazon.nova-pro-v1:0"},
      {"name": "LLM_SEARCH_MODEL", "value": "us.amazon.nova-2-lite-v1:0"},
      {"name": "VERBATIM_SEARCH_PROVIDER", "value": "public"},
      {"name": "WEB_GROUNDING", "value": "0"}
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
  --load-balancers "targetGroupArn=$TG_ARN,containerName=app,containerPort=8000" \
  --health-check-grace-period-seconds 180 \
  --deployment-configuration "maximumPercent=100,minimumHealthyPercent=0,deploymentCircuitBreaker={enable=true,rollback=true}"

aws ecs wait services-stable --cluster $APP --services $APP && echo "running"
# The ALB only accepts CloudFront, so test /health after 1.10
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
      \"StringEquals\":{\"token.actions.githubusercontent.com:aud\":\"sts.amazonaws.com\"},
      \"StringLike\":{\"token.actions.githubusercontent.com:sub\":\"repo:JassehXia/FCRI_Benchmarking:ref:refs/heads/main\"}}}]}"

aws iam put-role-policy --role-name $APP-github --policy-name deploy --policy-document "{
  \"Version\":\"2012-10-17\",
  \"Statement\":[
    {\"Effect\":\"Allow\",\"Action\":\"ecr:GetAuthorizationToken\",\"Resource\":\"*\"},
    {\"Effect\":\"Allow\",\"Action\":[\"ecr:BatchCheckLayerAvailability\",\"ecr:InitiateLayerUpload\",\"ecr:UploadLayerPart\",\"ecr:CompleteLayerUpload\",\"ecr:PutImage\",\"ecr:BatchGetImage\",\"ecr:GetDownloadUrlForLayer\"],
     \"Resource\":\"arn:aws:ecr:us-east-1:$ACCOUNT:repository/$APP\"},
    {\"Effect\":\"Allow\",\"Action\":\"ecs:UpdateService\",\"Resource\":\"arn:aws:ecs:us-east-1:$ACCOUNT:service/$APP/$APP\"}]}"
```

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
        # skipped on the very first run, before the ECS service exists
        run: aws ecs update-service --cluster fcri-benchmarking --service fcri-benchmarking --force-new-deployment || true
```

Keep the Docker Hub steps too if Render still pulls from Docker Hub. (Render currently builds from the
`production` branch itself, so it probably doesn't.)

### 1.10 CloudFront (console; it's easier than the CLI here)

*CloudFront → Create distribution:*

| Setting | Value |
|---|---|
| Origin domain | the `$ALB_DNS` value (choose the ELB from the list) |
| Protocol | **HTTP only**, port 80 |
| Origin read timeout | **60** (the max without a quota increase; see [gotchas](#known-gotchas)) |
| Viewer protocol policy | Redirect HTTP to HTTPS |
| Allowed HTTP methods | GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE |
| Cache policy | **CachingDisabled** |
| Origin request policy | **AllViewerExceptHostHeader** |
| WAF | Do not enable (for now) |
| Price class | North America and Europe |

Wait until the status is *Deployed* (about 5 minutes), then:

```bash
CF=<the dxxxx.cloudfront.net domain>
curl -s https://$CF/health
```

### 1.11 Verify Phase 1

- [ ] `https://$CF/` loads the dashboard, and the Features data matches Render.
- [ ] Chat answers and streams without cutting off.
- [ ] Start a short scrape (one vehicle, one year) and watch it reach `done`:
      `aws logs tail /ecs/$APP --follow`
- [ ] A feature-picture search finds and shows an image (still on Supabase Storage).
- [ ] Turn on grounding: change `VERBATIM_SEARCH_PROVIDER` to `bedrock` in the task definition, register
      it, redeploy (see [Operating](#operating-the-app)), and run one scrape with feedback collection on.
      This is the main thing the sandbox blocked.
- [ ] Share the CloudFront URL with the team. Render stays up as the fallback.

---

## Phase 2: Pictures to S3

At the end of Phase 2, new pictures go to S3, CloudFront serves them at `https://$CF/media/...`, and old
pictures have been copied over.

### 2.1 Bucket

```bash
BUCKET=$APP-media-$ACCOUNT
aws s3api create-bucket --bucket $BUCKET          # us-east-1 needs no LocationConstraint
aws s3api put-public-access-block --bucket $BUCKET \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

aws iam put-role-policy --role-name $APP-task --policy-name media --policy-document "{
  \"Version\":\"2012-10-17\",
  \"Statement\":[{\"Effect\":\"Allow\",\"Action\":[\"s3:PutObject\",\"s3:GetObject\"],\"Resource\":\"arn:aws:s3:::$BUCKET/media/*\"}]}"
```

### 2.2 Serve it through CloudFront (console)

*CloudFront → your distribution:*

1. **Origins → Create origin:** choose the S3 bucket, then *Origin access → Origin access control
   settings → Create new OAC*. Save, then **copy the bucket policy it offers** and paste it into
   *S3 → bucket → Permissions → Bucket policy*.
2. **Behaviors → Create behavior:** path pattern `/media/*`, origin = the S3 bucket, viewer protocol
   = redirect to HTTPS, cache policy = **CachingOptimized**. Behaviors are matched in order, so this one
   must come before the default `*`.

All object keys start with `media/`, so a URL is `https://$CF/media/<path>` and maps to `s3://$BUCKET/media/<path>`.

### 2.3 Code change (one file)

Rewrite `services/storage/storage.py` so the same functions use S3. Callers (`routers/vision.py`,
`services/media/finder.py`) don't change.

- `upload_image` → `boto3.client("s3").put_object(Bucket=MEDIA_BUCKET, Key="media/" + clean_dest, Body=data, ContentType=content_type)`,
  then return `get_public_url(clean_dest)`.
- `get_public_url` → `f"{MEDIA_BASE_URL}/media/{clean_dest}"`.
- `download_image` → `get_object(...)["Body"].read()`.
- `ensure_bucket_exists` → delete it (the bucket is made once, above), or make it a no-op.
- Keep `upload_from_url` as is (it calls `upload_image`).
- New env vars in the task definition: `MEDIA_BUCKET=fcri-benchmarking-media-746727375622`,
  `MEDIA_BASE_URL=https://<CF domain>`.
- `bucket_name="vehicle-media"` arguments from callers become a key prefix or are ignored. Keep
  paths the same (`raw/{maker}/{model}/{my}/...`).
- Update or add a test that mocks the S3 client and checks the returned URL.

Local dev: give developers the same two env vars. Their `saml2aws` login needs S3 access to the bucket.

### 2.4 Copy old pictures and rewrite their URLs

1. Copy objects. On a machine logged into both, download the Supabase bucket. Use the Supabase dashboard
   (Storage → vehicle-media) or a short script that uses the existing `supabase.storage.from_("vehicle-media").list()` /
   `.download()` recursively, into `./vehicle-media/`. Then:

   ```bash
   aws s3 sync ./vehicle-media s3://$BUCKET/media/
   ```

2. Find every stored Supabase URL. Known columns are `feature_media.image_url` and image links inside the
   `fcri_features.provenance` JSONB. Check for more:

   ```sql
   -- in Supabase SQL editor
   SELECT count(*) FROM feature_media WHERE image_url LIKE '%supabase.co/storage%';
   SELECT count(*) FROM fcri_features WHERE provenance::text LIKE '%supabase.co/storage%';
   ```

3. Rewrite them, after a backup (*Supabase → Database → Backups*):

   ```sql
   UPDATE feature_media
      SET image_url = replace(image_url,
        'https://<ref>.supabase.co/storage/v1/object/public/vehicle-media/', 'https://<CF>/media/')
    WHERE image_url LIKE '%supabase.co/storage%';

   UPDATE fcri_features
      SET provenance = replace(provenance::text,
        'https://<ref>.supabase.co/storage/v1/object/public/vehicle-media/', 'https://<CF>/media/')::jsonb
    WHERE provenance::text LIKE '%supabase.co/storage%';
   ```

   Render shares this database, so after the rewrite Render's dashboard also loads pictures from CloudFront.
   That's fine.

### 2.5 Verify Phase 2

- [ ] Old pictures load in the dashboard from `https://$CF/media/...`.
- [ ] A new picture search uploads to S3 (`aws s3 ls s3://$BUCKET/media/ --recursive | tail`).
- [ ] `https://<bucket>.s3.amazonaws.com/media/...` returns **403** (the bucket isn't public).

---

## Phase 3: Database to RDS

This is the biggest phase, because every `supabase.table(...)` call becomes SQL. Do the code change on a
branch while Supabase is still live, test it against a copy of the data, then cut over.

### 3.1 Create the database

```bash
DB_SG=$(aws ec2 create-security-group --group-name $APP-db --description "RDS, app only" \
  --vpc-id $VPC --query GroupId --output text)
aws ec2 authorize-security-group-ingress --group-id $DB_SG --protocol tcp --port 5432 --source-group $APP_SG

aws rds create-db-instance --db-instance-identifier $APP \
  --engine postgres --engine-version 16 \
  --db-instance-class db.t4g.small --allocated-storage 20 --storage-type gp3 \
  --master-username fcri_admin --manage-master-user-password \
  --db-name fcri --vpc-security-group-ids $DB_SG \
  --no-publicly-accessible --backup-retention-period 7 --deletion-protection \
  --storage-encrypted
aws rds wait db-instance-available --db-instance-identifier $APP
aws rds describe-db-instances --db-instance-identifier $APP \
  --query 'DBInstances[0].[Endpoint.Address,MasterUserSecret.SecretArn]' --output text
```

`--manage-master-user-password` makes RDS keep the password in Secrets Manager (and rotate it), so nobody
types it anywhere. Add `secretsmanager:GetSecretValue` on that secret ARN to the `$APP-exec` role's policy.
In the task definition, pass `DB_HOST`, `DB_NAME=fcri` and `DB_USER` as environment values, and
`DB_PASSWORD` as a secret with `valueFrom: "<rds secret arn>:password::"`.

### 3.2 Reach the private database (for loading data)

RDS isn't reachable from the internet. Use a **CloudShell VPC environment**: *CloudShell → Actions →
Create VPC environment*, choose the default VPC, one of its subnets, and the `$APP-app` security group,
since that group is allowed into the DB. Then:

```bash
sudo dnf install -y postgresql16
```

### 3.3 Copy the data

Get the Supabase **direct or session-pooler connection string** (*Supabase → Connect*), not the
transaction pooler.

```bash
# Only our tables in the public schema; Supabase's auth/storage schemas and RLS roles stay behind
pg_dump "$SUPABASE_DB_URL" --schema=public --no-owner --no-privileges -Fc -f fcri.dump
pg_restore --no-owner --no-privileges -h <rds endpoint> -U fcri_admin -d fcri fcri.dump
```

Then check:

- Row counts match for `fcri_features`, `"2025_data"` (quoted, because the name starts with a digit),
  `staging_scrapes`, `chat_messages`, `vehicle_verbatims` and `feature_media`.
- The `add_feature_column` function exists (`\df add_feature_column`). If it doesn't, run
  `migrations/add_feature_column.sql`.
- `gen_random_uuid()` works (built into PG 13+, so no extension is needed).
- Ignore errors about Supabase-only roles (`anon`, `authenticated`, `service_role`) or RLS policies.

### 3.4 Code change: replace supabase-py with psycopg

- Add `psycopg[binary,pool]` to `requirements.txt`, and remove `supabase` when it's done.
- In `db.py`, build one connection pool from the `DB_*` env vars and keep the `execute_retry` idea: retry
  transport errors only, for reads and idempotent writes.
- Rewrite each call site to plain parameterized SQL (`%s` placeholders, **never** string-formatted
  values). Call sites:

  ```
  grep -rn "supabase\." --include=*.py routers services scripts db.py main.py
  ```

  Main areas: `routers/agent.py` (staging_scrapes: insert, update, status), `routers/features.py`,
  `routers/chat.py` (chat_messages), `routers/verbatims.py`, `services/agent/seat_pipeline.py`
  (fcri_features upserts with `ON CONFLICT (maker, model, my, trim, pt)`), `services/agent/verbatims.py`,
  `services/media/finder.py`, and the `scripts/` that write data.
- Mapping cheatsheet:
  - `.select(...).eq(...)` → `SELECT ... WHERE col = %s`
  - `.insert(row).execute().data` → `INSERT ... RETURNING *`
  - `.upsert(row, on_conflict=...)` → `INSERT ... ON CONFLICT (...) DO UPDATE SET ...`
  - `.in_("status", [...])` → `WHERE status = ANY(%s)`
  - `.rpc("add_feature_column", {...})` → `SELECT add_feature_column(%s, ...)`
  - JSONB values: wrap them with `psycopg.types.json.Jsonb(...)`. Rows: use `row_factory=dict_row` so
    callers keep getting dicts.
- Tests that mock `supabase` (`tests/test_features_retry.py`, `test_chat_stream.py`,
  `test_incremental_collection.py`, `test_manual_edits.py`, `test_verbatims_api.py`) must mock the new
  helper instead.
- Test locally against a local Postgres loaded from the same `fcri.dump`.

### 3.5 Cut over

1. Announce a freeze: no scrapes and no manual edits, on Render or AWS.
2. Re-run the dump and restore from 3.3 (drop and recreate the `fcri` database first) so RDS has the
   latest rows.
3. Deploy the psycopg branch to ECS with the `DB_*` settings.
4. Run the Phase 1 checks again against `https://$CF`.
5. **Rollback:** redeploy the previous task definition revision (still on Supabase). Rows written to RDS
   after the cutover would need copying back, so decide within the same day.

After this, **Render's data is stale**, because it still points at Supabase. Treat Render as read-only
or turn it off (Phase 4).

---

## Phase 4: Cut over and clean up

After a week on AWS with no problems:

- [ ] Suspend the Render service. Delete `render.yaml` once you're sure.
- [ ] Remove the Docker Hub steps and secrets from the workflow if they're still there.
- [ ] Remove `SUPABASE_*` from the Secrets Manager secret and the task definition (delete the
      `$APP/app` secret if nothing else is left in it).
- [ ] Take a final Supabase backup, then pause or delete the Supabase project.
- [ ] Update `README.md`, `.env.example` and `docs/aws-web-grounding.md`: they describe Render, sandbox keys
      and Supabase.
- [ ] Set an AWS Budget alert: *Billing → Budgets → monthly cost budget*, e.g. $200, with email alerts at 80%.

---

## Later: restricting access

Right now anyone with the URL can use the app, **including starting paid Bedrock scrapes**. Options,
from least to most work:

1. **CloudFront + WAF IP allowlist:** only OSU (and Honda) IP ranges get in. No code changes, but
   VPN or off-campus users get blocked.
2. **Cognito login at the ALB:** needs an HTTPS listener on the ALB, which needs a custom domain and an
   ACM certificate. CloudFront would then forward to `https://` on the ALB.
3. **App-level login:** the app already has `SUPABASE_JWKS_URL` wired for Supabase Auth JWTs. Cognito
   issues compatible JWTs, so the check could point at a Cognito user pool's JWKS instead.

Until then, keep an eye on Bedrock spend (*Cost Explorer → filter Service = Bedrock*).

---

## Operating the app

| Task | How |
|---|---|
| Deploy new code | Push to `main`. GitHub Actions builds, pushes to ECR, and forces a new ECS deployment. |
| Deploy by hand | `aws ecs update-service --cluster $APP --service $APP --force-new-deployment` |
| Change an env var | Edit `devs/aws/taskdef.json`, run `aws ecs register-task-definition --cli-input-json file://devs/aws/taskdef.json`, then `aws ecs update-service --cluster $APP --service $APP --task-definition $APP` |
| Change a secret | `aws secretsmanager put-secret-value --secret-id $APP/app --secret-string file://...`, then force a new deployment |
| Live logs | `aws logs tail /ecs/$APP --follow` (or *CloudWatch → Log groups → /ecs/fcri-benchmarking*) |
| Shell into the container | Enable once: `aws ecs update-service --cluster $APP --service $APP --enable-execute-command --force-new-deployment` (the task role also needs the `ssmmessages:*` channel permissions), then `aws ecs execute-command --cluster $APP --task <id> --container app --interactive --command sh` |
| Roll back | `aws ecs update-service --cluster $APP --service $APP --task-definition $APP:<previous revision>` |
| Stop everything (save money) | `aws ecs update-service --cluster $APP --service $APP --desired-count 0` (the ALB, CloudFront and RDS still cost money) |

**A deploy kills any scrape that is running.** The new task marks it failed on startup. Deploy when no
scrape is running.

---

## Known gotchas

- **Never set `desired-count` above 1** until scrapes move out of the web process (e.g. into separate ECS
  tasks started with `run-task`). Two copies mark each other's runs as failed.
- **CloudFront origin read timeout is 60 s by default.** If no bytes arrive for 60 s, the request fails
  with a 504. Chat SSE keeps sending tokens, so it's fine, but any endpoint that thinks silently for over
  a minute will break. Fix it in the code (stream or poll), or ask AWS Support to raise the quota (up to 180 s).
- **ALB idle timeout** is set to 300 s in 1.5. It also caps SSE connections that go quiet.
- **Git Bash path mangling:** without `MSYS_NO_PATHCONV=1`, `/ecs/fcri-benchmarking` turns into
  `C:/Program Files/Git/ecs/...`.
- **`saml2aws` sessions expire after 1 hour.** Long command sequences may need a re-login partway through.
  Every step above is safe to re-run, except the `create-*` calls, which fail with "already exists". That
  error is fine.
- **Shell variables are lost** when you close the terminal. Save the IDs printed in 1.4 and 1.5, or look
  them up again with the same `describe-*` commands.
- **CORS is `*`** (`main.py`). It's harmless while the dashboard is served from the same origin. Tighten it when
  access is restricted.
- **Image size:** ~3-4 GB. Fargate pulls it on every task start, which takes 1-2 minutes. Normal.
- **The `us-east-2` console default:** resources created in Ohio by accident won't show up in us-east-1.
  Check the region dropdown.

## Rough monthly cost

Estimates for us-east-1, running 24/7, at light team usage:

| Item | ~USD/month |
|---|---|
| Fargate, 2 vCPU / 8 GB, 1 task | 85 |
| Application Load Balancer | 20 |
| RDS db.t4g.small + 20 GB gp3 + backups (Phase 3) | 30 |
| CloudFront, S3, ECR, CloudWatch Logs, Secrets Manager | 5-10 |
| **Infrastructure total** | **~140** |
| Bedrock (models + grounding) | depends on scrapes; check Cost Explorer |

To halve the Fargate cost, scale to 0 outside working hours (scheduled scaling), or try 1 vCPU / 4 GB once
memory use is known.

---

## Progress checklist

Phase 0: Access
- [ ] 0.1 `saml2aws` login works (`aws sts get-caller-identity` shows 746727375622)
- [ ] 0.3 Role can create IAM roles (or OTDI created them)
- [ ] 0.4 All four Bedrock models answer

Phase 1: Fargate
- [ ] 1.1 ECR repo
- [ ] 1.2 Secret `fcri-benchmarking/app`
- [ ] 1.3 Roles `-exec`, `-task`
- [ ] 1.4 Security groups `-alb`, `-app`
- [ ] 1.5 ALB + target group + listener
- [ ] 1.9 GitHub OIDC role + workflow change, first image in ECR
- [ ] 1.7 Cluster, log group, task definition (copied to `devs/aws/taskdef.json`)
- [ ] 1.8 ECS service stable
- [ ] 1.10 CloudFront deployed
- [ ] 1.11 Verified, including Nova grounding

Phase 2: S3
- [ ] 2.1 Bucket + task role permission
- [ ] 2.2 CloudFront `/media/*` behavior with OAC
- [ ] 2.3 `storage.py` on S3, deployed
- [ ] 2.4 Old pictures copied, URLs rewritten
- [ ] 2.5 Verified

Phase 3: RDS
- [ ] 3.1 RDS instance
- [ ] 3.3 Test copy of the data loaded
- [ ] 3.4 psycopg branch passes tests
- [ ] 3.5 Cut over

Phase 4: Clean up
- [ ] Render suspended, Supabase backed up and paused, docs updated, budget alert set
