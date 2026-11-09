import asyncio
import io
import uuid
from typing import Optional
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from PIL import Image

from schemas.vision import (
    BoundingBoxItem,
    DetectionResponse,
    CropAndUploadResponse,
    VisualInspectionResponse,
)
from schemas.bounding_box import BoundingBox
from services.storage import upload_image, get_public_url, download_image
from services.vision import (
    detect_interior_components,
    crop_region,
    inspect_crop_with_gemini,
)

router = APIRouter(
    prefix="/api/vision",
    tags=["Vision & Detection"],
)


def _load_image_from_bytes(data: bytes) -> Image.Image:
    try:
        return Image.open(io.BytesIO(data)).convert("RGB")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid image format: {str(e)}")


@router.post("/detect", response_model=DetectionResponse)
async def detect_bounding_boxes(
    file: UploadFile = File(..., description="Image file to analyze"),
    conf_threshold: float = Form(0.12, description="Confidence threshold for YOLO-World"),
):
    """
    Runs YOLO-World (with Gemini spatial grounding fallback) on an uploaded image
    to locate seating controls, switchpacks, memory buttons, and cushion features.
    """
    image_bytes = await file.read()
    pil_img = _load_image_from_bytes(image_bytes)
    w, h = pil_img.size

    boxes = await asyncio.to_thread(detect_interior_components, pil_img, conf_threshold=conf_threshold)

    box_items = [
        BoundingBoxItem(
            label=b.label,
            confidence=b.confidence,
            box=b.box_coordinates,
            width=b.width,
            height=b.height,
        )
        for b in boxes
    ]

    return DetectionResponse(
        image_width=w,
        image_height=h,
        boxes=box_items,
    )


@router.post("/detect-and-crop", response_model=CropAndUploadResponse)
async def detect_and_crop(
    file: UploadFile = File(..., description="Image file containing seating controls"),
    padding_pct: float = Form(0.15, description="Proportional context padding"),
    storage_folder: str = Form("uploads", description="Folder in vehicle-media bucket"),
):
    """
    Detects the primary seat adjustment switchpack, crops the high-resolution patch,
    uploads both raw image and crop to Supabase Storage, and returns public URLs.
    """
    image_bytes = await file.read()
    pil_img = _load_image_from_bytes(image_bytes)

    boxes = await asyncio.to_thread(detect_interior_components, pil_img)
    if not boxes:
        raise HTTPException(
            status_code=404,
            detail="No seating control components detected in the provided image.",
        )

    # Select the highest-confidence control region
    best_box = max(boxes, key=lambda b: b.confidence)
    cropped_img = crop_region(pil_img, best_box, padding_pct=padding_pct)

    # Upload raw image to Supabase
    file_id = uuid.uuid4().hex[:8]
    raw_dest = f"{storage_folder}/raw_{file_id}.jpg"
    raw_url = await asyncio.to_thread(upload_image, image_bytes, raw_dest, bucket_name="vehicle-media")

    # Upload crop to Supabase
    crop_buf = io.BytesIO()
    cropped_img.save(crop_buf, format="JPEG", quality=95)
    crop_dest = f"{storage_folder}/crop_{file_id}.jpg"
    crop_url = await asyncio.to_thread(upload_image, crop_buf.getvalue(), crop_dest, bucket_name="vehicle-media")

    return CropAndUploadResponse(
        raw_image_url=raw_url,
        crop_image_url=crop_url,
        detected_box=BoundingBoxItem(
            label=best_box.label,
            confidence=best_box.confidence,
            box=best_box.box_coordinates,
            width=best_box.width,
            height=best_box.height,
        ),
    )


@router.post("/inspect", response_model=VisualInspectionResponse)
async def inspect_feature_visually(
    file: UploadFile = File(..., description="Image file containing seating controls"),
    feature_key: str = Form("dr_lumbar", description="Target FCRI feature: dr_lumbar, dr_recline, dr_memory, dr_cush_ext"),
):
    """
    Two-Stage Visual Inspection:
    1. Detects & crops the high-resolution switchpack or control cluster.
    2. Uploads crops to Supabase Storage for audit proof.
    3. Prompts Gemini 2.5 Flash on the crop to deduce the exact FCRI spec code.
    """
    image_bytes = await file.read()
    pil_img = _load_image_from_bytes(image_bytes)

    boxes = await asyncio.to_thread(detect_interior_components, pil_img)
    if not boxes:
        raise HTTPException(
            status_code=404,
            detail="Could not detect seating components to inspect.",
        )

    best_box = max(boxes, key=lambda b: b.confidence)
    cropped_img = crop_region(pil_img, best_box, padding_pct=0.15)

    # Upload crop to Supabase Storage
    file_id = uuid.uuid4().hex[:8]
    crop_dest = f"inspections/crop_{file_id}.jpg"
    crop_buf = io.BytesIO()
    cropped_img.save(crop_buf, format="JPEG", quality=95)
    crop_url = await asyncio.to_thread(upload_image, crop_buf.getvalue(), crop_dest, bucket_name="vehicle-media")

    # Upload raw image
    raw_dest = f"inspections/raw_{file_id}.jpg"
    raw_url = await asyncio.to_thread(upload_image, image_bytes, raw_dest, bucket_name="vehicle-media")

    # Stage 2: Multimodal inspection on the crop
    inspection = await asyncio.to_thread(inspect_crop_with_gemini, cropped_img, feature_key=feature_key)

    return VisualInspectionResponse(
        feature_key=feature_key,
        spec_code=inspection.detected_value,
        confidence=inspection.confidence,
        reasoning=inspection.reasoning,
        raw_image_url=raw_url,
        crop_image_url=crop_url,
        detected_box=BoundingBoxItem(
            label=best_box.label,
            confidence=best_box.confidence,
            box=best_box.box_coordinates,
            width=best_box.width,
            height=best_box.height,
        ),
    )

