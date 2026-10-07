"""Find web pages through the gateway's Google Search grounding.

Search engines show bot checks to automated browsers, so searching happens through the LLM gateway instead.
Only the cited page addresses are used. The search model's own answer is discarded: the pages are opened,
captured and read like any other source, and a fact counts only if its exact quote is on the page.
"""
import asyncio
import logging
import os

from openai import OpenAI

from services.llm.client import settings

logger = logging.getLogger(__name__)


def cited_urls(question, limit=5):
    client = OpenAI(**settings(), timeout=90, max_retries=0)
    from services.llm.tracker import reserve_call, get_tracker
    reserve_call()
    response = client.chat.completions.create(
        model=os.getenv('LLM_SEARCH_MODEL', 'gemini-3-flash-preview'),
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


async def find_pages(scope, questions, official_domains, max_queries=4):
    """questions: list of short question strings. Returns de-duplicated cited URLs from at most max_queries
    parallel searches; questions are spread across them so none is dropped."""
    size = max(6, -(-len(questions) // max(1, max_queries)))
    groups = [questions[i:i + size] for i in range(0, len(questions), size)][:max_queries]
    prompts = [f'Find detailed specification pages (manufacturer site {", ".join(official_domains)} or its newsroom first, then '
               f'spec/review sites such as cars.com, caranddriver.com, motortrend.com, kbb.com) that answer these questions '
               f'about the {scope}:\n' + '\n'.join(f'- {q}' for q in group) for group in groups]
    results = await asyncio.gather(*(asyncio.to_thread(cited_urls, p) for p in prompts), return_exceptions=True)
    urls = []
    for result in results:
        if isinstance(result, Exception):
            logger.warning('Grounded search failed: %s', result)
            continue
        urls += result
    return list(dict.fromkeys(urls))[:10]
