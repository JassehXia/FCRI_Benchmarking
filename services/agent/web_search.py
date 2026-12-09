"""Find web pages: AgentCore Web Search on AWS, plus the sitemaps that manufacturer and review sites publish.

Search engines show bot checks to automated browsers and scripts, so on AWS (LLM_PROVIDER=bedrock) searching goes
through AgentCore's Web Search API ($0.007 a query, tracked as cost, not as a model call); a failed search raises, it
is not skipped. Elsewhere only sitemaps are read (robots.txt "Sitemap:" lines, else /sitemap.xml): a model's pages are
found by its name in the page address. Only the page addresses are used: the pages are then opened, captured and read
like any other source, and a fact counts only if its exact quote is on the page.
"""
import asyncio
import gzip
import logging
import re
from functools import lru_cache
from urllib.parse import parse_qsl, unquote, urlencode, urlparse, urlsplit, urlunsplit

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
    """The manufacturer's main page of a model (the collection's start page): one web search, then the sitemap."""
    urls = await asyncio.to_thread(search_urls, f'{scope} official site', (domain,), market, 5)
    try:
        urls += await asyncio.to_thread(model_pages, scope, domain, market)
    except Exception as exc:
        logger.warning('Sitemap read failed for %s: %s', domain, exc)
    return list(dict.fromkeys(urls))[:5]


async def find_official_urls(scope, trims, official_domains, market='US'):
    """The manufacturer's own spec, feature and trim pages (read first, before the browser agent): one web search,
    plus the official sitemaps. None when there is no web search and no official sitemap could be read, so later runs
    don't remember it as a search that found nothing."""
    wanted = ' '.join(trims) if trims else 'trims compare'
    query = f'{scope} {wanted} specifications features seats'
    found, pages = await asyncio.gather(asyncio.to_thread(search_urls, query, tuple(official_domains), market, 8),
                                        asyncio.to_thread(spec_pages, scope, tuple(official_domains), market, 8))
    if not search_enabled() and not pages and all(d in _unreadable for d in official_domains):
        return None
    return list(dict.fromkeys(found + pages))


async def find_pages(scope, market='US', questions=(), max_queries=0):
    """Spec and review pages for this model: one web search per question, at most max_queries spread across the list
    (so the rear rows' fields get asked too), plus the market's review sites' sitemaps (config review_sites)."""
    sites = tuple(MARKETS[market].get('review_sites') or [])
    questions = list(questions)
    step = max(1, len(questions) // max_queries) if max_queries else 1
    queries = [f'{scope} {q}'[:200] for q in questions[::step][:max_queries]]
    results = await asyncio.gather(*(asyncio.to_thread(search_urls, q, (), market, 5) for q in queries),
                                   asyncio.to_thread(spec_pages, scope, sites, market, 10, False))
    return list(dict.fromkeys(u for result in results for u in result))[:15]


# ---- AgentCore Web Search (AWS only) -----------------------------------------------------------------------------
# Needs bedrock-agentcore:InvokeWebSearch on arn:aws:bedrock-agentcore:<region>:aws:tool/web-search.v1.
SEARCH_COST = 0.007  # USD per query: $7 per 1,000 (AWS, 2026)
TRACKING = re.compile(r'^(utm_.*|gclid|gclsrc|gad_source|fbclid|msockid)$', re.I)


def search_enabled():
    from services.llm.client import provider
    return provider() == 'bedrock'


@lru_cache(maxsize=1)
def _search_client():
    import boto3
    from services.llm.client import region
    return boto3.client('bedrock-agentcore', region_name=region())


def search(query, domains=(), market='US', limit=8):
    """One web search: [{url, title, text}] for this market, tracking parameters dropped. [] when web search is off
    (not on AWS); a failed search raises."""
    if not search_enabled():
        return []
    from services.llm.tracker import get_tracker
    from services.validation.validator import public_url
    extra = {'filters': {'domainFilter': {'include': list(domains)}}} if domains else {}
    response = _search_client().invoke_web_search(webSearchId='web-search.v1', searchQuery=query[:200],
                                                   maxResults=min(25, limit), userLocation={'country': market}, **extra)
    if tracker := get_tracker():
        tracker.record_call('agentcore-web-search', 0, 0, cost=SEARCH_COST)
    found = []
    for result in response.get('results', []):
        parts = urlsplit(result.get('url', ''))
        url = urlunsplit(parts._replace(query=urlencode([(k, v) for k, v in parse_qsl(parts.query) if not TRACKING.match(k)])))
        if public_url(url) and not other_market(url, market):
            found.append({'url': url, 'title': result.get('title', ''), 'text': result.get('text', '')})
    logger.info('Web search %r: %d result(s)', query, len(found))
    return found


def search_urls(query, domains=(), market='US', limit=8):
    return list(dict.fromkeys(r['url'] for r in search(query, domains, market, limit)))
