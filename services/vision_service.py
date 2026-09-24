from __future__ import annotations

import io
from typing import TYPE_CHECKING, Optional, Union
from PIL import Image
from pydantic import BaseModel, Field
if TYPE_CHECKING:
    from ultralytics import YOLOWorld
from services.interpretation_service import get_gemini_client

DEFAULT_INTERIOR_CLASSES = [
    "car seat adjustment switch",
    "car seat control buttons",
    "door seat memory buttons",
    "car seat cushion",
    "car seat headrest",
]


class BoundingBox(BaseModel):
    label: str
    confidence: float
    x1: int
    y1: int
    x2: int
    y2: int

    @property
    def width(self) -> int:
        return max(0, self.x2 - self.x1)

    @property
    def height(self) -> int:
        return max(0, self.y2 - self.y1)

    @property
    def box_coordinates(self) -> list[int]:
        return [self.x1, self.y1, self.x2, self.y2]


class FeatureVisualInspection(BaseModel):
    feature_key: str = Field(description="The FCRI benchmark feature column (e.g. dr_lumbar, dr_recline, dr_memory)")
    detected_value: str = Field(description="Normalized spec code: 'PWR', 'MAN', '4WAY', '2WAY', 'O', 'NA'")
    confidence: float = Field(description="Model confidence from 0.0 to 1.0", ge=0.0, le=1.0)
    visible: bool = Field(description="Whether the target component is clearly visible in the crop")
    reasoning: str = Field(description="Visual reasoning describing what components, icons, or switches are visible")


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
    """
    if isinstance(image, str):
        pil_img = Image.open(image).convert("RGB")
    else:
        pil_img = image.convert("RGB")

    classes_to_detect = target_classes or DEFAULT_INTERIOR_CLASSES
    model = get_yolo_world_model()
    model.set_classes(classes_to_detect)

    results = model.predict(pil_img, conf=conf_threshold, verbose=False)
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

    if not boxes:
        # Fallback to zero-shot Gemini spatial grounding
        grounded_box = detect_with_gemini_grounding(pil_img)
        if grounded_box:
            boxes.append(grounded_box)

    return boxes


def detect_with_gemini_grounding(
    image: Union[Image.Image, str],
    target_description: str = "driver seat adjustment control switchpack or buttons",
) -> Optional[BoundingBox]:
    """
    Zero-shot multimodal spatial grounding using Gemini 2.5 Flash.
    Returns normalized bounding box coordinates converted to pixel space.
    """
    import json
    if isinstance(image, str):
        pil_img = Image.open(image).convert("RGB")
    else:
        pil_img = image.convert("RGB")

    w, h = pil_img.size
    prompt = (
        f"Locate the {target_description} in this image. "
        "Return the 2D bounding box as normalized integers from 0 to 1000 in format [ymin, xmin, ymax, xmax]. "
        "Return ONLY the 4 numbers as a JSON array like: [ymin, xmin, ymax, xmax]."
    )

    client = get_gemini_client()
    try:
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=[pil_img, prompt],
        )
        text = response.text.strip().replace("```json", "").replace("```", "").strip()
        coords = json.loads(text)
        if isinstance(coords, list) and len(coords) == 4:
            ymin, xmin, ymax, xmax = [float(c) for c in coords]
            return BoundingBox(
                label=target_description,
                confidence=0.95,
                x1=int((xmin / 1000.0) * w),
                y1=int((ymin / 1000.0) * h),
                x2=int((xmax / 1000.0) * w),
                y2=int((ymax / 1000.0) * h),
            )
    except Exception:
        pass
    return None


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

    response = client.models.generate_content(
        model="gemini-2.5-flash",
        contents=[pil_crop, prompt],
        config={
            "response_mime_type": "application/json",
            "response_schema": FeatureVisualInspection,
            "system_instruction": system_instruction,
            "temperature": 0.0,
        },
    )

    return response.parsed
