"""Find web pages: the sitemaps that manufacturer and review sites publish, plus Amazon Nova web grounding on Bedrock.

Search engines show bot checks to automated browsers and scripts. Sites list their own pages in sitemaps (robots.txt
"Sitemap:" lines, else /sitemap.xml), so a model's pages are found by its name in the page address. With
LLM_PROVIDER=bedrock, one grounded search (a tracked model call) adds the pages it cites; a failed one raises, it is not
skipped. The pages are then opened, captured and read like any other source, and a fact counts only if its exact quote
is on the page. Sites that block sitemap reads are left to the browser agent.
"""
import asyncio
import gzip
import logging
import re
from functools import lru_cache
from urllib.parse import unquote, urlparse

import httpx

from services.agent.browsing import other_market
from services.interpretation.locales import MARKETS, market_languages, words

logger = logging.getLogger(__name__)

USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
SITEMAP_FILES = 40  # sitemap files read per site (an index can list hundreds; model-named ones are read first)
SPEC_PATH = re.compile(r'spec(?:s|ification)?(?![a-z])|feature|compare|trim|grade|equipment|interior|seat|price|package', re.I)
VEHICLE_FILE = re.compile(r'vehicle|model|make|spec|trim|product', re.I)  # sitemap files likely to list model pages
SPEC_WORD = re.compile(r'spec(?:s|ification)?(?![a-z])', re.I)  # not "specials" (deals pages)
_unreadable = set()  # sites whose sitemaps could not be read at all (blocked or missing)


def squash(text):
    return re.sub(r'[\W_]+', '', unquote(text).casefold())


def model_words(scope, domain):
    """The words naming the model: "2026 TOYOTA GRAND HIGHLANDER (JP market)" on toyota.jp -> ['grand', 'highlander'].
    The year, the market note and words in the site's own name (the brand on its own site) are dropped."""
    scope = re.sub(r'\s*\([^)]*market\)', '', scope)
    host = squash(domain)
    return [w for w in (squash(w) for w in scope.split()) if w and not re.fullmatch(r'(19|20)\d\d', w) and w not in host]


def read_sitemap(client, url):
    response = client.get(url)
    response.raise_for_status()
    body = response.content
    text = (gzip.decompress(body) if body[:2] == b'\x1f\x8b' else body).decode('utf-8', 'replace')
    return re.findall(r'<loc>\s*(?:<!\[CDATA\[)?\s*(\S+?)\s*(?:\]\]>)?\s*</loc>', text), '<sitemapindex' in text


def names_model(url, words):
    return all(w in squash(urlparse(url).path) for w in words)


@lru_cache(maxsize=64)
def sitemap_pages(domain, words):
    """The page addresses in the site's sitemaps whose path holds every model word. Sitemap files named after the
    model are read first. Cached per process: sitemaps change rarely."""
    # shortcut: no per-site crawl delay or If-Modified-Since; fine for a few sitemap reads per run.
    pages, read = [], 0
    with httpx.Client(timeout=20, follow_redirects=True, headers={'User-Agent': USER_AGENT}) as client:
        queue = []
        for host in dict.fromkeys([domain if domain.startswith('www.') else f'www.{domain}', domain]):
            try:
                robots = client.get(f'https://{host}/robots.txt')
            except httpx.HTTPError:
                continue
            queue = (re.findall(r'(?im)^\s*sitemap:\s*(\S+)', robots.text) if robots.status_code == 200 else []) \
                or [f'https://{host}/sitemap.xml']
            break
        seen = set()
        while queue and len(seen) < SITEMAP_FILES:
            url = queue.pop(0)
            if url in seen:
                continue
            seen.add(url)
            try:
                locs, is_index = read_sitemap(client, url)
            except (httpx.HTTPError, OSError, EOFError) as exc:
                logger.info('Sitemap %s skipped: %s', url, exc)
                continue
            read += 1
            if is_index:
                # Files named after the model first, then vehicle/model/spec files, then the rest (news, listings...).
                rank = lambda u: (not any(w in squash(u) for w in words), not VEHICLE_FILE.search(urlparse(u).path))
                likely = sorted((u for u in locs if rank(u) != (True, True)), key=rank)
                queue = likely + queue + [u for u in locs if rank(u) == (True, True)]
            else:
                pages += [u for u in locs if names_model(u, words)]
    if not read:
        _unreadable.add(domain)
    return list(dict.fromkeys(pages))


def model_pages(scope, domain, market='US', official=True):
    """The site's pages for this model, shortest first. Pages for other markets and other model years are dropped,
    and so are translations ("/espanol/camry/features/" beside "/camry/features/")."""
    words = tuple(model_words(scope, domain))
    if not words:
        return []
    year = re.search(r'\b((?:19|20)\d\d)\b', scope)
    found = []
    for url in sitemap_pages(domain, words):
        years = set(re.findall(r'(?<!\d)((?:19|20)\d\d)(?!\d)', urlparse(url).path))
        if not other_market(url, market, official=official) and not (year and years and year.group(1) not in years):
            found.append(url)
    paths = {urlparse(u).path.rstrip('/') for u in found}
    found = [u for u in found if '/' + urlparse(u).path.strip('/').partition('/')[2] not in paths - {''}]
    return sorted(found, key=lambda u: len(urlparse(u).path))


def spec_pages(scope, domains, market='US', limit=6, official=True):
    """Model pages whose address names specs, features, trims or equipment (or the market's own spec terms), "spec"
    pages first. Other sites' pages must name the model year where that market's sites state one (an undated
    article is usually about an older car), and give at most 3 pages each so one site can't fill the list."""
    terms = [squash(t) for t in words('spec_terms', market_languages(market))]
    year = re.search(r'\b((?:19|20)\d\d)\b', scope)
    dated = not official and year and MARKETS[market].get('states_model_year', True)
    pages = []
    for domain in domains:
        try:
            found = model_pages(scope, domain, market, official)
        except Exception as exc:  # one broken site loses only its own pages
            logger.warning('Sitemap read failed for %s: %s', domain, exc)
            continue
        paths = {u: urlparse(u).path for u in found}
        named = [u for u, p in paths.items() if (SPEC_PATH.search(p) or any(t in squash(p) for t in terms))
                 and not (dated and year.group(1) not in p)]
        named.sort(key=lambda u: (not SPEC_WORD.search(paths[u]), len(paths[u])))
        pages += named if official else named[:3]
    return pages[:limit]


async def find_model_page(scope, domain, market='US'):
    """The manufacturer's main page of a model (the collection's start page)."""
    try:
        return (await asyncio.to_thread(model_pages, scope, domain, market))[:5]
    except Exception as exc:
        logger.warning('Sitemap read failed for %s: %s', domain, exc)
        return []


async def find_official_urls(scope, trims, official_domains, market='US'):
    """The manufacturer's own spec, feature and trim pages (read first, before the browser agent). None when no
    official sitemap could be read and there is no grounded search, so later runs don't remember it as a search that
    found nothing."""
    pages = await asyncio.to_thread(spec_pages, scope, tuple(official_domains), market, 8)
    if grounding_enabled():
        found = await asyncio.to_thread(grounded_pages, scope, market, tuple(official_domains))
        return list(dict.fromkeys(pages + found))
    if not pages and all(d in _unreadable for d in official_domains):
        return None
    return pages


async def find_pages(scope, market='US'):
    """Spec and review pages for this model on the market's review sites (config review_sites), plus grounded results."""
    sites = tuple(MARKETS[market].get('review_sites') or [])
    pages = await asyncio.to_thread(spec_pages, scope, sites, market, 10, False)
    if grounding_enabled():
        pages = list(dict.fromkeys(pages + await asyncio.to_thread(grounded_pages, scope, market)))
    return pages


# ---- Search-engine results through Amazon Nova web grounding (Bedrock only) -------------------------------------
# Needs bedrock:InvokeTool on the amazon.nova_grounding system tool (the task role has it).
GROUNDED_PAGES = 8


def grounding_enabled():
    from services.llm.client import provider
    return provider() == 'bedrock'


def grounded_pages(scope, market='US', official_domains=()):
    """Pages about this model's trims and seats, found by one web search (Nova web grounding): the cited sources of
    one grounded answer. With official_domains, only the manufacturer's own pages on those domains."""
    if official_domains:
        prompt = (f"Find the manufacturer's own web pages ({', '.join(official_domains)}) that list the trims of the "
                  f'{scope} for the {market} market and their specifications, features and seats. '
                  f'Answer briefly and cite every page you used.')
    else:
        prompt = (f'Find web pages that list the trims of the {scope} and the seat features of each trim '
                  f'(heated, ventilated, power and memory seats; second-row and third-row seats). '
                  f"Prefer review and buyer-guide sites and the manufacturer's pages for the {market} market. "
                  f'Answer briefly and cite every page you used.')
    urls = [u for u in grounded_search(prompt) if not other_market(u, market)]
    if official_domains:
        urls = [u for u in urls if any((urlparse(u).hostname or '').endswith(d) for d in official_domains)]
    return urls[:GROUNDED_PAGES]


def grounded_search(prompt, timeout=60):
    """One tracked Nova search call; only cited public URLs leave this boundary."""
    import os
    from services.llm.client import SEARCH_MODEL, converse
    from services.validation.validator import public_url
    response = converse(os.getenv('LLM_SEARCH_MODEL') or SEARCH_MODEL, prompt, max_tokens=1500, timeout=timeout,
                        toolConfig={'tools': [{'systemTool': {'name': 'nova_grounding'}}]})
    urls = []
    for block in response['output']['message']['content']:
        citations = block.get('citationsContent', {})
        if isinstance(citations, dict):
            citations = citations.get('citations', [])
        for citation in citations:
            url = citation.get('location', {}).get('web', {}).get('url', '')
            if public_url(url):
                urls.append(url)
    return list(dict.fromkeys(urls))
