"""Phase 0: Multi-Pillar Source Reconnaissance.

Brand-agnostically discovers, categorizes, and ingests authoritative sources across complementary pillars:
1. Consumer Spec Matrix (OEM Consumer comparison grid)
2. Media Press Kit (OEM Media Newsroom technical specs release, dimensions, mechanical details)
3. Order Guide / Ordering Guide (Fleet / dealer commercial package & standard equipment guide)
4. Technical Manual (Digital owner's manual / seating operations handbook)
5. Benchmark Editorial (National automotive databases: Car and Driver, MotorTrend, KBB, Edmunds)
"""
import asyncio
import io
import logging
import os
import re
from enum import Enum
from typing import Dict, List, Optional, Set, Tuple
from urllib.parse import urlparse

import httpx
from pydantic import BaseModel, Field

from services.agent import browsing, web_search
from services.interpretation.locales import MARKETS
from services.scraping.page_capture import seat_grids, text_grids, seat_text
from datetime import datetime, timezone

logger = logging.getLogger(__name__)

NEWSROOM_REGEX = re.compile(r'^(media\.|press\.|newsroom\.|pressroom\.)|(news\.com|press\.com)$', re.I)
ORDER_GUIDE_REGEX = re.compile(r'order[-_]?guide|ordering[-_]?guide|fleet[-_]?guide', re.I)
MANUAL_REGEX = re.compile(r'manual|handbook|guide-owner', re.I)
# The full owner's manual (hundreds of pages) is only kept as a link for the dashboard's seat pictures, never read
# for specs: its first pages are contents and safety text.
OWNERS_MANUAL_PDF = re.compile(r'owner|/om\w*\d', re.I)
PRESS_PATH_REGEX = re.compile(r'press|media|release|news|technical[-_]?specs?', re.I)
SPEC_KEYWORDS_REGEX = re.compile(
    r'specifications?|features[-_]?specs?|technical[-_]?specs?|dimensions|trim[-_]?walk|ordering[-_]?guide|features-and-specs|features-specs',
    re.I
)


class SourceCategory(str, Enum):
    CONSUMER_SPEC = "consumer_spec"
    MEDIA_PRESS_KIT = "media_press_kit"
    ORDER_GUIDE = "order_guide"
    TECHNICAL_MANUAL = "technical_manual"
    BENCHMARK_EDITORIAL = "benchmark_editorial"
    OTHER = "other"


class DiscoveredSource(BaseModel):
    url: str
    final_url: str
    category: SourceCategory
    domain: str
    title: str = ""
    is_official: bool = False
    is_pdf: bool = False
    status_code: int = 200
    priority: int = 0


class MultiSourcePlan(BaseModel):
    vehicle: str
    year: int
    brand: str
    model: str
    sources: List[DiscoveredSource] = Field(default_factory=list)
    selected_urls: List[str] = Field(default_factory=list)
    by_category: Dict[str, List[str]] = Field(default_factory=dict)


def classify_source(url: str, brand: str, official_domains: List[str], market: str = 'US') -> Tuple[SourceCategory, bool]:
    """Brand-agnostic categorization of a URL into one of the 5 pillars."""
    parsed = urlparse(url)
    domain = parsed.netloc.lower()
    path = parsed.path.lower()

    # Detect Wayback Machine archive of official manufacturer pages
    if 'web.archive.org' in domain and '/http' in url:
        archived_target = url[url.find('/http') + 1:]
        target_parsed = urlparse(archived_target)
        target_domain = target_parsed.netloc.lower()
        if any(target_domain == d.lower() or target_domain.endswith('.' + d.lower()) for d in official_domains):
            return SourceCategory.CONSUMER_SPEC, True

    # Determine if official
    is_official = any(domain == d.lower() or domain.endswith('.' + d.lower()) for d in official_domains)
    if not is_official and brand.lower() in domain and NEWSROOM_REGEX.search(domain):
        is_official = True

    # Check Order Guide
    if ORDER_GUIDE_REGEX.search(path) or ORDER_GUIDE_REGEX.search(url):
        return SourceCategory.ORDER_GUIDE, is_official

    # Check Technical Manual
    if MANUAL_REGEX.search(path):
        return SourceCategory.TECHNICAL_MANUAL, is_official

    if is_official:
        if NEWSROOM_REGEX.search(domain) or PRESS_PATH_REGEX.search(path):
            return SourceCategory.MEDIA_PRESS_KIT, True
        return SourceCategory.CONSUMER_SPEC, True

    # Editorial spec portals
    for ed in MARKETS[market].get('review_sites', []):
        if domain == ed or domain.endswith('.' + ed):
            return SourceCategory.BENCHMARK_EDITORIAL, False

    return SourceCategory.OTHER, False


async def resolve_url(client: httpx.AsyncClient, url: str) -> Optional[Tuple[str, str, int, bool]]:
    """Resolves redirects, verifies HTTP status, and detects PDFs."""
    headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'}
    try:
        r = await client.get(url, headers=headers)
        final_url = str(r.url)
        # Discard clear dead links and anti-bot blocks (401, 403 like Edmunds Cloudflare)
        if r.status_code in (401, 403, 404, 410, 500, 502, 503):
            return None
        content_type = r.headers.get('content-type', '').lower()
        is_pdf = 'application/pdf' in content_type or final_url.lower().endswith('.pdf')
        return final_url, content_type, r.status_code, is_pdf
    except Exception as exc:
        logger.debug("Failed to resolve URL %s: %s", url, exc)
        if not ('vertexaisearch' in url or 'grounding-api-redirect' in url):
            is_pdf = url.lower().endswith('.pdf')
            return url, '', 200, is_pdf
        return None


async def build_multi_source_plan(
    brand: str,
    model: str,
    year: int,
    official_domains: List[str],
    consumer_url: Optional[str] = None,
    max_search_urls: int = 10,
    market: str = 'US'
) -> MultiSourcePlan:
    """Discovers and organizes candidate sources across pillars brand-agnostically."""
    plan = MultiSourcePlan(
        vehicle=f"{year} {brand} {model}",
        year=year,
        brand=brand,
        model=model
    )

    primary_domain = official_domains[0] if official_domains else f"{brand.lower()}.com"
    review_sites = MARKETS[market].get('review_sites', [])

    # Brand-agnostic search prompts targeting multi-pillar coverage
    sites = ' or '.join(review_sites[:3]) or 'caranddriver.com or motortrend.com or kbb.com'
    prompts = [
        # Pillar 1 & 2 & 3: Official consumer, press kit / media release, and order guides
        f"Find official vehicle specifications and order guide documents for {year} {brand} {model}: "
        f"1. Official manufacturer website ({primary_domain}) features or specifications matrix, "
        f"2. Official media newsroom ({primary_domain} newsroom, {brand.lower()}news.com, press.{brand.lower()}.com) technical specifications or press kit guide, "
        f"3. Official order guide or ordering guide PDF, "
        f"4. The official owner's manual PDF (the full owner's manual, not the navigation or multimedia manual). "
        f"Do NOT cite regional or local auto dealerships. Only return official manufacturer sources ({primary_domain}) and national media.",
        # Pillar 4: Benchmark editorial databases (focus on bot-friendly databases)
        f"Find detailed trim-by-trim specifications, standard features, and seating dimensions for {year} {brand} {model} "
        f"on {sites}."
    ]

    # Google Search through Gemini, plus official and review-site pages from their sitemaps (free)
    scope = f"{year} {brand} {model}"
    gathered = await asyncio.gather(
        *(web_search.searched(p, 8) for p in prompts),
        asyncio.to_thread(web_search.spec_pages, scope, tuple(official_domains or [primary_domain]), market, 8),
        asyncio.to_thread(web_search.spec_pages, scope, tuple(review_sites), market, 8, False),
        return_exceptions=True
    )

    candidate_urls: List[str] = []
    if consumer_url:
        candidate_urls.append(consumer_url)

    # For retired model years, probe Wayback Machine for official manufacturer snapshot
    current_year = datetime.now(timezone.utc).year
    if consumer_url and year <= current_year:
        try:
            wayback_api = f"https://archive.org/wayback/available?url={consumer_url}&timestamp={year}1001"
            async with httpx.AsyncClient(timeout=4) as wb_client:
                wb_res = await wb_client.get(wayback_api)
                if wb_res.status_code == 200:
                    data = wb_res.json()
                    closest = data.get('archived_snapshots', {}).get('closest')
                    if closest and closest.get('available') and closest.get('url'):
                        candidate_urls.append(closest['url'])
        except Exception as exc:
            logger.debug('Wayback lookup skipped: %s', exc)

    for res in gathered:
        if isinstance(res, list):
            candidate_urls.extend(res)

    candidate_urls = list(dict.fromkeys(candidate_urls))

    # Resolve URLs concurrently to follow vertex redirects and check status
    discovered: List[DiscoveredSource] = []
    async with httpx.AsyncClient(verify=False, follow_redirects=True, timeout=8) as client:
        resolution_tasks = [resolve_url(client, u) for u in candidate_urls]
        resolved_results = await asyncio.gather(*resolution_tasks, return_exceptions=True)

        for raw_url, resolved in zip(candidate_urls, resolved_results):
            if not resolved or isinstance(resolved, Exception):
                continue
            final_url, content_type, status_code, is_pdf = resolved
            cat, is_official = classify_source(final_url, brand, official_domains, market)

            # Skip untrusted third-party dealers/blogs
            if cat == SourceCategory.OTHER:
                continue

            parsed = urlparse(final_url)
            domain = parsed.netloc.lower()

            # Official sources strictly dominate third-party editorial
            base_priority = {
                SourceCategory.ORDER_GUIDE: 130 if is_official else 50,
                SourceCategory.MEDIA_PRESS_KIT: 110 if is_official else 50,
                SourceCategory.CONSUMER_SPEC: 100 if is_official else 40,
                SourceCategory.TECHNICAL_MANUAL: 90 if is_official else 40,
                SourceCategory.BENCHMARK_EDITORIAL: 55,
                SourceCategory.OTHER: 0
            }.get(cat, 0)

            # High priority boost (+35) for engineering specifications & features tables
            spec_boost = 0
            if SPEC_KEYWORDS_REGEX.search(final_url) or SPEC_KEYWORDS_REGEX.search(raw_url):
                spec_boost = 35 if is_official else 15

            priority = base_priority + spec_boost

            discovered.append(DiscoveredSource(
                url=raw_url,
                final_url=final_url,
                category=cat,
                domain=domain,
                is_official=is_official,
                is_pdf=is_pdf,
                status_code=status_code,
                priority=priority
            ))

    # Deduplicate by final URL
    seen_urls: Set[str] = set()
    unique_discovered: List[DiscoveredSource] = []
    for d in discovered:
        if d.final_url not in seen_urls:
            seen_urls.add(d.final_url)
            unique_discovered.append(d)

    # Group by category
    by_category: Dict[str, List[DiscoveredSource]] = {}
    for d in unique_discovered:
        by_category.setdefault(d.category.value, []).append(d)

    # Select top sources with official dominance
    selected: List[DiscoveredSource] = []
    for cat_name in [SourceCategory.ORDER_GUIDE.value, SourceCategory.MEDIA_PRESS_KIT.value,
                     SourceCategory.CONSUMER_SPEC.value, SourceCategory.TECHNICAL_MANUAL.value,
                     SourceCategory.BENCHMARK_EDITORIAL.value]:
        items = [d for d in by_category.get(cat_name, [])
                 if not (cat_name == SourceCategory.TECHNICAL_MANUAL.value or d.is_pdf)
                 or not OWNERS_MANUAL_PDF.search(urlparse(d.final_url).path)]
        # Sort by: official first, then priority (including spec matrix boost), then PDFs
        items.sort(key=lambda x: (x.is_official, x.priority, x.is_pdf), reverse=True)
        # Take up to 2 for official engineering releases & order guides; max 1 for editorial fallback
        limit = 2 if cat_name in (SourceCategory.MEDIA_PRESS_KIT.value, SourceCategory.ORDER_GUIDE.value) else 1
        selected.extend(items[:limit])

    plan.sources = unique_discovered
    plan.selected_urls = [s.final_url for s in selected]
    plan.by_category = {cat: [s.final_url for s in items] for cat, items in by_category.items()}

    logger.info("Reconnaissance plan for %s: %d candidates found across %d pillars, %d selected: %s",
                plan.vehicle, len(unique_discovered), len(plan.by_category), len(plan.selected_urls),
                plan.selected_urls)
    return plan


async def ingest_pdf(url: str, pages, kind: str = 'official') -> bool:
    """Downloads and extracts text from an official technical PDF using pypdf."""
    try:
        import pypdf
        async with httpx.AsyncClient(verify=False, follow_redirects=True, timeout=20) as client:
            r = await client.get(url, headers={'User-Agent': 'Mozilla/5.0'})
            if r.status_code >= 400:
                return False
            reader = pypdf.PdfReader(io.BytesIO(r.content))
            # Extract text from all pages
            extracted = []
            for p in reader.pages:
                try:
                    txt = p.extract_text()
                    if txt:
                        extracted.append(txt)
                except Exception:
                    continue
            full_text = '\n'.join(extracted)
            if len(full_text) < 100:
                return False
            url = str(r.url)  # the address after redirects (search links), which decides whether it is official

            title = url.split('/')[-1].replace('-', ' ').replace('_', ' ').removesuffix('.pdf')
            source = {
                'title': title,
                'url': url,
                'text': full_text[:60000],
                'grids': seat_grids(text_grids(full_text, pages.market), pages.market),
                'selects': [],
                'kind': kind,
                'retrieved_at': datetime.now(timezone.utc).isoformat()
            }
            sid, added = pages.add(source)
            if added:
                logger.info("Ingested PDF source %s as %s (%d chars, %d grids)", url, sid, len(full_text), len(source['grids']))
            return added
    except Exception as exc:
        logger.warning("Failed to ingest PDF %s: %s", url, exc)
        return False


async def ingest_plan(plan: MultiSourcePlan, collector) -> int:
    """Ingests selected multi-pillar sources (PDFs via pypdf, web pages via Playwright)."""
    ingested_count = 0
    pdf_sources = [s for s in plan.sources if s.final_url in plan.selected_urls and s.is_pdf]
    web_sources = [s for s in plan.sources if s.final_url in plan.selected_urls and not s.is_pdf]

    # 1. Ingest PDFs quickly without browser overhead
    for s in pdf_sources:
        added = await ingest_pdf(s.final_url, collector.pages, kind='official' if s.is_official else 'web')
        if added:
            ingested_count += 1

    # 2. Ingest web pages using open_pages
    official_web = [s.final_url for s in web_sources if s.is_official]
    editorial_web = [s.final_url for s in web_sources if not s.is_official]

    if official_web:
        kept = await browsing.open_pages(official_web, collector.pages, kind='official', require_tables=False)
        ingested_count += kept

    if editorial_web:
        kept = await browsing.open_pages(editorial_web, collector.pages, kind='web', require_tables=False)
        ingested_count += kept

    logger.info("Ingested %d multi-pillar sources into collector for %s", ingested_count, plan.vehicle)
    return ingested_count

