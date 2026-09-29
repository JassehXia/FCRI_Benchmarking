"""
Services Root Package.

Organized into modular subpackages:
- `services.agent`: Autonomous agent intent parsing, discovery, worker, and pipeline.
- `services.scraping`: Agnostic DOM Harvester and OEM web scrapers.
- `services.interpretation`: LLM semantic normalization and feature extraction.
- `services.vision`: YOLO-World localization and Gemini multimodal control verification.
- `services.storage`: Supabase S3 media streaming and CDN operations.
"""

from services import agent, scraping, interpretation, vision, storage

__all__ = [
    "agent",
    "scraping",
    "interpretation",
    "vision",
    "storage",
]
