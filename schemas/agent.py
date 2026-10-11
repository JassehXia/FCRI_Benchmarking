from typing import Optional, Literal
from pydantic import BaseModel, Field


class CollectionRequest(BaseModel):
    brand: str = 'Toyota'
    model: str = 'Camry'
    market: Literal['US'] = 'US'
    segment: Optional[str] = Field(None, description='Vehicle class from the FCRI spreadsheet (e.g. MPV, HD3); saved to fcri_features.class')
    site_url: str = Field('https://www.toyota.com/camry/features/', description='Official page where the browser agent starts')
    official_domains: list[str] = Field(default_factory=list, description='Manufacturer hostnames; defaults to the site_url domain')
    years: list[int] = Field(default_factory=lambda: [2026], min_length=1, max_length=1)
    max_configurations: int = Field(20, ge=1, le=50)
    max_steps: int = Field(6, ge=4, le=80, description='Browser agent step budget for finding the official pages')
    total_timeout: int = Field(720, ge=120, le=1200, description='Seconds for the whole run')
    web_search: bool = Field(True, description='Search the web for fields the official pages do not answer')
    use_saved_route: bool = Field(True, description='Re-open pages an earlier run found instead of navigating again')
    fill_missing_only: bool = Field(True, description='Reuse matching saved captures and preserve supported existing fields')
    allow_paid_calls: bool = Field(True, description='False audits stored results and cached extractions without model or browser calls')
    max_model_calls: int = Field(20, ge=0, le=100, description='Shared call ceiling, not a dollar guarantee')
    browser_step_limit: int = Field(6, ge=1, le=80, description='Additional browser ceiling for incremental collection')
    retry_discovery: bool = Field(False, description='Browse again even if the previous attempt for this vehicle found no new trims')
    reconnaissance: bool = Field(True, description='Pre-flight Phase 0 multi-pillar discovery across OEM consumer, press kit, order guide, and editorial databases')
    gap_fill: bool = Field(False, description='With reuse_run_id: skip browsing and web-search the fields still missing, even if the trim inventory is unverified')
    keep_history: bool = Field(False, description='Keep older staging rows. By default a finished run replaces the older rows of the same scope, since it already holds their pages, readings and trims')
    reuse_run_id: Optional[int] = Field(None, ge=1, description='Re-read the official pages saved by that run; no browsing')
