from typing import Optional
from pydantic import BaseModel, Field
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright


class ScrapePayload(BaseModel):
    source_url: str = Field(description="Exact URL scraped from the OEM portal")
    raw_text_payload: str = Field(description="Raw, unparsed text extracted from the page")
    raw_html_snapshot: Optional[str] = Field(default=None, description="Optional raw HTML snapshot")
    target_label: Optional[str] = Field(default=None, description="Optional vehicle or portal label")

