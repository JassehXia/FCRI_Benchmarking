"""
Services Root Package.

Organized into modular subpackages:
- `services.agent`: Autonomous agent intent parsing, discovery, worker, seat pipeline, browsing, and search.
- `services.browser`: Playwright browser runtime, profiles, and browser LLM wrappers.
- `services.interpretation`: LLM semantic normalization, row interpretation, seat taxonomy, and schema parsing.
- `services.llm`: LiteLLM OSU gateway client and model extraction utilities.
- `services.scraping`: Agnostic DOM Harvester, table cell capture, and OEM scrapers.
- `services.storage`: Supabase S3 media streaming and CDN operations.
- `services.validation`: URL and quote validation utilities.
- `services.vision`: YOLO-World localization and multimodal control verification.
"""

from services import (
    agent,
    browser,
    interpretation,
    llm,
    scraping,
    storage,
    validation,
    vision,
)

# Backward-compatibility module aliases
browsing = agent.browsing
web_search = agent.web_search
seat_pipeline = agent.seat_pipeline
seat_fields = interpretation.seat_fields
interpret = interpretation.interpret
page_capture = scraping.page_capture
llm_service = llm.client
browser_runtime = browser.runtime
browser_llm = browser.browser_llm
validation_service = validation.validator
json_output = interpretation.json_output

__all__ = [
    "agent",
    "browser",
    "interpretation",
    "llm",
    "scraping",
    "storage",
    "validation",
    "vision",
    "browsing",
    "web_search",
    "seat_pipeline",
    "seat_fields",
    "interpret",
    "page_capture",
    "llm_service",
    "browser_runtime",
    "browser_llm",
    "validation_service",
    "json_output",
]
