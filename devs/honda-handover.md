# Moving FCRI Benchmarking to Honda's AWS account

Who this is for: the OSU team doing the handover, and Honda's cloud/IT team receiving it.
How the app is built on AWS today, step by step, is in [`migration.md`](migration.md); this file says what
changes when it moves from OSU's account (`746727375622`) to an account Honda owns, and in what order to do it.
The overall handoff (what the app is, how to use and integrate it, limitations, roadmap) starts at
[`handoff/README.md`](../handoff/README.md).

---

## 1. What Honda needs to decide or provide first

| Item | Why | Notes |
|---|---|---|
| **AWS account + region** | Everything is rebuilt there | Today: us-east-1. The region needs Bedrock (Amazon Nova 2 Lite), AgentCore Browser and AgentCore Web Search |
| **How people sign in** | Our CLI login (`saml2aws` with OSU Shibboleth) is OSU-only | Honda's own SSO / IAM Identity Center; give the handover team a role that can create IAM roles, ECS, RDS, S3, CloudFront |
| **Model access** | The AWS app calls Bedrock and AgentCore through its IAM role (`LLM_PROVIDER=bedrock`); no model keys | Check that Honda's organization policies allow Bedrock model calls, AgentCore Browser sessions and `bedrock-agentcore:InvokeWebSearch` in the chosen region. Models are set per job with `LLM_*_MODEL` |
| **Domain name** (recommended) | Today's address is `dyiqpvdyt5skt.cloudfront.net`, which dies with OSU's account, and picture links stored in the database contain it | A Honda domain (e.g. `fcri.<honda domain>`) with an ACM certificate in us-east-1. Store picture links under that domain and future moves won't break them |
| **Who may use the app** | It's open to anyone with the link today | Options in [migration.md, Later: restricting access](migration.md#later-restricting-access) |
| **GitHub repository** | Builds use GitHub Actions with an AWS OIDC role tied to the repo | If the repo moves to a Honda org, its OIDC subject changes (step 5) |
| **Budget owner** | Ongoing cost is roughly $40 Fargate + $15 RDS + a few dollars CloudFront/S3/ECR per month, plus model usage and AgentCore browser time | Set an AWS Budget alert on day one |

## 2. What exists today (OSU account `746727375622`, us-east-1)

| Resource | Name / ID | Moves how |
|---|---|---|
| ECR repository | `fcri-benchmarking` | Rebuilt by CI in the new account (no copy needed) |
| ECS cluster + service | `fcri-benchmarking`, 1 Fargate task, 1 vCPU / 4 GB, task definition revision 7 | Recreated from `devs/aws/taskdef.json` |
| One-off tools task definition | `fcri-benchmarking-tools` | Recreated from `devs/aws/taskdef-tools.json` |
| IAM roles | `fcri-benchmarking-exec`, `-task` (Bedrock models, AgentCore browser and web search, S3 media), `-github` (OIDC deploy) | Recreated (migration.md 1.3, 2.1, 1.9) |
| Security groups | `fcri-benchmarking-app` (`sg-0e1b41fdc926acfba`, port 8000 from CloudFront only), `fcri-benchmarking-db` (`sg-0e58d0c141a2b347e`) | Recreated |
| Secrets | `fcri-benchmarking/app` (Supabase URL/keys, plus an unused gateway key); RDS-managed password secret | Recreated with Honda's values; never copied in plain text. The Supabase keys aren't needed once Supabase is retired |
| RDS | `fcri-benchmarking`, PostgreSQL 17, db.t4g.micro, private | **Data moves** (step 3) |
| S3 | `fcri-benchmarking-media-746727375622` (pictures under `media/`) | **Data moves** (step 3) |
| CloudFront | `E1NXEE5SLJPBYY` → `dyiqpvdyt5skt.cloudfront.net`; `/media/*` → S3 (OAC `E3HY5O7358BUU4`), everything else → the task on port 8000 | Recreated; new domain |
| CloudWatch logs | `/ecs/fcri-benchmarking`, 30 days | Not moved |
| Supabase + Render | Still the working stack; Supabase is the source of truth until the final cutover | Honda decides whether to keep them (see step 7) |

## 3. Values in the repo that change

Replace these when the new resources exist; nothing else in the code names the account.

| File | What's account-specific |
|---|---|
| `devs/aws/taskdef.json` | Account ID in role and secret ARNs, secret suffixes (`-VF0fIK`, `rds!db-...`), RDS endpoint, `MEDIA_BUCKET`, `MEDIA_BASE_URL` (CloudFront domain), region, model IDs if Honda picks others |
| `devs/aws/taskdef-tools.json` | Same ARNs and RDS endpoint |
| `.github/workflows/docker-publish.yml` | Deploy role ARN (`arn:aws:iam::746727375622:role/fcri-benchmarking-github`) |
| `scripts/copy_media_to_s3.py` | Default bucket name (or set `MEDIA_BUCKET`) |
| `services/llm/gateway.py`, `.env.example`, `render.yaml` | Default `LITELLM_BASE_URL` (OSU gateway): only used off AWS (Render, local) |
| GitHub repo variable `CF_ID` | New CloudFront distribution ID |

Everything uses the name prefix `fcri-benchmarking`, so keeping it makes most commands in migration.md work as
written after changing `ACCOUNT=` in [0.2](migration.md#02-shell-variables-used-by-every-command-below).

## 4. Order of work

Do it while the OSU account still runs, so there's always one working copy.

1. **Access.** Honda grants the handover team a role in the new account; `aws sts get-caller-identity` shows it.
2. **Base resources** in the new account, following migration.md with the new `ACCOUNT`:
   ECR (1.1), secrets (1.2), roles with the Bedrock, AgentCore and web search permissions (1.3), security group (1.4), cluster + log group (1.7),
   GitHub OIDC role (1.9; see step 5 for the subject), S3 bucket + OAC (2.1–2.2), RDS (3.1).
3. **Move the data.**
   - **Database.** Our RDS is encrypted with AWS's default key, and snapshots under the default key **can't be
     shared across accounts**. In the OSU account: create a customer-managed KMS key, give Honda's account use of
     it, `copy-db-snapshot` with that key, then `modify-db-snapshot-attribute --attribute-name restore
     --values-to-add <Honda account>`. In Honda's account: copy the shared snapshot with a Honda key and
     `restore-db-instance-from-db-snapshot` into the private security group.
     If Supabase is still the source of truth at that point, the simpler path is to skip the snapshot and run
     `scripts/copy_db_to_rds.py` in the new account (migration.md 3.3); it reads Supabase through its API.
   - **Pictures.** Add a bucket policy on the OSU bucket allowing Honda's handover role `s3:ListBucket` and
     `s3:GetObject`, then from Honda's account: `aws s3 sync s3://fcri-benchmarking-media-746727375622/media/
     s3://<new bucket>/media/`. (Or re-run `scripts/copy_media_to_s3.py` from Supabase.)
4. **Rewrite picture links in the new database.** Rows written by the AWS app store links like
   `https://dyiqpvdyt5skt.cloudfront.net/media/...`; old rows may still point at Supabase Storage. In the new RDS,
   replace both prefixes with `https://<new domain>/media/` in `feature_media.image_url` and inside
   `fcri_features.provenance` / `"2025_data".provenance` (JSON as text, as in migration.md 2.4). Back up first.
5. **CI.** If the repo moves to a Honda GitHub org, its OIDC subject changes. GitHub sends
   `repo:<owner>@<owner id>/<repo>@<repo id>:ref:refs/heads/<branch>`; a failed login's exact subject is in
   CloudTrail (`AssumeRoleWithWebIdentity`), see migration.md gotchas. Update the role ARN in the workflow, set
   the `CF_ID` **variable** (Variables tab, not Secrets), and run the workflow to build the first image.
6. **App + CloudFront.** Edit the files in section 3, register both task definitions, create the service
   (1.8) and CloudFront (1.10 plus the `/media/*` behavior from 2.2, with the Honda domain and certificate),
   run `devs/aws/point-cloudfront.sh` with the new `CF_ID`. Verify with migration.md 1.11 and 2.5: dashboard,
   data counts, pictures, chat, one scrape of a new vehicle.
7. **Cut over.** Freeze edits, re-copy the database (step 3) and pictures, re-run step 4, switch users to the
   new address. Decide what happens to Render + Supabase: turn off, or keep read-only for a while.
8. **Close down the OSU side** after Honda signs off: final RDS snapshot (keep it as long as agreed), remove
   deletion protection and delete RDS, delete the CloudFront distribution (disable first), empty and delete the
   bucket, delete the service/cluster, ECR repo, secrets, roles, security groups and log group. Ask OTDI whether
   the account itself is closed or reused.

## 5. OSU-specific things that do not carry over

- **`saml2aws` / Shibboleth login and the 1-hour sessions**: replaced by Honda's sign-in.
- **OSU's organization policies** (OTDI blocked Bedrock with SCP `p-jdlnfjq9` until December 2026): Honda's
  account has its own; check Bedrock and AgentCore access there first.
- **OSU's LiteLLM gateway and its key**: OSU-internal, used only by Render and local development. The AWS app
  doesn't need it.
- **Supabase project and Render service**: owned by the OSU team's accounts; transfer or retire them deliberately.

## 6. Checklist

- [ ] Honda: account, region, sign-in role, Bedrock + AgentCore access, domain + certificate, access policy, budget owner
- [ ] Base resources created in Honda's account
- [ ] Database moved (snapshot share or API copy); counts match
- [ ] Pictures moved; links rewritten to the new domain
- [ ] CI builds into Honda's ECR; `CF_ID` set; deploy runs from the workflow
- [ ] App verified on the new address (dashboard, data, pictures, chat, one scrape)
- [ ] Users switched; Render + Supabase decision made
- [ ] OSU resources deleted after sign-off; final snapshot retained as agreed
