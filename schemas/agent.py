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


class CollectionRequest(BaseModel):
    brand: str = 'Toyota'
    model: str = 'Camry'
    market: Literal['US'] = 'US'
    site_url: str = Field('https://www.toyota.com/camry/features/', description='Official page where the browser agent starts')
    official_domains: list[str] = Field(default_factory=list, description='Manufacturer hostnames; defaults to the site_url domain')
    years: list[int] = Field(default_factory=lambda: [2026], min_length=1, max_length=1)
    max_configurations: int = Field(20, ge=1, le=50)
    max_steps: int = Field(45, ge=5, le=80, description='Browser agent step budget for finding the official pages')
    total_timeout: int = Field(720, ge=120, le=1200, description='Seconds for the whole run')
    web_search: bool = Field(True, description='Search the web for fields the official pages do not answer')
    use_saved_route: bool = Field(True, description='Re-open pages an earlier run found instead of navigating again')
    reuse_run_id: Optional[int] = Field(None, ge=1, description='Re-read the official pages saved by that run; no browsing')
