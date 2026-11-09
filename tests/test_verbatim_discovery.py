import unittest
from unittest.mock import AsyncMock, patch
import httpx

from services.agent import verbatims
from services.agent import verbatim_discovery as discovery

REQUEST = {'brand': 'HONDA', 'model': 'ODYSSEY', 'years': [2026], 'market': 'US'}


class DiscoveryTests(unittest.IsolatedAsyncioTestCase):
    async def test_searches_reddit_x_forums_and_independent_reviews(self):
        async def search(query):
            if 'site:reddit.com' in query:
                return [{'url': 'https://www.reddit.com/r/HondaOdyssey/comments/abc/seats/', 'text': '2026 Honda Odyssey seat comfort'}]
            if 'site:x.com' in query:
                return [{'url': 'https://x.com/driver/status/123', 'text': 'Honda Odyssey seating'}]
            if 'forum' in query:
                return [{'url': 'https://www.odyclub.com/threads/2026-seat-comfort.123/', 'text': 'Honda Odyssey seat comfort'}]
            return [{'url': 'https://www.caranddriver.com/honda/odyssey', 'text': 'Honda Odyssey review'}]
        with patch.object(discovery, 'search_public', side_effect=search) as calls:
            urls = await discovery.discover_urls(REQUEST)
        self.assertEqual(calls.await_count, 4)
        self.assertEqual(len(urls), 4)
        self.assertTrue(any('reddit.com' in url for url in urls))
        self.assertTrue(any('x.com' in url for url in urls))
        self.assertTrue(any('odyclub.com' in url for url in urls))

    async def test_filters_marketing_search_pages_unrelated_and_private_links(self):
        results = [
            {'url': 'https://dealer.example.com/2026-odyssey-review', 'text': 'Honda Odyssey seats'},
            {'url': 'https://www.hondainfocenter.com/2026/Odyssey/', 'text': 'Honda Odyssey seats'},
            {'url': 'https://www.reddit.com/search/?q=odyssey', 'text': 'Honda Odyssey seats'},
            {'url': 'https://x.com/search?q=odyssey', 'text': 'Honda Odyssey seats'},
            {'url': 'https://www.reddit.com/r/cars/comments/abc/', 'text': 'Toyota Sienna seats'},
            {'url': 'http://127.0.0.1/threads/odyssey', 'text': 'Honda Odyssey seats'},
        ]
        with patch.object(discovery, 'search_public', AsyncMock(return_value=results)):
            with self.assertRaisesRegex(RuntimeError, 'No eligible'):
                await discovery.discover_urls(REQUEST)

    def test_source_classification(self):
        for url in ('https://reddit.com/r/cars/comments/123/', 'https://x.com/owner/status/123',
                    'https://twitter.com/owner/status/123', 'https://new-car-community.example/threads/comfort.12/'):
            self.assertEqual(discovery.source_category(url), 'owner')
        self.assertEqual(discovery.source_category('https://www.edmunds.com/honda/odyssey/consumer-reviews/'), 'owner')
        self.assertEqual(discovery.source_category('https://www.motortrend.com/reviews/2026-honda-odyssey/'), 'expert')
        self.assertIsNone(discovery.source_category('https://motortrend.com.evil.example/reviews/'))

    def test_search_parser_unwraps_links_without_using_snippets_as_quotes(self):
        html = '<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.odyclub.com%2Fthreads%2Fseats.12%2F">Odyssey comfort</a><span class="result__snippet">Honda Odyssey owner feedback</span></div>'
        results = discovery.parse_search(html, 'duckduckgo')
        self.assertEqual(results[0]['url'], 'https://www.odyclub.com/threads/seats.12/')
        self.assertNotIn('quote', results[0])

    async def test_blocked_search_falls_back_without_bypassing_the_block(self):
        transport = httpx.MockTransport(lambda request: httpx.Response(
            202 if 'duckduckgo' in request.url.host else 200,
            text='blocked' if 'duckduckgo' in request.url.host else
            '<rss><channel><item><title>Honda Odyssey owner seats</title><link>https://www.odyclub.com/threads/seats.12/</link></item></channel></rss>'))
        client = httpx.AsyncClient(transport=transport)
        with patch.object(discovery.httpx, 'AsyncClient', return_value=client):
            results = await discovery.search_public('Honda Odyssey owner seats')
        self.assertEqual(results[0]['url'], 'https://www.odyclub.com/threads/seats.12/')

    async def test_one_failed_query_does_not_discard_other_platform_results(self):
        async def search(query):
            if 'forum' not in query:
                raise RuntimeError('blocked')
            return [{'url': 'https://www.odyclub.com/threads/seats.12/', 'text': 'Honda Odyssey seats'}]
        with patch.object(discovery, 'search_public', side_effect=search):
            self.assertEqual(await discovery.discover_urls(REQUEST), ['https://www.odyclub.com/threads/seats.12/'])


if __name__ == '__main__':
    unittest.main()
