from __future__ import annotations

import io
import os
import base64
import logging
from typing import TYPE_CHECKING, Optional, Union
from PIL import Image
if TYPE_CHECKING:
    from ultralytics import YOLOWorld

from schemas.bounding_box import BoundingBox
from schemas.vision import FeatureVisualInspection

logger = logging.getLogger(__name__)


def get_gemini_client():
    from google import genai
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise ValueError("GEMINI_API_KEY is not configured in .env")
    return genai.Client(api_key=api_key)

DEFAULT_INTERIOR_CLASSES = [
    "car seat adjustment switch",
    "car seat control buttons",
    "door seat memory buttons",
    "car seat cushion",
    "car seat headrest",
]


# Lazy global YOLO-World model instance
_yolo_world_model: Optional[YOLOWorld] = None


def get_yolo_world_model(weights_path: str = "yolov8s-world.pt") -> YOLOWorld:
    global _yolo_world_model
    if _yolo_world_model is None:
        from ultralytics import YOLOWorld

        _yolo_world_model = YOLOWorld(weights_path)
    return _yolo_world_model


def detect_interior_components(
    image: Union[Image.Image, str],
    target_classes: Optional[list[str]] = None,
    conf_threshold: float = 0.12,
) -> list[BoundingBox]:
    """
    Stage 1 Localization: Uses open-vocabulary YOLO-World to detect
    specific automotive interior components (switchpacks, memory buttons, etc.).
    Raises RuntimeError if YOLO detection fails.
    """
    if isinstance(image, str):
        pil_img = Image.open(image).convert("RGB")
    else:
        pil_img = image.convert("RGB")

    classes_to_detect = target_classes or DEFAULT_INTERIOR_CLASSES
    try:
        model = get_yolo_world_model()
        model.set_classes(classes_to_detect)
        results = model.predict(pil_img, conf=conf_threshold, verbose=False)
    except Exception as e:
        raise RuntimeError(f"YOLO-World component detection failed: {e}") from e

    boxes: list[BoundingBox] = []

    if results and len(results) > 0:
        result = results[0]
        for box in result.boxes:
            coords = box.xyxy[0].tolist()
            cls_idx = int(box.cls[0].item())
            label = classes_to_detect[cls_idx] if cls_idx < len(classes_to_detect) else "component"
            conf = float(box.conf[0].item())

            boxes.append(
                BoundingBox(
                    label=label,
                    confidence=round(conf, 3),
                    x1=int(coords[0]),
                    y1=int(coords[1]),
                    x2=int(coords[2]),
                    y2=int(coords[3]),
                )
            )

    return boxes


def crop_region(
    image: Union[Image.Image, str],
    box: BoundingBox,
    padding_pct: float = 0.15,
) -> Image.Image:
    """
    Crops a high-resolution bounding box with proportional context padding.
    """
    if isinstance(image, str):
        pil_img = Image.open(image).convert("RGB")
    else:
        pil_img = image.convert("RGB")

    w, h = pil_img.size
    box_w = box.width
    box_h = box.height

    pad_x = int(box_w * padding_pct)
    pad_y = int(box_h * padding_pct)

    crop_x1 = max(0, box.x1 - pad_x)
    crop_y1 = max(0, box.y1 - pad_y)
    crop_x2 = min(w, box.x2 + pad_x)
    crop_y2 = min(h, box.y2 + pad_y)

    return pil_img.crop((crop_x1, crop_y1, crop_x2, crop_y2))


FEATURE_INSPECTION_PROMPTS = {
    "dr_lumbar": (
        "Inspect this cropped seat control switchpack. "
        "Look for the lumbar adjustment switch on the seat shield. "
        "Rules:\n"
        "- If there is a 4-way circular disk with 4 directional arrows (in/out/up/down), output detected_value='4WAY'.\n"
        "- If there is a 2-way horizontal or vertical toggle switch, output detected_value='2WAY'.\n"
        "- If no lumbar switch is visible, output detected_value='NA'."
    ),
    "dr_recline": (
        "Inspect this cropped seat control region. "
        "Determine if the seat controls are electric power switches or manual levers. "
        "Rules:\n"
        "- If longitudinal horizontal and vertical power switch toggles are visible, output detected_value='PWR'.\n"
        "- If a manual ratcheting lever or hand-wheel is visible, output detected_value='MAN'.\n"
        "- If not visible, output detected_value='NA'."
    ),
    "dr_memory": (
        "Inspect this cropped door panel / seat valance control cluster. "
        "Look for numbered seat memory position buttons (e.g. 'SET', '1', '2'). "
        "Rules:\n"
        "- If memory buttons are clearly visible, output detected_value='O'.\n"
        "- If absent or not visible, output detected_value='NA'."
    ),
    "dr_cush_ext": (
        "Inspect the front thigh bolster / cushion edge of the seat. "
        "Look for a manual pull-out thigh extension handle or power cushion extension switch. "
        "Rules:\n"
        "- If a cushion extension is visible, output detected_value='PWR' or 'MAN'.\n"
        "- If absent or continuous smooth cushion, output detected_value='NA'."
    ),
}


def inspect_crop_with_gemini(
    crop_image: Union[Image.Image, bytes],
    feature_key: str,
    custom_instruction: Optional[str] = None,
) -> FeatureVisualInspection:
    """
    Stage 2 Fine-Grained Multimodal Inspection: Feeds the lossless cropped patch
    to Gemini 2.5 Flash with a targeted micro-prompt to deduce the exact spec code.
    """
    if isinstance(crop_image, bytes):
        pil_crop = Image.open(io.BytesIO(crop_image)).convert("RGB")
    else:
        pil_crop = crop_image.convert("RGB")

    prompt = custom_instruction or FEATURE_INSPECTION_PROMPTS.get(
        feature_key,
        f"Inspect this cropped automotive interior component for feature '{feature_key}'. "
        f"Determine its spec code, confidence, and reasoning."
    )

    client = get_gemini_client()
    system_instruction = (
        "You are an expert automotive interior seating benchmarking engineer for Honda FCRI. "
        "Analyze the provided high-resolution crop of the vehicle interior component. "
        "Examine the physical buttons, switch shapes, symbols, and mechanisms carefully to answer the question."
    )

    provider = os.getenv("LLM_PROVIDER", "litellm").lower().strip()
    if provider == "litellm":
        try:
            from openai import OpenAI
            base_url = os.getenv("LITELLM_BASE_URL", "https://litellm.cloud.osu.edu/v1")
            api_key = os.getenv("LITE_LLM_API_KEY", "").strip()
            model = os.getenv("LITELLM_MODEL", "gpt-4.1-mini-2025-04-14")
            buffered = io.BytesIO()
            pil_crop.save(buffered, format="JPEG")
            img_b64 = base64.b64encode(buffered.getvalue()).decode("utf-8")

            client = OpenAI(base_url=base_url, api_key=api_key)
            res = client.beta.chat.completions.parse(
                model=model,
                messages=[
                    {"role": "system", "content": system_instruction},
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {
                                "type": "image_url",
                                "image_url": {"url": f"data:image/jpeg;base64,{img_b64}"},
                            },
                        ],
                    },
                ],
                response_format=FeatureVisualInspection,
                temperature=0.0,
            )
            if res.choices[0].message.parsed:
                return res.choices[0].message.parsed
        except Exception as e:
            logger.warning(f"LiteLLM vision crop inspection notice: {e}. Falling back to Gemini...")

    client = get_gemini_client()
    vision_model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
    response = client.models.generate_content(
        model=vision_model,
        contents=[pil_crop, prompt],
        config={
            "response_mime_type": "application/json",
            "response_schema": FeatureVisualInspection,
            "system_instruction": system_instruction,
            "temperature": 0.0,
        },
    )

    return response.parsed


def verify_cabin_seating_controls(
    image_source: Union[str, bytes, Image.Image],
    maker: str,
    model: str,
    year: int,
    bucket_name: str = "vehicle-media",
    raise_on_error: bool = False,
) -> dict[str, Any]:
    """
    Two-Stage Vision Pipeline:
    1. Runs YOLO-World to detect seating switchpacks / control clusters.
    2. Crops high-resolution region and saves to Supabase Storage: crops/{maker}/{model}/{year}/...
    3. Runs multimodal Gemini inspection on the crop for 'dr_lumbar' and 'dr_recline'.
    4. Returns inspection audit details for embedding in fcri_features.provenance.
    Returns explicit error details if detection or processing fails.
    """
    import time
    import httpx
    import logging
    from services.storage import upload_image

    logger = logging.getLogger(__name__)

    try:
        pil_img: Image.Image
        if isinstance(image_source, str):
            if image_source.startswith("http://") or image_source.startswith("https://"):
                resp = httpx.get(image_source, timeout=15.0)
                resp.raise_for_status()
                pil_img = Image.open(io.BytesIO(resp.content)).convert("RGB")
            else:
                pil_img = Image.open(image_source).convert("RGB")
        elif isinstance(image_source, bytes):
            pil_img = Image.open(io.BytesIO(image_source)).convert("RGB")
        else:
            pil_img = image_source.convert("RGB")
    except Exception as e:
        err_msg = f"Failed to load image for visual verification ({maker} {model}): {e}"
        logger.error(err_msg)
        if raise_on_error:
            raise RuntimeError(err_msg) from e
        return {"status": "error", "error": err_msg, "verified": False}

    try:
        boxes = detect_interior_components(pil_img)
    except Exception as e:
        err_msg = f"YOLO detection error ({maker} {model}): {e}"
        logger.error(err_msg)
        if raise_on_error:
            raise RuntimeError(err_msg) from e
        return {"status": "error", "error": err_msg, "verified": False}

    if not boxes:
        err_msg = f"No seating control components detected by YOLO-World in image for {maker} {model} ({year})."
        logger.warning(err_msg)
        if raise_on_error:
            raise ValueError(err_msg)
        return {"status": "error", "error": err_msg, "verified": False}

    try:
        # Pick the highest-confidence switchpack or seat control
        best_box = max(boxes, key=lambda b: b.confidence)
        cropped = crop_region(pil_img, best_box, padding_pct=0.15)

        # Upload crop to Supabase Storage
        timestamp = int(time.time())
        crop_buf = io.BytesIO()
        cropped.save(crop_buf, format="JPEG", quality=95)
        crop_dest = f"crops/{maker.lower()}/{model.lower()}/{year}/switchpack_{timestamp}.jpg"
        crop_url = upload_image(crop_buf.getvalue(), crop_dest, bucket_name=bucket_name)

        # Inspect lumbar and recline
        lumbar_inspection = inspect_crop_with_gemini(cropped, "dr_lumbar")
        recline_inspection = inspect_crop_with_gemini(cropped, "dr_recline")

        return {
            "status": "success",
            "verified": True,
            "crop_url": crop_url,
            "box": best_box.box_coordinates,
            "box_label": best_box.label,
            "confidence": best_box.confidence,
            "inspections": {
                "dr_lumbar": lumbar_inspection.model_dump(),
                "dr_recline": recline_inspection.model_dump(),
            },
        }
    except Exception as e:
        err_msg = f"Visual inspection failed for {maker} {model}: {e}"
        logger.error(err_msg)
        if raise_on_error:
            raise RuntimeError(err_msg) from e
        return {"status": "error", "error": err_msg, "verified": False}
