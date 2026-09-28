from typing import Optional, Literal
from pydantic import BaseModel, Field


class ParsedTargetIntent(BaseModel):
    intent: Literal["discover_roster", "scrape_vehicle"] = Field(
        description="Whether the prompt asks to discover a brand's lineup/models or target a specific vehicle model"
    )
    brand: Optional[str] = Field(None, description="The automotive brand / manufacturer name (e.g. 'Toyota', 'Kia', 'Subaru', 'Lucid', 'Genesis')")
    model: Optional[str] = Field(None, description="Specific vehicle model name (e.g. 'EV9', 'Camry', 'Outback', 'Air'). None if discovering an entire lineup")
    year: Optional[int] = Field(None, description="Model year if specified (e.g. 2025, 2026)")
    site_url: Optional[str] = Field(None, description="Any URL explicitly mentioned in the prompt")


class ScrapeAgentRequest(BaseModel):
    target: Optional[str] = Field(
        None,
        description="Natural language prompt or target (e.g. '2026 Camry', 'Kia EV9', 'Genesis line-up', 'https://...features')",
    )
    brand: Optional[str] = Field(None, description="Manufacturer brand e.g. 'Toyota', 'Kia', 'Subaru'")
    model: Optional[str] = Field(None, description="Specific vehicle model (e.g. 'Camry', 'EV9', 'Outback')")
    year: Optional[int] = Field(None, description="Model year (defaults to current/2026 if omitted)")
    site_url: Optional[str] = Field(
        None,
        description="Direct starting URL or specifications table URL for the vehicle",
    )
    allowed_domains: Optional[list[str]] = Field(
        None,
        description="Domain whitelist for browser-use navigation. Auto-derived from site_url if omitted.",
    )
    auto_interpret: bool = Field(
        True,
        description="Run Gemini interpretation directly into fcri_features after scraping (single-vehicle mode)",
    )


class DiscoverRosterRequest(BaseModel):
    brand: Optional[str] = Field("Toyota", description="Brand or manufacturer label (e.g. 'Toyota', 'Honda', 'Subaru')")
    site_url: Optional[str] = Field(
        None,
        description="Direct URL to scrape vehicle lineup from (e.g. 'https://www.toyota.com/all-vehicles/', 'https://hondanews.com/en-US/honda-automobiles')",
    )
    allowed_domains: Optional[list[str]] = Field(
        None,
        description="Domain whitelist for browser-use navigation. Auto-derived from site_url if omitted.",
    )
    stage_roster: bool = Field(
        True,
        description="Stage the scraped vehicle lineup into staging_scrapes with status='pending' (without interpretation)",
    )


class DiscoveredVehicleItem(BaseModel):
    maker: str
    model: str
    url: str


class DiscoverRosterResponse(BaseModel):
    status: str
    brand: str
    models_found: int
    roster: list[DiscoveredVehicleItem]
    staging_id: Optional[int] = None
    interpretation: str = "deferred"
