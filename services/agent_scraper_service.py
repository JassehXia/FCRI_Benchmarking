"""
Autonomous Agent Scraper Service using browser-use (Playwright + Gemini 2.5 Flash).

Architecture:
- Tier 1: High-Level Site Roster Discovery ('The Net')
- Tier 2: Isolated Vehicle Worker with 5-Step Depth Failsafe ('The Harpoon')
- Hybrid Handoff: Hands off live Playwright Page to deterministic extraction & Supabase S3 streaming.
"""

import os
import re
import time
import json
import logging
import asyncio
import hashlib
from urllib.parse import urlparse, urljoin
from typing import Optional, Any
from dotenv import load_dotenv

from db import supabase
from services.storage_service import upload_from_url, upload_image, DEFAULT_BUCKET

load_dotenv()
logger = logging.getLogger(__name__)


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


def parse_target_intent(target: str) -> Any:
    """
    Uses Gemini LLM with structured output to recognize natural language intent,
    extracting manufacturer brand, vehicle model, year, and target mode (discovery vs single vehicle).
    Zero hardcoded brand or model lists.
    """
    from schemas.agent import ParsedTargetIntent
    from services.interpretation_service import get_gemini_client

    target_clean = (target or "").strip()
    if not target_clean:
        return ParsedTargetIntent(intent="discover_roster", brand="Toyota")

    if target_clean.startswith(("http://", "https://")):
        return ParsedTargetIntent(intent="scrape_vehicle", site_url=target_clean)

    api_key = os.getenv("GEMINI_API_KEY")
    if api_key:
        try:
            client = get_gemini_client()
            system_instruction = (
                "You are an automotive intelligence query parser for a benchmarking system. "
                "Analyze the user's natural language request. "
                "1. If the user wants to see, discover, or scrape a brand's lineup/models/roster/all vehicles (e.g. 'Toyota', 'Show all Kia SUVs', 'Genesis roster'), set intent='discover_roster'. "
                "2. If the user targets a specific vehicle model (e.g. 'Camry', '2026 Kia EV9', 'Lucid Air', 'Outback'), set intent='scrape_vehicle'. "
                "Extract: "
                "- brand: manufacturer name (e.g. 'Toyota', 'Kia', 'Subaru', 'Lucid', 'Genesis', etc.) "
                "- model: specific model name (e.g. 'EV9', 'Air', 'Camry', 'Outback', etc.), or None if discovering roster "
                "- year: integer year if mentioned (e.g. 2025, 2026) "
                "- site_url: URL if present"
            )
            candidate_models = ["gemini-3.8-flash", "gemini-2.5-flash", "gemini-3.5-flash-lite"]
            for m in candidate_models:
                try:
                    response = client.models.generate_content(
                        model=m,
                        contents=[target_clean],
                        config={
                            "response_mime_type": "application/json",
                            "response_schema": ParsedTargetIntent,
                            "system_instruction": system_instruction,
                            "temperature": 0.0,
                        },
                    )
                    if response.parsed:
                        return response.parsed
                except Exception as exc:
                    exc_str = str(exc)
                    if any(term in exc_str for term in ["404", "NOT_FOUND", "429", "RESOURCE_EXHAUSTED", "503"]):
                        continue
                    break
        except Exception as e:
            logger.warning(f"Gemini natural language parsing failed, using heuristic: {e}")

    # Fallback heuristic if LLM is temporarily unavailable
    year = None
    year_match = re.search(r"\b(202[0-9])\b", target_clean)
    if year_match:
        year = int(year_match.group(1))

    cleaned_tokens = [
        w for w in re.split(r"\s+", target_clean)
        if not re.match(r"^(scrape|get|find|data|for|the|in|at|all|lineup|roster|models|vehicles|specs|features|\d{4})$", w, re.IGNORECASE)
    ]

    is_discovery = any(term in target_clean.lower() for term in ["lineup", "roster", "all vehicles", "all models", "catalog"])
    if is_discovery or len(cleaned_tokens) <= 1:
        brand_guess = cleaned_tokens[0].capitalize() if cleaned_tokens else "Toyota"
        return ParsedTargetIntent(
            intent="discover_roster",
            brand=brand_guess,
            year=year,
        )

    brand_guess = cleaned_tokens[0].capitalize()
    model_guess = " ".join(cleaned_tokens[1:]).capitalize()
    return ParsedTargetIntent(
        intent="scrape_vehicle",
        brand=brand_guess,
        model=model_guess,
        year=year,
    )

# Failsafe configuration
MAX_NAVIGATION_STEPS = 5
MAX_EXECUTION_TIMEOUT = 90  # seconds
NEGATIVE_ACTION_PATTERN = re.compile(
    r"(dealer|inventory|find a dealer|locate dealer|zip code|financing|credit|apply now|payment|privacy policy|terms|careers|contact us)",
    re.IGNORECASE,
)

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
        "root_url": "https://automobiles.honda.com",
        "all_vehicles_url": "https://hondanews.com/en-US/honda-automobiles",
        "allowed_domains": ["honda.com", "automobiles.honda.com", "hondanews.com"],
        "default_specs_path": "{model}",
    },
}
# Backward compatibility alias
BRAND_PORTALS = DEFAULT_BRAND_PORTALS


# =========================================================================
# Tier 1: High-Level Roster Discovery (The "Net")
# =========================================================================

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

            # Dynamic, model-agnostic DOM card & anchor extraction
            extracted_items = await page.evaluate("""() => {
                const results = [];
                const noiseRegex = /(dealer|inventory|find|locate|privacy|terms|contact|career|shop|build|owner|service|search|finance|credit|help|access|sitemap|cookie|press|media|electrified|crossover|suv|sedan|truck|minivan|hybrid|all-vehicles|news|login|account|faq|legal|warranty|recall|save|dashboard|setting|compare|certified|used|gazoo|trd|accessories|parts|merchandise)/i;
                const actionRegex = /^(explore|build|view|learn more|see details|details|specs|features|get started|starting at|starting msrp|search inventory|view inventory|all vehicles|my saves|settings|compare|save)$/i;

                // Scope to main content area when available, otherwise body
                const scope = document.querySelector('main, #main, [role="main"]') || document.body;
                const links = Array.from(scope.querySelectorAll('a[href]'));
                const seen = new Set();

                for (const a of links) {
                    // Skip header, nav, and footer links
                    if (a.closest('header, nav, footer, [role="navigation"], [role="banner"], [role="contentinfo"]')) continue;

                    const href = a.getAttribute('href') || '';
                    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;
                    if (noiseRegex.test(href)) continue;

                    const aria = (a.getAttribute('aria-label') || '').trim();
                    const heading = a.querySelector('h2, h3, h4, h5, [class*="name" i], [class*="title" i], [class*="model" i], [class*="heading" i]');
                    const headingText = heading ? heading.innerText.trim() : '';
                    const rawText = a.innerText.trim();

                    // Candidate label prioritizing headings or descriptive aria-labels
                    let candidate = headingText || aria || rawText;
                    candidate = candidate.split('\\n')[0].trim();

                    if (!candidate || candidate.length < 2 || candidate.length > 60) continue;
                    if (noiseRegex.test(candidate) || actionRegex.test(candidate)) continue;
                    if (/^\\$|\\b(mpg|hp|lbs|msrp|starting)\\b/i.test(candidate)) continue;

                    // Strip common action prefixes: "Explore Your Vehicle 2026 Camry" -> "Camry"
                    let cleanModel = candidate
                        .replace(/^(explore|view|build|discover|see details for)\\s+(your\\s+)?(vehicle\\s+)?/i, '')
                        .replace(/^202[0-9]\\s+/i, '')
                        .trim();

                    if (!cleanModel || actionRegex.test(cleanModel) || noiseRegex.test(cleanModel)) continue;

                    const key = cleanModel.toLowerCase();
                    if (!seen.has(key)) {
                        seen.add(key);
                        results.push({
                            model: cleanModel,
                            href: href
                        });
                    }
                }
                return results;
            }""")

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


# =========================================================================
# Tier 2: Targeted Vehicle Worker (The "Harpoon")
# =========================================================================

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

    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise ValueError("GEMINI_API_KEY is not configured in .env")

    llm = ChatGoogle(
        model=os.getenv("GEMINI_MODEL", "gemini-3.8-flash"),
        api_key=api_key,
        temperature=0.0,
    )

    # 1. Setup isolated Playwright browser with domain lock & keep_alive for handoff
    browser_profile = BrowserProfile(
        headless=True,
        allowed_domains=domains,
        keep_alive=True,
    )
    browser_session = BrowserSession(browser_profile=browser_profile)

    # 2. Directed navigation prompt with strict termination criteria
    task_prompt = (
        f"Go to {start_url}. Find the {year or ''} {model} features and specifications comparison table. "
        f"Navigate by clicking 'Features & Specs', 'Interior', or trim comparison tabs (e.g. LE, SE, XLE). "
        f"DO NOT click any dealer locators, inventory search, or financing buttons. "
        f"STOP IMMEDIATELY once the vehicle specification matrix showing seating or interior features is visible on screen."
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
                extracted_data["raw_html"] = await page.evaluate("() => document.documentElement.outerHTML")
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
                extracted_data["raw_html"] = await page.evaluate("() => document.documentElement.outerHTML")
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


# =========================================================================
# Helper: Deterministic Specs & Feature Text Extractor
# =========================================================================

async def _extract_page_specs_and_text(page: Any) -> dict[str, Any]:
    """
    Extracts table contents, specs accordions, and seating text blocks from the DOM.
    """
    try:
        data_raw = await page.evaluate("""() => {
            const result = {
                title: document.title,
                tables: [],
                seating_text: []
            };

            // 1. Extract any table or comparison grid structures
            const tableEls = document.querySelectorAll('table, .specifications, [role="table"], .tcom-accordion, .features-specs-section');
            tableEls.forEach(t => {
                const text = (t.innerText || '').trim();
                if (text.length > 20 && (/seat|interior|lumbar|recline|trim|grade/i.test(text))) {
                    result.tables.push(text.slice(0, 5000));
                }
            });

            // 2. Extract seat-specific feature items
            const candidateEls = document.querySelectorAll('section, div.feature, li, p, h2, h3, h4');
            candidateEls.forEach(el => {
                const text = (el.innerText || '').trim();
                if (text.length > 20 && text.length < 500 && (/seat|lumbar|upholstery|recline|cushion|leather|bolster|heated|ventilated/i.test(text))) {
                    result.seating_text.push(text);
                }
            });

            return JSON.stringify(result);
        }""")

        data = json.loads(data_raw) if isinstance(data_raw, str) else data_raw
        if not isinstance(data, dict):
            data = {}

        # Clean and deduplicate seating text
        seating_lines = list(dict.fromkeys(data.get("seating_text", [])))
        tables = data.get("tables", [])

        return {
            "title": data.get("title", ""),
            "seating_features": seating_lines[:80],
            "spec_tables": tables[:10],
        }
    except Exception as e:
        logger.warning(f"Error extracting DOM specs: {e}")
        return {"error": str(e)}


# =========================================================================
# Helper: High-Res Cabin Photo Harvester & S3 Uploader
# =========================================================================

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
        raw_images_data = await page.evaluate("""() => {
            const list = Array.from(document.querySelectorAll('img')).map(img => ({
                src: img.src || img.getAttribute('data-src') || '',
                alt: (img.alt || img.getAttribute('aria-label') || '').toLowerCase(),
                width: img.naturalWidth || img.width || 0,
                height: img.naturalHeight || img.height || 0
            })).filter(i => i.src && !i.src.startsWith('data:image'));
            return JSON.stringify(list);
        }""")

        raw_images = json.loads(raw_images_data) if isinstance(raw_images_data, str) else raw_images_data
        if not isinstance(raw_images, list):
            raw_images = []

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


# =========================================================================
# Helper: Attach Vision Verification Proof to fcri_features Provenance
# =========================================================================

def _attach_vision_proof_to_features(
    maker: str,
    model: str,
    my: str,
    vision_data: dict[str, Any],
) -> None:
    """
    Merges visual proof (crop URL, bounding box, confidence, and reasoning)
    into the provenance JSONB field of existing fcri_features rows.
    """
    try:
        rows = (
            supabase.table("fcri_features")
            .select("id,provenance")
            .ilike("maker", maker)
            .ilike("model", f"%{model}%")
            .eq("my", my)
            .execute()
        )
        if not rows.data:
            return

        for r in rows.data:
            prov = r.get("provenance") or {}
            inspections = vision_data.get("inspections", {})

            for feature_key in ["dr_lumbar", "dr_recline"]:
                if feature_key in inspections:
                    feat_info = inspections[feature_key]
                    if feat_info.get("detected_value") and feat_info.get("detected_value") != "NA":
                        current_feat_prov = prov.get(feature_key) or {}
                        current_feat_prov.update({
                            "vision_verified": True,
                            "crop_url": vision_data.get("crop_url"),
                            "detected_value": feat_info.get("detected_value"),
                            "confidence": feat_info.get("confidence"),
                            "reasoning": feat_info.get("reasoning"),
                            "status": "verified",
                        })
                        prov[feature_key] = current_feat_prov

            supabase.table("fcri_features").update({"provenance": prov}).eq("id", r["id"]).execute()
        logger.info(f"[Vision Verification] Attached visual proof to {len(rows.data)} rows for {maker} {model} ({my})")
    except Exception as e:
        logger.warning(f"Could not attach visual proof to fcri_features: {e}")


# =========================================================================
# End-to-End Pipeline Execution Helper
# =========================================================================

async def run_autonomous_pipeline(
    model: str,
    brand: str = "Toyota",
    year: Optional[int] = 2026,
    site_url: Optional[str] = None,
    allowed_domains: Optional[list[str]] = None,
    auto_interpret: bool = True,
) -> dict[str, Any]:
    """
    Executes the full pipeline:
    1. Autonomous Tier 2 Navigation & Extraction.
    2. Commits raw payload to Supabase staging_scrapes.
    3. Runs semantic normalization & vision verification into fcri_features (if auto_interpret=True).
    """
    from services.interpretation_service import interpret_staged_scrape

    # 1. Scrape
    scrape_res = await scrape_vehicle_autonomous(
        model=model,
        year=year,
        brand=brand,
        root_url=site_url,
        allowed_domains=allowed_domains,
    )
    if not scrape_res.get("raw_html") and scrape_res.get("status") == "failed":
        return {"status": "failed", "detail": "Could not locate vehicle specification table within 5 steps."}

    # 2. Stage into staging_scrapes
    staging_payload = {
        "source_url": scrape_res["source_url"],
        "target_label": f"{brand.upper()} {model.upper()} ({year})",
        "raw_html_snapshot": scrape_res["raw_html"][:50000],  # store snapshot
        "raw_text_payload": {
            "maker": brand,
            "model": model,
            "year": year,
            "source_url": scrape_res["source_url"],
            "features_text": scrape_res.get("raw_text_payload", {}),
            "gallery_images": scrape_res.get("gallery_images", []),
            "scraped_at": time.strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
        "status": "pending",
    }

    staged_record = supabase.table("staging_scrapes").insert(staging_payload).execute()
    job_id = staged_record.data[0]["id"] if staged_record.data else None

    result = {
        "status": "staged",
        "staging_id": job_id,
        "maker": brand,
        "model": model,
        "year": year,
        "source_url": scrape_res["source_url"],
        "gallery_images_saved": len(scrape_res.get("gallery_images", [])),
        "steps_taken": scrape_res["steps_taken"],
    }

    # 3. Interpret directly into fcri_features if requested
    if auto_interpret and job_id:
        try:
            interp_res = interpret_staged_scrape(job_id=job_id)
            result["status"] = "success"
            result["trims_extracted"] = interp_res.get("trims_extracted", [])
            result["rows_upserted"] = interp_res.get("rows_upserted", 0)

            # 4. Two-Stage Vision Verification on harvested cabin images
            gallery_imgs = scrape_res.get("gallery_images", [])
            if gallery_imgs:
                from services.vision_service import verify_cabin_seating_controls
                for img_rec in gallery_imgs:
                    pub_url = img_rec.get("public_url")
                    if not pub_url:
                        continue
                    v_res = verify_cabin_seating_controls(
                        image_source=pub_url,
                        maker=brand,
                        model=model,
                        year=year or 2026,
                    )
                    if v_res.get("status") == "success" and v_res.get("crop_url"):
                        result["vision_verification"] = v_res
                        _attach_vision_proof_to_features(
                            maker=brand.upper(),
                            model=model.upper(),
                            my=str(year or 2026),
                            vision_data=v_res,
                        )
                        break
                    elif v_res.get("status") == "error":
                        logger.warning(f"Vision verification reported: {v_res.get('error')}")

        except Exception as e:
            logger.error(f"Interpretation failed for staged job {job_id}: {e}")
            result["status"] = "partial_staged_only"
            result["interpretation_error"] = str(e)

    return result
