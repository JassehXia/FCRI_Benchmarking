# FCRI Benchmarking: handoff to Honda

Who this is for: Honda's product owners, engineers and cloud/IT team taking over FCRI Benchmarking from the
OSU team. Status as of December 2026.

## What it is

FCRI Benchmarking collects **seat-feature data** for vehicles and shows it in a web dashboard: driver,
passenger, second-row and third-row adjustments, heating, ventilation, massage, layout, material and weight.
It covers Honda's models and competitors.
- **Collection.** A browser agent reads the manufacturer's own website. Web search adds review sites, owner's
  manuals and press material. An LLM turns each page into fixed seat fields.
- **Evidence.** A value is kept only if its quote appears on the captured page. Every value carries its quote,
  source link and whether the source is official.
- **The dashboard** shows the data next to the 2025 Excel benchmark (`2025_data`), with:
  - charts, win/loss comparisons and price tiers;
  - a chat assistant;
  - feature pictures;
  - owner feedback (Voice of Customer);
  - slide export.

## What's delivered

| Piece | Where |
|---|---|
| Web app: FastAPI backend plus a React dashboard, one Docker image | This repository; `aws_migration` branch |
| Running deployment on AWS | https://dyiqpvdyt5skt.cloudfront.net (OSU's AWS account `746727375622`, us-east-1) |
| Data | 2025 Excel benchmark (imported) and scraped rows, in PostgreSQL (RDS) |
| Infrastructure as commands | [`devs/migration.md`](../devs/migration.md): every AWS resource, step by step |
| Tests | 252 automated tests (`python -m unittest discover -s tests`), offline, with no paid calls |

## How it's built (AWS)

```
Browser ──► CloudFront ──► Fargate task (FastAPI + dashboard, port 8000)
                │                 ├── Amazon Bedrock: Nova 2 Lite (reading pages, chat, browser agent, pictures)
                │                 ├── AgentCore Browser: a managed Chrome the agent drives
                │                 ├── AgentCore Web Search: finds pages to read
                │                 └── RDS PostgreSQL: features, runs, chat, pictures, owner quotes
                └── /media/* ──► S3 (feature pictures)
```

- **Credentials:** none in the code. The task's IAM role grants Bedrock, AgentCore, S3 and the database
  password secret.
- **Deploys:** GitHub Actions builds the image into ECR; a deploy is one command (see
  [`devs/todo.md`](../devs/todo.md)).
- **Monthly cost at light use:** about $60 of infrastructure (Fargate about $40, RDS about $15, plus CloudFront
  and S3).
- **Per scrape:** about $0.10–0.20 of models and search. AgentCore Browser time comes on top and isn't measured
  yet.

An older stack still runs: Render plus Supabase plus the OSU LiteLLM gateway, from the `production` branch. Its
data has diverged from AWS since 2026-12-02. Retiring it is a decision for the handover (see the roadmap).

## Documents

| Read this | For |
|---|---|
| [`using-and-integrating.md`](using-and-integrating.md) | Using the dashboard; the API and data model for integrating with other systems |
| [`limitations.md`](limitations.md) | What's tested, what isn't, and known limits of the data |
| [`roadmap.md`](roadmap.md) | Future work, in priority order |
| [`../devs/honda-handover.md`](../devs/honda-handover.md) | Moving the deployment into Honda's AWS account |
| [`../devs/setup.md`](../devs/setup.md) | Developer setup: secrets, AWS login, model providers, tests |
| [`../devs/migration.md`](../devs/migration.md) | How each AWS resource was built, and the gotchas |
| [`../devs/todo.md`](../devs/todo.md) | Engineering to-do list and how to deploy |
| [`../devs/feature-pictures.md`](../devs/feature-pictures.md) | How the feature picture finder works |

## First steps for Honda

1. **Decide the items in [`honda-handover.md` §1](../devs/honda-handover.md#1-what-honda-needs-to-decide-or-provide-first):**
   AWS account and region, sign-in, domain, who may use the app, budget owner.
2. **Restrict access before sharing the link widely.** Today anyone with the URL can use the app, including
   starting paid scrapes and editing data ([limitations](limitations.md#security-and-access)).
3. **Try the dashboard with a scrape of a vehicle you know well.** Compare the result with your own data to judge
   accuracy ([using the app](using-and-integrating.md#using-the-dashboard)).
