"""Sitemap discovery. The network is faked."""
import asyncio
import unittest
from unittest.mock import MagicMock, patch


from services.agent import web_search
from services.llm.tracker import TokenUsageTracker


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
        with patch.object(web_search, 'sitemap_pages', side_effect=blocked):
            self.assertIsNone(asyncio.run(web_search.find_official_urls('2026 HONDA ODYSSEY', [], ['honda.com'])))
        web_search._unreadable.clear()


class ChatTurnTests(unittest.TestCase):
    def test_turns_alternate_and_start_with_the_user(self):
        from routers.chat import converse_turns
        turns = converse_turns([{'role': 'assistant', 'content': 'hi'}, {'role': 'user', 'content': 'a'},
                                {'role': 'user', 'content': 'b'}, {'role': 'assistant', 'content': ''}])
        self.assertEqual(turns, [{'role': 'user', 'content': [{'text': 'a\n\nb'}]}])


class AgentCoreSearchTests(unittest.TestCase):
    def results(self, urls):
        return {'results': [{'url': u, 'title': 't', 'text': 'x'} for u in urls]}

    def test_search_keeps_this_markets_public_urls_without_tracking(self):
        client = MagicMock()
        client.invoke_web_search.return_value = self.results([
            'https://www.kia.com/us/en/sportage?gclid=abc&model=x', 'https://www.kia.com/mx/showroom/sportage.html',
            'file:///etc/passwd'])
        tracker = TokenUsageTracker(max_calls=5)
        with patch.dict('os.environ', {'LLM_PROVIDER': 'bedrock'}),                 patch.object(web_search, '_search_client', return_value=client),                 patch('services.llm.tracker.get_tracker', return_value=tracker):
            urls = web_search.search_urls('2027 Kia Sportage', ('kia.com',))
        self.assertEqual(urls, ['https://www.kia.com/us/en/sportage?model=x'])
        kwargs = client.invoke_web_search.call_args.kwargs
        self.assertEqual((kwargs['webSearchId'], kwargs['filters'], kwargs['userLocation']),
                         ('web-search.v1', {'domainFilter': {'include': ['kia.com']}}, {'country': 'US'}))
        self.assertEqual((tracker.model_calls, tracker.total_cost_usd), (0, web_search.SEARCH_COST))  # cost, not a call

    def test_official_search_merges_search_and_sitemap_pages(self):
        with patch.object(web_search, 'search_urls', return_value=['https://www.honda.com/hr-v/specs']),                 patch.object(web_search, 'spec_pages', return_value=['https://www.honda.com/hr-v']):
            urls = asyncio.run(web_search.find_official_urls('2027 HONDA HR-V', [], ['honda.com']))
        self.assertEqual(urls, ['https://www.honda.com/hr-v/specs', 'https://www.honda.com/hr-v'])

    def test_field_questions_are_spread_across_the_searches(self):
        with patch.object(web_search, 'search_urls', return_value=[]) as search,                 patch.object(web_search, 'spec_pages', return_value=[]):
            asyncio.run(web_search.find_pages('2027 HONDA HR-V', 'US', [f'q{i}' for i in range(8)], max_queries=4))
        self.assertEqual([c.args[0] for c in search.call_args_list],
                         ['2027 HONDA HR-V q0', '2027 HONDA HR-V q2', '2027 HONDA HR-V q4', '2027 HONDA HR-V q6'])

    def test_no_search_off_aws(self):
        with patch.dict('os.environ', {'LLM_PROVIDER': 'litellm'}), patch.object(web_search, '_search_client') as client:
            self.assertEqual(web_search.search('2027 HONDA HR-V'), [])
        client.assert_not_called()
