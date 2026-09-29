"""
Agent Worker Service: Tier 2 Autonomous Targeted Vehicle Worker ("The Harpoon").

Dispatches an isolated browser-use agent with Playwright and Gemini to navigate to
vehicle specifications tables, enforces failsafes (max steps, domain lock), and performs
a hybrid handoff of the live Playwright Page for deterministic extraction and media ingestion.
"""

import os
import re
import time
import logging
import asyncio
import hashlib
from typing import Optional, Any
from dotenv import load_dotenv

from services.agent.discovery import DEFAULT_BRAND_PORTALS, get_domain_whitelist
from services.scraping.dom_extractor import PlaywrightDOMHarvester
from services.storage.storage import upload_from_url, DEFAULT_BUCKET

load_dotenv()
logger = logging.getLogger(__name__)

# Failsafe configuration
MAX_NAVIGATION_STEPS = 5
MAX_EXECUTION_TIMEOUT = 90  # seconds
NEGATIVE_ACTION_PATTERN = re.compile(
    r"(dealer|inventory|find a dealer|locate dealer|zip code|financing|credit|apply now|payment|privacy policy|terms|careers|contact us)",
    re.IGNORECASE,
)


async def _extract_page_specs_and_text(page: Any) -> dict[str, Any]:
    """
    Extracts table contents, specs accordions, and seating text blocks from the DOM.
    Automatically expands collapsed accordion sections (e.g. Interior, Seating, Specs)
    to ensure full table visibility regardless of agent step budget.
    """
    try:
        title, _ = await PlaywrightDOMHarvester.get_page_snapshot(page)
        await PlaywrightDOMHarvester.expand_spec_sections(page)
        tables = await PlaywrightDOMHarvester.extract_tables(page)
        seating_lines = await PlaywrightDOMHarvester.extract_feature_bullets(page)

        return {
            "title": title,
            "seating_features": seating_lines,
            "spec_tables": tables,
        }
    except Exception as e:
        logger.warning(f"Error extracting DOM specs: {e}")
        return {"error": str(e)}


async def _harvest_and_upload_cabin_photos(
    page: Any,
    maker: str,
    model: str,
    year: int,
    max_photos: int = 2,
) -> list[dict[str, str]]:
    """
    Finds cabin/interior seating images in the live page and streams them
    directly into Supabase Storage S3 bucket (vehicle-media/raw/...).
    """
    uploaded_records: list[dict[str, str]] = []
    try:
        raw_images = await PlaywrightDOMHarvester.extract_candidate_images(page)

        candidates = []
        for img in raw_images:
            if not isinstance(img, dict):
                continue
            src = img.get("src", "")
            alt = img.get("alt", "")
            if not src or src.startswith("data:image"):
                continue

            full_src = src if src.startswith("http") else f"https:{src}" if src.startswith("//") else src
            # Filter for interior / cabin / seat images
            if any(k in alt or k in full_src.lower() for k in ["interior", "cabin", "seat", "dashboard", "cockpit", "front"]):
                candidates.append((full_src, alt or "interior_cabin"))

        # Deduplicate & upload top candidates to S3
        seen_urls = set()
        timestamp = int(time.time())

        for img_url, view_tag in candidates:
            if img_url in seen_urls:
                continue
            seen_urls.add(img_url)

            # S3 Hierarchical path: raw/{maker}/{model}/{my}/{trim}/{view_type}_{ts}.jpg
            img_hash = hashlib.md5(img_url.encode()).hexdigest()[:8]
            clean_tag = re.sub(r"[^a-zA-Z0-9_-]", "_", view_tag)[:20]
            dest_path = f"raw/{maker.lower()}/{model.lower()}/{year}/base/{clean_tag}_{img_hash}_{timestamp}.jpg"

            try:
                public_cdn_url = upload_from_url(
                    image_url=img_url,
                    destination_path=dest_path,
                    bucket_name=DEFAULT_BUCKET,
                )
                uploaded_records.append({
                    "view_type": view_tag,
                    "storage_path": dest_path,
                    "public_url": public_cdn_url,
                    "original_url": img_url,
                })
                logger.info(f"[S3 Upload] Saved raw cabin photo: {public_cdn_url}")
                if len(uploaded_records) >= max_photos:
                    break
            except Exception as up_err:
                logger.debug(f"[S3 Upload] Could not stream image {img_url}: {up_err}")

    except Exception as e:
        logger.warning(f"[S3 Ingestion] Error extracting cabin photos: {e}")

    return uploaded_records


async def scrape_vehicle_autonomous(
    model: str,
    year: Optional[int] = 2026,
    brand: str = "Toyota",
    root_url: Optional[str] = None,
    allowed_domains: Optional[list[str]] = None,
    max_steps: int = MAX_NAVIGATION_STEPS,
) -> dict[str, Any]:
    """
    Tier 2 Worker: Dispatches an isolated browser-use agent to navigate to the vehicle's
    specifications table, enforce failsafes (max 5 steps, domain whitelist), and hand off
    the live page for deterministic extraction and S3 media streaming.
    Allows user to provide custom starting URL and domain whitelist directly.
    """
    from browser_use.llm.google.chat import ChatGoogle
    from browser_use.agent import Agent
    from browser_use.browser import BrowserSession, BrowserProfile

    brand_key = brand.lower().strip()
    config = DEFAULT_BRAND_PORTALS.get(brand_key, {})

    if root_url:
        start_url = root_url
        domains = get_domain_whitelist(root_url, allowed_domains)
        maker_name = brand
    else:
        preset = config or DEFAULT_BRAND_PORTALS["toyota"]
        start_url = f"{preset['root_url']}/{model.lower()}/features/"
        domains = allowed_domains or preset.get("allowed_domains", [])
        maker_name = preset.get("name", brand)

    provider = os.getenv("LLM_PROVIDER", "litellm").lower().strip()
    if provider == "litellm":
        from browser_use.llm.openai.chat import ChatOpenAI
        base_url = os.getenv("LITELLM_BASE_URL", "https://litellm.cloud.osu.edu/v1")
        api_key = os.getenv("LITE_LLM_API_KEY", "").strip()
        model_name = os.getenv("LITELLM_NAV_MODEL", os.getenv("LITELLM_MODEL", "gpt-4.1-mini-2025-04-14"))
        llm = ChatOpenAI(
            model=model_name,
            base_url=base_url,
            api_key=api_key,
            temperature=0.0,
        )
    else:
        api_key = os.getenv("GEMINI_API_KEY")
        if not api_key:
            raise ValueError("GEMINI_API_KEY is not configured in .env")

        llm = ChatGoogle(
            model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash"),
            api_key=api_key,
            temperature=0.0,
        )

    # 1. Setup isolated Playwright browser with domain lock & keep_alive for handoff
    browser_profile = BrowserProfile(
        headless=True,
        allowed_domains=domains,
        keep_alive=True,
        user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        args=["--disable-blink-features=AutomationControlled"],
        headers={
            "Accept-Language": "en-US,en;q=0.9",
            "Upgrade-Insecure-Requests": "1",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
        },
    )
    browser_session = BrowserSession(browser_profile=browser_profile)

    # 2. Directed navigation prompt with strict termination criteria
    task_prompt = (
        f"Go to {start_url}. Find the {year or ''} {model} features and specifications comparison table. "
        f"If the specifications matrix or feature table is already visible on the current page, call done() immediately. "
        f"Otherwise, navigate to it by clicking 'Specs', 'Features & Specs', 'Interior', or trim comparison tabs. "
        f"DO NOT click any dealer locators, inventory search, or financing buttons. "
        f"STOP and call done() IMMEDIATELY once the vehicle specification matrix showing seating or interior features is visible on screen."
    )

    logger.info(f"[Tier 2 Worker] Starting autonomous navigation for {brand} {model} ({year})...")
    agent = Agent(
        task=task_prompt,
        llm=llm,
        browser_session=browser_session,
        max_actions_per_step=2,
        loop_detection_enabled=True,
        use_judge=False,
    )

    extracted_data = {
        "status": "failed",
        "maker": maker_name,
        "model": model,
        "my": str(year) if year else "2026",
        "source_url": start_url,
        "raw_html": "",
        "raw_text_payload": {},
        "gallery_images": [],
        "steps_taken": 0,
    }

    try:
        # Run agent loop with timeout and hard step cap
        history = await asyncio.wait_for(
            agent.run(max_steps=max_steps),
            timeout=MAX_EXECUTION_TIMEOUT,
        )
        extracted_data["steps_taken"] = history.number_of_steps() if history else 0

        # =====================================================================
        # HYBRID HANDOFF: Grab live Playwright page for deterministic harvest
        # =====================================================================
        page = await browser_session.get_current_page()
        if page:
            current_url = await page.get_url()
            extracted_data["source_url"] = current_url or start_url
            logger.info(f"[Hybrid Handoff] Landed on target page: {current_url}")

            # Grab full raw HTML DOM snapshot
            try:
                _, raw_html = await PlaywrightDOMHarvester.get_page_snapshot(page)
                extracted_data["raw_html"] = raw_html
            except Exception:
                extracted_data["raw_html"] = ""

            # Deterministic DOM/specs extraction
            specs_data = await _extract_page_specs_and_text(page)
            extracted_data["raw_text_payload"] = specs_data

            # Stream high-res gallery / interior photos to Supabase S3
            gallery_urls = await _harvest_and_upload_cabin_photos(
                page=page,
                maker=maker_name,
                model=model,
                year=year or 2026,
            )
            extracted_data["gallery_images"] = gallery_urls
            extracted_data["status"] = "success"

    except asyncio.TimeoutError:
        logger.warning(f"[Tier 2 Worker] Execution timed out ({MAX_EXECUTION_TIMEOUT}s) for {model}. Grabbing partial page...")
        page = await browser_session.get_current_page()
        if page:
            try:
                _, raw_html = await PlaywrightDOMHarvester.get_page_snapshot(page)
                extracted_data["raw_html"] = raw_html
                extracted_data["source_url"] = await page.get_url()
                extracted_data["raw_text_payload"] = await _extract_page_specs_and_text(page)
            except Exception:
                pass
            extracted_data["status"] = "partial"
    except Exception as e:
        logger.error(f"[Tier 2 Worker] Navigation error for {model}: {e}")
        extracted_data["status"] = "failed"
    finally:
        await browser_session.close()

    return extracted_data
