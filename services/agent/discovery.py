"""
Agent Discovery Service: Tier 1 High-Level Site Roster Discovery ("The Net").

Casts a wide net across a manufacturer's lineup or portal page to discover
active vehicle models and their overview URLs dynamically via PlaywrightDOMHarvester.
Zero hardcoded vehicle model lists.
"""

import os
import re
import logging
import asyncio
from urllib.parse import urlparse, urljoin
from typing import Optional, Any

from services.scraping.dom_extractor import PlaywrightDOMHarvester

logger = logging.getLogger(__name__)

DEFAULT_BRAND_PORTALS = {
    "toyota": {
        "name": "Toyota",
        "root_url": "https://www.toyota.com",
        "all_vehicles_url": "https://www.toyota.com/all-vehicles/",
        "allowed_domains": ["toyota.com", "www.toyota.com"],
        "default_specs_path": "{model}/features/",
    },
    "honda": {
        "name": "Honda",
        "root_url": "https://hondanews.com/en-US/honda-automobiles",
        "all_vehicles_url": "https://hondanews.com/en-US/honda-automobiles",
        "allowed_domains": ["honda.com", "automobiles.honda.com", "hondanews.com"],
        "default_specs_path": "channels/honda-{model}",
    },
}
# Backward compatibility alias
BRAND_PORTALS = DEFAULT_BRAND_PORTALS


def get_domain_whitelist(url: str, custom_domains: Optional[list[str]] = None) -> list[str]:
    """
    Derives allowed domain whitelist from a target URL and merges any user-provided domains.
    """
    domains = set(custom_domains or [])
    if url:
        parsed = urlparse(url)
        host = parsed.netloc.split(":")[0]  # strip port
        if host:
            domains.add(host)
            # Add base domain (e.g. toyota.com from www.toyota.com)
            parts = host.split(".")
            if len(parts) >= 2:
                base_domain = ".".join(parts[-2:])
                domains.add(base_domain)
    return list(domains)


async def discover_manufacturer_roster(
    brand: str = "Toyota",
    site_url: Optional[str] = None,
    allowed_domains: Optional[list[str]] = None,
) -> list[dict[str, str]]:
    """
    Tier 1 Discovery: Casts a wide net across a manufacturer's 'All Vehicles' or lineup portal
    to discover active vehicle models and their overview URLs.
    Scope is focused strictly on scraping and returning the discovered lineup.
    
    If site_url is provided, navigates directly to user's specified site.
    Uses dynamic DOM card and anchor heuristics (no hardcoded model lists).
    """
    from playwright.async_api import async_playwright

    brand_key = brand.lower().strip()
    config = DEFAULT_BRAND_PORTALS.get(brand_key, {})

    if site_url:
        target_url = site_url
        maker_name = brand
        whitelist = get_domain_whitelist(site_url, allowed_domains)
    else:
        preset = config or DEFAULT_BRAND_PORTALS["toyota"]
        target_url = preset["all_vehicles_url"]
        maker_name = preset.get("name", brand)
        whitelist = allowed_domains or preset.get("allowed_domains", [])

    logger.info(f"[Tier 1 Discovery] Scraping vehicle lineup from: {target_url} (maker: {maker_name})")
    results: list[dict[str, str]] = []

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=True,
            args=["--disable-blink-features=AutomationControlled", "--no-sandbox"],
        )
        context = await browser.new_context(
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            viewport={"width": 1280, "height": 800},
            locale="en-US",
        )
        page = await context.new_page()

        try:
            await page.goto(target_url, wait_until="domcontentloaded", timeout=30000)
            await asyncio.sleep(2)  # Allow dynamic vehicle tiles to render

            # Dynamic, model-agnostic DOM card & anchor extraction via PlaywrightDOMHarvester
            extracted_items = await PlaywrightDOMHarvester.extract_lineup_anchors(page)

            seen_models = set()
            for item in extracted_items:
                raw_href = item["href"]
                full_url = urljoin(target_url, raw_href)
                model_name = item["model"]

                # Clean brand prefix if model starts with brand name (e.g. "Toyota Camry" -> "Camry")
                clean_model_name = re.sub(rf"^{re.escape(maker_name)}\s+", "", model_name, flags=re.IGNORECASE).strip()
                if clean_model_name and clean_model_name.lower() not in seen_models:
                    seen_models.add(clean_model_name.lower())
                    results.append({
                        "maker": maker_name,
                        "model": clean_model_name,
                        "url": full_url,
                    })

        except Exception as e:
            logger.error(f"[Tier 1 Discovery] Failed to discover lineup: {e}")
        finally:
            await browser.close()

    logger.info(f"[Tier 1 Discovery] Discovered {len(results)} models for {maker_name}: {[r['model'] for r in results]}")
    return results
