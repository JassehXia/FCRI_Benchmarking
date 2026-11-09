"""Public search for owner conversations, independent of specification discovery."""
import asyncio
import os
import re
import xml.etree.ElementTree as ET
from itertools import zip_longest
from urllib.parse import parse_qs, urlsplit

import httpx
from bs4 import BeautifulSoup

from services.interpretation.locales import MARKETS
from services.validation.validator import public_url

OWNER_HOSTS = ('reddit.com', 'x.com', 'twitter.com')
FORUM_PATH = re.compile(r'/(?:threads?|forums?|topics?|discussions?|posts?|t)/', re.I)


def host_is(host, domain):
    return host == domain or host.endswith('.' + domain)


def source_category(url):
    if not public_url(url):
        return None
    parsed = urlsplit(url)
    host, path = parsed.hostname.lower(), parsed.path.lower()
    if any(host_is(host, d) for d in OWNER_HOSTS):
        if host_is(host, 'reddit.com'):
            return 'owner' if '/comments/' in path else None
        return 'owner' if re.search(r'/status/\d+', path) else None
    if FORUM_PATH.search(path):
        return 'owner'
    if any(host_is(host, d) for d in MARKETS['US']['review_sites']):
        return 'owner' if re.search(r'consumer[-/]reviews|owner[-/]reviews', path) else 'expert'
    return None


def parse_search(body, engine):
    if engine == 'bing':
        root = ET.fromstring(body)
        return [{'url': n.findtext('link') or '',
                 'text': (n.findtext('title') or '') + ' ' + (n.findtext('description') or '')}
                for n in root.findall('./channel/item')][:12]
    soup = BeautifulSoup(body, 'html.parser')
    results = []
    for anchor in soup.select('a.result__a')[:12]:
        url = anchor.get('href', '')
        if url.startswith('//'):
            url = 'https:' + url
        if host_is(urlsplit(url).hostname or '', 'duckduckgo.com'):
            url = parse_qs(urlsplit(url).query).get('uddg', [''])[0]
        container = anchor.find_parent(class_='result')
        results.append({'url': url, 'text': (container or anchor).get_text(' ', strip=True)})
    return results


async def search_public(query):
    # shortcut: public search HTML/RSS can be blocked; use Bedrock grounding when the account permits it.
    results, failures = [], []
    async with httpx.AsyncClient(timeout=12, follow_redirects=False) as client:
        for engine, endpoint, params in (
            ('duckduckgo', 'https://html.duckduckgo.com/html/', {'q': query}),
            ('bing', 'https://www.bing.com/search', {'q': query, 'format': 'rss'}),
        ):
            try:
                response = await client.get(endpoint, params=params)
                if response.status_code != 200:
                    raise RuntimeError(f'HTTP {response.status_code}')
                if len(response.content) > 1_000_000:
                    raise RuntimeError('Search response too large')
                results.extend(parse_search(response.text, engine))
            except (httpx.HTTPError, RuntimeError, ET.ParseError) as exc:
                failures.append(f'{engine}: {exc}')
    if not results:
        raise RuntimeError('Public search unavailable: ' + '; '.join(failures))
    return results


async def discover_urls(request, notes=None, timeout=60):
    """Search citations/snippets discover pages; captured page text remains the only evidence."""
    vehicle = f'"{request["brand"]} {request["model"]}" {request["years"][0]}'
    provider = os.getenv('VERBATIM_SEARCH_PROVIDER', 'public').strip().lower()
    if provider not in ('public', 'bedrock'):
        raise ValueError('VERBATIM_SEARCH_PROVIDER must be public or bedrock')
    if notes is None:
        notes = []
    if provider == 'bedrock':
        from services.agent.web_search import grounded_search
        from services.llm.tracker import get_tracker
        tracker = get_tracker()
        if tracker and tracker.max_calls is not None and tracker.max_calls - tracker.model_calls < 2:
            notes.append('Bedrock discovery skipped to retain one model call for quote extraction; using public search')
        else:
            try:
                prompt = (f'Find US English seating comfort opinions about the {vehicle}. '
                          'Find individual Reddit discussions, X/Twitter posts, car forum threads, owner reviews, '
                          'and independent professional reviews. Prefer owner experiences. Exclude dealers and marketing. '
                          'The requested model year must be supported in the review or individual post. '
                          'Find up to six distinct pages, across multiple sites. Answer briefly and cite each page.')
                urls = await asyncio.to_thread(grounded_search, prompt, timeout=timeout)
                urls = [u for u in urls if source_category(u)][:6]
                if urls:
                    notes.append('Discovery: Amazon Nova web grounding (one model call)')
                    return urls
                notes.append('Bedrock discovery returned no eligible citations; using public search')
            except Exception as exc:
                notes.append(f'Bedrock discovery unavailable; using public search: {exc}')
    else:
        notes.append('Discovery: public search')
    queries = [f'{vehicle} seats comfort site:reddit.com',
               f'{vehicle} seats comfort (site:x.com OR site:twitter.com)',
               f'{vehicle} seats comfort owner forum',
               f'{vehicle} seating independent review -dealer -dealership']
    batches = await asyncio.gather(*(search_public(q) for q in queries), return_exceptions=True)
    buckets, failures = [], []
    for batch in batches:
        if isinstance(batch, Exception):
            failures.append(str(batch))
            continue
        eligible = []
        for result in batch:
            url = result['url']
            haystack = re.sub(r'\W+', '', result['text'] + ' ' + url).casefold()
            model = re.sub(r'\W+', '', request['model']).casefold()
            if model and model in haystack and source_category(url):
                eligible.append(url)
        buckets.append(eligible)
    # Interleave platform queries before applying the page limit.
    urls = list(dict.fromkeys(u for group in zip_longest(*buckets) for u in group if u))
    if not urls:
        raise RuntimeError('No eligible owner/forum/review links found. ' + '; '.join(failures))
    return urls[:6]
