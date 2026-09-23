from typing import Optional
from pydantic import BaseModel, Field


class BoundingBoxItem(BaseModel):
    label: str = Field(description="Detected object class label")
    confidence: float = Field(description="Detection confidence score from 0.0 to 1.0")
    box: list[int] = Field(description="Pixel coordinates [x1, y1, x2, y2]")
    width: int = Field(description="Bounding box width in pixels")
    height: int = Field(description="Bounding box height in pixels")


class DetectionResponse(BaseModel):
    image_width: int
    image_height: int
    boxes: list[BoundingBoxItem]


class CropAndUploadResponse(BaseModel):
    raw_image_url: Optional[str] = None
    crop_image_url: str
    detected_box: BoundingBoxItem


class VisualInspectionResponse(BaseModel):
    feature_key: str
    spec_code: str
    confidence: float
    reasoning: str
    raw_image_url: Optional[str] = None
    crop_image_url: str
    detected_box: Optional[BoundingBoxItem] = None

