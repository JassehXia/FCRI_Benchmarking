# What's tested, what isn't, and known limitations

Who this is for: Honda's product owners deciding how far to rely on the data, and engineers planning the next
work. Status as of December 2026, on the AWS deployment (task definition rev 7, Amazon Nova 2 Lite).

## Tested

| What | How | Result |
|---|---|---|
| Code | 252 automated tests, offline, run on every change | All pass |
| Dashboard and data on AWS | Loaded through CloudFront; features served from RDS | Works |
| Chat on AWS | Questions answered and streamed by Bedrock, using RDS data | Works |
| Scrapes on AWS | 2027 Mazda CX-50, Kia Sportage and Chevrolet Equinox (runs 297–303), each 20 browser steps and 40 model calls | All finish as `partial`; 34–40% of seat fields filled; about $0.20 each |
| Web search on AWS | AgentCore Web Search for official pages, manuals, review sites and owner quotes | Works; finds US spec pages, owner's manuals, Edmunds, KBB, MotorTrend |
| Owner quotes on AWS | Kia Sportage run | 2 quotes accepted, with verified source pages |
| Accuracy against the Excel | `scripts/compare_excel.py`, MPV segment, MY2026, October 2026, **on the earlier Gemini setup** | 16 of 22 Excel trims found, 58% field coverage, about 92% agreement where both have a value |

## Not tested yet

- **Accuracy on the AWS setup.** The 92% agreement figure comes from the earlier Gemini models. Re-run
  `compare_excel` on AWS data before relying on it.
- **Picture search saving a new picture on AWS.** The search runs, but no test click has found and saved a new
  picture to S3 yet.
- **Markets other than the US on AWS.** CN, DE and JP are configured, and have been tried only on the earlier
  setup.
- **Batch collection on AWS** (`scripts/collect_batch.py` as an ECS task).
- **Several scrapes at once, or many users at once.** The deployment is one 1 vCPU / 4 GB task.
- **Claude models on Bedrock for the browser agent.** This needs a small code change first (see the roadmap).
- **The YOLO vision endpoints** (`/api/vision/*`) on AWS. The dashboard doesn't use them.
- **Automatic deploys from GitHub,** and restoring the database from a backup.
- **A security review or penetration test.**

## Known limitations of the data

- **Coverage is partial.** A typical AWS run fills about a third of the 62 seat fields. Second- and third-row
  details, weights and massage functions are the most often missing.
- **`ERR` means "not found", not "absent".** No source stated the value. Don't count `ERR` as the feature
  missing.
- **The trim lineup isn't always confirmed.** The browser agent (Nova 2 Lite) often runs out of steps before
  finding a complete trim table. The run's notes then say the lineup is unverified.
- **Variants can mix.** For example, Equinox EV trims appeared among the gas Equinox's.
- **Other markets' pages can slip in.** Spanish subdomains (`es.chevrolet.com`) and country folders deep in an
  address get past the market filter. One Kia test run (298) stored a Mexican trim and peso price as US data,
  and still has to be deleted from RDS.
- **Model years follow the website.** A run for a year the manufacturer's site no longer shows stops with a
  note.
- **Review-site values are marked unofficial,** and only fill fields missing from official pages.
- **Sites change and some block automated reads.** From AWS addresses, most review sites refuse sitemap reads,
  so web search does the page finding. A site redesign can lower coverage until the capture code is adjusted.
- **Owner quotes are a small sample:** at most ten per vehicle, from public pages. They are not a measure of
  overall customer opinion.

## Known limitations of the platform

- **One task.** A deploy causes a few minutes of downtime, and runs in progress at that moment are marked
  failed.
- **Long requests time out after 60 seconds** (CloudFront). A slow picture search still finishes and saves on
  the server, and shows on the next click.
- **Costs are estimates.** Model and search costs are estimated per run. AgentCore Browser time isn't included;
  check AWS Cost Explorer for actual spend.
- **Deploys are manual** until the GitHub variable `CF_ID` is set (see [`devs/todo.md`](../devs/todo.md)).
- **Two copies of the data.** The older Render + Supabase stack still runs with its own data. The two have
  diverged since 2026-12-02.
- **Logs are kept 30 days** (CloudWatch). The database has 7-day automatic backups.

## Security and access

- **No login.** Anyone with the address can:
  - view all data;
  - **edit values**;
  - **start scrapes that cost money**.
- **No rate limits** on the API.
- **Edits are recorded** with a name and note, but the name isn't verified.
- **Secrets** are in AWS Secrets Manager and the task uses an IAM role, so there are no keys in the code or
  image.
- **The database** is private: reachable only from the app inside AWS.

Options to fix the access gap are in [`devs/migration.md`, Later: restricting access](../devs/migration.md#later-restricting-access).

## For legal review

- **Scraping:** the app reads public pages of manufacturers and review sites, and stores page text and quotes.
  Check the sites' terms of use for your intended use.
- **Owner quotes** come from public posts (Reddit, X, forums, reviews) and are stored with their links.
- **Pictures** are crops of manufacturer pages, owner's manuals and review sites, stored with their source.
  They are for internal reference, not publication.
- **AWS terms:** check the service terms for Bedrock and AgentCore Web Search, including any attribution of
  search results.
