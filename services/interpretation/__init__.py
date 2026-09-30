"""
Interpretation Services Subpackage.

Provides:
- LLM Normalization & Feature Extraction: `services.interpretation.interpreter`
- Row-Level LLM Explanation: `services.interpretation.interpret`
- Seating Feature Taxonomy & Field Rules: `services.interpretation.seat_fields`
- Robust Schema JSON Output: `services.interpretation.json_output`
- Staging Scrapes Management: `services.interpretation.staging`
"""

from services.interpretation.interpreter import (
    interpret_staged_scrape,
    interpret_staging_entry,
    get_gemini_client,
    clean_payload_agnostic_json,
    prune_noise,
    cluster_records,
)
from services.interpretation.interpret import (
    extract_facts,
    identify_columns,
    identify_trims,
    interpret_rows,
)
from services.interpretation.seat_fields import (
    FIELDS,
    DICTIONARY,
    EQUIPMENT,
    DEPENDS_ON,
    seat_rows,
    definitions,
    NA,
    ERR,
    NUMERIC,
    NOT_RESEARCHED,
)
from services.interpretation.json_output import parse_output
from services.interpretation.staging import (
    insert_staging_scrape,
)

__all__ = [
    "interpret_staged_scrape",
    "interpret_staging_entry",
    "get_gemini_client",
    "clean_payload_agnostic_json",
    "prune_noise",
    "cluster_records",
    "extract_facts",
    "identify_columns",
    "identify_trims",
    "interpret_rows",
    "FIELDS",
    "DICTIONARY",
    "EQUIPMENT",
    "DEPENDS_ON",
    "seat_rows",
    "definitions",
    "NA",
    "ERR",
    "NUMERIC",
    "NOT_RESEARCHED",
    "parse_output",
    "insert_staging_scrape",
]
