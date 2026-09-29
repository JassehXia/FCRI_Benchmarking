"""
Vision Verification Services Subpackage.

Provides:
- Open-Vocabulary Detection & Gemini Multimodal Inspection: `services.vision.detector`
"""

from services.vision.detector import (
    verify_cabin_seating_controls,
    detect_interior_components,
    inspect_crop_with_gemini,
    crop_region,
    get_yolo_world_model,
)

__all__ = [
    "verify_cabin_seating_controls",
    "detect_interior_components",
    "inspect_crop_with_gemini",
    "crop_region",
    "get_yolo_world_model",
]
