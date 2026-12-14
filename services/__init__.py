"""
Services:
- `services.agent`: one seat collection run (`seat_pipeline`), the browser agent and page capture (`browsing`),
  finding pages (`recon`, `web_search`), reuse of earlier runs (`reuse`), owner quotes (`verbatims*`)
- `services.browser`: browser runtime (local Chromium or AgentCore) and the browser agent's model adapter
- `services.interpretation`: reading pages into seat fields, the field definitions (`seat_fields`), markets and
  languages (`locales`), currencies
- `services.llm`: the one model client (Bedrock or the LiteLLM gateway) and the per-run cost tracker
- `services.media`: the feature picture finder
- `services.scraping`: turning captured pages into text and tables
- `services.storage`: picture storage (S3 on AWS, else Supabase Storage)
- `services.validation`: URL and quote checks
- `services.vision`: YOLO seat-part detection (the `/api/vision` endpoints)
"""
