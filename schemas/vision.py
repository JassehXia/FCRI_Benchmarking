from typing import Optional
from pydantic import BaseModel, Field

from schemas.bounding_box import BoundingBox


class FeatureVisualInspection(BaseModel):
    feature_key: str = Field(description="The FCRI benchmark feature column (e.g. dr_lumbar, dr_recline, dr_memory)")
    detected_value: str = Field(description="Normalized spec code: 'PWR', 'MAN', '4WAY', '2WAY', 'O', 'NA'")
    confidence: float = Field(description="Model confidence from 0.0 to 1.0", ge=0.0, le=1.0)
    visible: bool = Field(description="Whether the target component is clearly visible in the crop")
    reasoning: str = Field(description="Visual reasoning describing what components, icons, or switches are visible")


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
