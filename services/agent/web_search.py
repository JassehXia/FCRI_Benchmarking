"""Find web pages through the gateway's Google Search grounding.

Search engines show bot checks to automated browsers, so searching happens through the LLM gateway instead.
Only the cited page addresses are used. The search model's own answer is discarded: the pages are opened,
captured and read like any other source, and a fact counts only if its exact quote is on the page.
"""
import asyncio
import logging
import os

from openai import OpenAI

from services.interpretation.locales import MARKETS, language_names
from services.llm.client import create, settings

logger = logging.getLogger(__name__)


def cited_urls(question, limit=5):
    client = OpenAI(**settings(), timeout=90, max_retries=0)
    from services.llm.tracker import get_tracker
    response = create(
        client, model=os.getenv('LLM_SEARCH_MODEL', 'gemini-3-flash-preview'),
        messages=[{'role': 'user', 'content': question}],
        extra_body={'tools': [{'googleSearch': {}}]})
    tracker = get_tracker()
    if tracker and response.usage:
        tracker.record_call(response.model, response.usage.prompt_tokens or 0, response.usage.completion_tokens or 0)
    message = response.choices[0].message
    urls = [a.url_citation.url for a in (message.annotations or []) if a.type == 'url_citation']
    chunks = ((response.model_extra or {}).get('vertex_ai_grounding_metadata') or [{}])
    for metadata in chunks if isinstance(chunks, list) else [chunks]:
        urls += [c['web']['uri'] for c in (metadata or {}).get('groundingChunks', []) if c.get('web', {}).get('uri')]
    return list(dict.fromkeys(urls))[:limit]


def market_hint(market):
    """e.g. ' for the CN market (search in Chinese and English)'."""
    return f' for the {market} market (search in {" and ".join(language_names(market))})'


async def find_model_page(scope, domain, market='US'):
    """One grounded search for the manufacturer's main page of a model (the collection's start page)."""
    prompt = (f'Find the official {domain} page for the {scope}{market_hint(market)}: the model page or its features / '
              f'specifications page on {domain}, not a dealer, news or review site.')
    try:
        return await asyncio.to_thread(cited_urls, prompt, 5)
    except Exception as exc:
        logger.warning('Model page search failed: %s', exc)
        return []


async def find_official_urls(scope, trims, official_domains, market='US'):
    """One grounded search for the manufacturer's own spec or comparison pages (search first, before the browser agent).
    Cited addresses may be search redirects; the page actually opened decides whether it is official."""
    wanted = f' for these trims: {", ".join(trims)}' if trims else ', ideally a comparison listing every trim'
    prompt = (f'Find pages on the manufacturer site ({", ".join(official_domains)}) that show the full seat and interior '
              f'specifications of the {scope}{market_hint(market)}{wanted}: specifications, features or trim comparison '
              f'pages. Only the manufacturer site, not dealer, news, review or spec sites.')
    try:
        return await asyncio.to_thread(cited_urls, prompt, 6)
    except Exception as exc:
        logger.warning('Official page search failed: %s', exc)
        return []


async def find_pages(scope, questions, official_domains, max_queries=4, market='US'):
    """questions: list of short question strings. Returns de-duplicated cited URLs from at most max_queries
    parallel searches; questions are spread across them so none is dropped."""
    size = max(6, -(-len(questions) // max(1, max_queries)))
    groups = [questions[i:i + size] for i in range(0, len(questions), size)][:max_queries]
    sites = MARKETS[market].get('review_sites') or []
    examples = f' such as {", ".join(sites)}' if sites else ''
    prompts = [f'Find detailed specification pages (manufacturer site {", ".join(official_domains)} or its newsroom first, then '
               f'spec/review sites covering that market{examples}) that answer these questions '
               f'about the {scope}{market_hint(market)}:\n' + '\n'.join(f'- {q}' for q in group) for group in groups]
    results = await asyncio.gather(*(asyncio.to_thread(cited_urls, p) for p in prompts), return_exceptions=True)
    urls = []
    for result in results:
        if isinstance(result, Exception):
            logger.warning('Grounded search failed: %s', result)
            continue
        urls += result
    return list(dict.fromkeys(urls))[:10]
