"""
Autonomous Agent Services Subpackage.

Provides:
- Intent Parsing: `services.agent.intent`
- Tier 1 Discovery: `services.agent.discovery`
- Tier 2 Navigation & Worker: `services.agent.worker`
- Pipeline Orchestration: `services.agent.pipeline`
"""

from services.agent.intent import parse_target_intent
from services.agent.discovery import (
    discover_manufacturer_roster,
    get_domain_whitelist,
    DEFAULT_BRAND_PORTALS,
    BRAND_PORTALS,
)
from services.agent.worker import (
    scrape_vehicle_autonomous,
    MAX_NAVIGATION_STEPS,
    MAX_EXECUTION_TIMEOUT,
    NEGATIVE_ACTION_PATTERN,
)
from services.agent.pipeline import (
    run_autonomous_pipeline,
)

__all__ = [
    "parse_target_intent",
    "discover_manufacturer_roster",
    "get_domain_whitelist",
    "DEFAULT_BRAND_PORTALS",
    "BRAND_PORTALS",
    "scrape_vehicle_autonomous",
    "MAX_NAVIGATION_STEPS",
    "MAX_EXECUTION_TIMEOUT",
    "NEGATIVE_ACTION_PATTERN",
    "run_autonomous_pipeline",
]
