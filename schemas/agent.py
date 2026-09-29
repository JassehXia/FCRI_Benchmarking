from typing import Literal
from pydantic import BaseModel, Field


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
    reuse_run_id: int | None = Field(None, ge=1, description='Re-read the official pages saved by that run; no browsing')
