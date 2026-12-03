"""Google Search through Gemini and sitemap discovery. The network is faked."""
import asyncio
import unittest
from unittest.mock import patch


from services.agent import web_search


class SitemapTests(unittest.TestCase):
    def test_model_words_drop_year_market_and_brand(self):
        self.assertEqual(web_search.model_words('2026 TOYOTA GRAND HIGHLANDER (JP market)', 'toyota.jp'), ['grand', 'highlander'])
        self.assertEqual(web_search.model_words('2026 VOLKSWAGEN MULTIVAN', 'volkswagen-nutzfahrzeuge.de'), ['multivan'])

    def test_model_pages_keep_this_model_year_and_market(self):
        listed = ['https://www.toyota.com/camry/features/', 'https://www.toyota.com/espanol/camry/features/',
                  'https://www.toyota.com/camry/2024/specs/', 'https://www.toyota.com/camry/2026/specs/',
                  'https://www.toyota.com/en-ca/camry/specs/', 'https://www.toyota.com/corolla/specs/',
                  'https://www.toyota.com/grandhighlander/']
        with patch.object(web_search, 'sitemap_pages', side_effect=lambda d, w: [u for u in listed if web_search.names_model(u, w)]):
            pages = web_search.model_pages('2026 TOYOTA CAMRY', 'toyota.com')
        self.assertEqual(pages, ['https://www.toyota.com/camry/features/', 'https://www.toyota.com/camry/2026/specs/'])

    def test_spec_pages_use_the_market_spec_terms(self):
        listed = ['https://toyota.jp/alphard/index.html', 'https://toyota.jp/alphard/主要諸元表/']
        with patch.object(web_search, 'sitemap_pages', side_effect=lambda d, w: [u for u in listed if web_search.names_model(u, w)]):
            self.assertEqual(web_search.spec_pages('2026 TOYOTA ALPHARD (JP market)', ('toyota.jp',), 'JP'),
                             ['https://toyota.jp/alphard/主要諸元表/'])


    def test_review_sites_come_from_the_market_config(self):
        listed = {'caranddriver.com': ['https://www.caranddriver.com/toyota/camry/specs/2026/toyota_camry_2026'],
                  'truecar.com': ['https://www.truecar.com/used-cars-for-sale/listing/4T1/2026-toyota-camry/']}
        with patch.object(web_search, 'sitemap_pages', side_effect=lambda d, w: listed.get(d, [])):
            pages = asyncio.run(web_search.find_pages('2026 TOYOTA CAMRY', 'US'))
        self.assertEqual(pages, listed['caranddriver.com'])  # listings name no specs

    def test_unreadable_official_sitemaps_are_not_a_search_that_found_nothing(self):
        def blocked(domain, words):
            web_search._unreadable.add(domain)
            return []
        with patch.object(web_search, 'sitemap_pages', side_effect=blocked), patch.object(web_search, 'cited_urls', return_value=[]):
            self.assertIsNone(asyncio.run(web_search.find_official_urls('2026 HONDA ODYSSEY', [], ['honda.com'])))
        web_search._unreadable.clear()


class GoogleSearchTests(unittest.TestCase):
    def test_gemini_citations_are_the_grounding_chunks(self):
        from unittest.mock import MagicMock
        from services.llm import gateway
        reply = MagicMock(status_code=200)
        reply.json.return_value = {'candidates': [{'groundingMetadata': {'groundingChunks': [
            {'web': {'uri': 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/a'}}, {'retrievedContext': {}}]}}],
            'usageMetadata': {'promptTokenCount': 7, 'candidatesTokenCount': 3, 'thoughtsTokenCount': 2}}
        with patch.dict('os.environ', {'LLM_PROVIDER': 'gemini', 'GEMINI_API_KEY': 'g'}), \
                patch.object(gateway.httpx, 'post', return_value=reply) as post:
            urls, prompt_tokens, completion_tokens = gateway.grounded_search('find it', 'gemini-3-flash-preview')
        self.assertEqual(urls, ['https://vertexaisearch.cloud.google.com/grounding-api-redirect/a'])
        self.assertEqual((prompt_tokens, completion_tokens), (7, 5))
        self.assertTrue(post.call_args.args[0].endswith('/v1beta/models/gemini-3-flash-preview:generateContent'))
        self.assertEqual(post.call_args.kwargs['json']['tools'], [{'google_search': {}}])

    def test_litellm_citations_come_from_annotations_and_grounding_metadata(self):
        from services.llm import gateway
        data = {'choices': [{'message': {'content': 'x', 'annotations': [{'type': 'url_citation', 'url_citation': {'url': 'https://a.com/'}}]}}],
                'vertex_ai_grounding_metadata': [{'groundingChunks': [{'web': {'uri': 'https://b.com/'}}]}],
                'usage': {'prompt_tokens': 4, 'completion_tokens': 1}}
        with patch.dict('os.environ', {'LLM_PROVIDER': 'litellm', 'LITELLM_API_KEY': 'l'}), \
                patch.object(gateway.GatewayClient, '_post', return_value=data) as post:
            self.assertEqual(gateway.grounded_search('q', 'gemini-3-flash-preview'), (['https://a.com/', 'https://b.com/'], 4, 1))
        self.assertEqual(post.call_args.args[0]['tools'], [{'googleSearch': {}}])

    def test_each_search_counts_against_the_call_ceiling(self):
        from services.llm.tracker import TokenUsageTracker, set_tracker
        tracker = TokenUsageTracker(max_calls=1)
        set_tracker(tracker)
        try:
            with patch('services.llm.gateway.grounded_search', return_value=(['https://a.com/', 'https://a.com/'], 5, 1)):
                self.assertEqual(web_search.cited_urls('q'), ['https://a.com/'])
                with self.assertRaises(RuntimeError):
                    web_search.cited_urls('q')
        finally:
            set_tracker(None)
        self.assertEqual(tracker.model_calls, 1)

    def test_gap_fill_asks_the_questions_and_keeps_sitemap_pages(self):
        with patch.object(web_search, 'cited_urls', return_value=['https://www.caranddriver.com/review/']) as search, \
                patch.object(web_search, 'spec_pages', return_value=['https://www.motortrend.com/specs/']):
            pages = asyncio.run(web_search.find_pages('2026 HONDA ODYSSEY', 'US', ['heated rear seats?'], ['honda.com'], max_queries=2))
        self.assertEqual(pages, ['https://www.caranddriver.com/review/', 'https://www.motortrend.com/specs/'])
        self.assertIn('heated rear seats?', search.call_args.args[0])

    def test_a_failed_search_still_returns_the_sitemap_pages(self):
        with patch.object(web_search, 'cited_urls', side_effect=RuntimeError('budget')), \
                patch.object(web_search, 'spec_pages', return_value=['https://www.honda.com/odyssey/specs']):
            self.assertEqual(asyncio.run(web_search.find_official_urls('2026 HONDA ODYSSEY', [], ['honda.com'])),
                             ['https://www.honda.com/odyssey/specs'])


class ChatTurnTests(unittest.TestCase):
    def test_turns_alternate_and_start_with_the_user(self):
        from routers.chat import converse_turns
        turns = converse_turns([{'role': 'assistant', 'content': 'hi'}, {'role': 'user', 'content': 'a'},
                                {'role': 'user', 'content': 'b'}, {'role': 'assistant', 'content': ''}])
        self.assertEqual(turns, [{'role': 'user', 'content': [{'text': 'a\n\nb'}]}])
