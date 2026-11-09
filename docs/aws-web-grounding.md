# Activate AWS search for seating feedback

The application already supports Amazon Nova web grounding for discovering
verbatim source pages. Leave `VERBATIM_SEARCH_PROVIDER=public` until the new
AWS account is provisioned. No new dependency, database migration, or frontend
change is needed to activate this discovery backend. The existing
`migrations/vehicle_verbatims.sql` is still required to store quotes.

## Account setup

1. Configure the backend's AWS credentials using its existing credential chain:
   an IAM role, an AWS profile, or server-side environment variables. For temporary
   credentials, set all three of `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and
   `AWS_SESSION_TOKEN`. Remove stale environment credentials when switching to a
   role or profile; they take precedence. Never put credentials in frontend variables.
2. Use `AWS_REGION=us-east-1` and enable access to
   `us.amazon.nova-2-lite-v1:0`. The role needs `bedrock:InvokeModel` for the
   inference profile and its underlying foundation-model resources. Keep access
   to the existing browser, extraction, and vision models as well.
3. Add the following grounding permission to that role, replacing `ACCOUNT_ID`:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{
       "Effect": "Allow",
       "Action": "bedrock:InvokeTool",
       "Resource": "arn:aws:bedrock::ACCOUNT_ID:system-tool/amazon.nova_grounding"
     }]
   }
   ```

   This is the additional tool permission, not a complete model invocation policy.
   Account policies and organization SCPs must also allow it. AWS documents US
   regional/profile restrictions and an `aws:requestedRegion` value of
   `unspecified` for grounding, which region restrictions may need to accommodate.
   See [AWS Nova web grounding documentation](https://docs.aws.amazon.com/nova/latest/nova2-userguide/web-grounding.html).

## Activate

Set these backend variables in `.env` locally, or in the hosting environment:

```dotenv
AWS_REGION=us-east-1
LLM_SEARCH_MODEL=us.amazon.nova-2-lite-v1:0
VERBATIM_SEARCH_PROVIDER=bedrock
WEB_GROUNDING=0
```

Restart the backend after changing credentials or configuration. For Render,
change `VERBATIM_SEARCH_PROVIDER` in the service environment and redeploy;
`render.yaml` intentionally retains `public` as the initial default. Credentials
remain secret environment settings. Set `WEB_GROUNDING=1` only if you also want
the existing optional grounded specification search.

Normal frontend scrapes with feedback collection and web search enabled will use
the new backend automatically. CLI callers use the same environment. Disabled
web search, audit mode, and explicit saved-run reuse still prevent automatic
discovery. Explicit source URLs and eligible captures remain usable.

## Runtime behavior and limits

- A single grounded request searches for Reddit, X/Twitter, forums, owner reviews,
  and independent reviews. Only eligible cited public URLs are passed to the
  existing browser capture flow; generated answers and search snippets cannot
  supply saved quotes.
- Search uses one tracked model call inside the existing three-call feedback
  allowance and overall run ceiling. If fewer than two calls remain, use public
  discovery to leave a call for extraction. Existing deadlines still bound the phase.
- If grounding fails or returns no eligible citations, public discovery is tried.
  Scrape progress records the provider or fallback reason. Provider configuration
  errors are reported without switching to a different paid service.
- Existing page limits, exact-year evidence, quote validation, deduplication,
  source links, and independent specification outcomes remain in effect.
- Search cannot guarantee access to Reddit/X or other protected pages. Blocked,
  inaccessible, or login-required pages are skipped. Supplied public URLs remain
  useful when discovery finds no accessible sources.
- Grounding has additional AWS charges. The dashboard's token-based cost estimate
  does **not** include grounding tool charges; use AWS billing for actual spend.
  One tracked request can involve multiple searches inside AWS.

## First live run and rollback

Once credentials and permissions are ready, run a normal bounded vehicle scrape
from the frontend. Check the separate seating-feedback outcome and discovery
notes, and inspect saved quotes and source links in Voice of Customer. An empty
result should explain source access or evidence failures; it does not imply a
specification failure. No paid readiness probe runs automatically.

To revert discovery, set `VERBATIM_SEARCH_PROVIDER=public` and restart the backend.
Saved quotes and specifications are retained. Keep `WEB_GROUNDING=0` if reverting
grounded specification search too.
