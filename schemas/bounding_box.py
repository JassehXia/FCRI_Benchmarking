from pydantic import BaseModel


class BoundingBox(BaseModel):
    """
    Automotive interior component bounding box coordinates and classification.
    """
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
