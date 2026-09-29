"""
Backward-compatibility façade for services.interpretation.interpreter.
"""

from services.interpretation.interpreter import (
    interpret_staged_scrape,
    interpret_staging_entry,
    get_gemini_client,
    clean_payload_agnostic_json,
    prune_noise,
    cluster_records,
)

__all__ = [
    "interpret_staged_scrape",
    "interpret_staging_entry",
    "get_gemini_client",
    "clean_payload_agnostic_json",
    "prune_noise",
    "cluster_records",
]

