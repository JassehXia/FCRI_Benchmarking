"""Sitemap discovery. The network is faked."""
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
        with patch.object(web_search, 'sitemap_pages', side_effect=blocked):
            self.assertIsNone(asyncio.run(web_search.find_official_urls('2026 HONDA ODYSSEY', [], ['honda.com'])))
        web_search._unreadable.clear()


class ChatTurnTests(unittest.TestCase):
    def test_turns_alternate_and_start_with_the_user(self):
        from routers.chat import converse_turns
        turns = converse_turns([{'role': 'assistant', 'content': 'hi'}, {'role': 'user', 'content': 'a'},
                                {'role': 'user', 'content': 'b'}, {'role': 'assistant', 'content': ''}])
        self.assertEqual(turns, [{'role': 'user', 'content': [{'text': 'a\n\nb'}]}])


class GroundingTests(unittest.TestCase):
    def grounded(self, urls):
        return {'output': {'message': {'content': [{'text': 'answer'}, {'citationsContent': {'citations': [
            {'location': {'web': {'url': u}}} for u in urls]}}]}}, 'usage': {'inputTokens': 1, 'outputTokens': 1}}

    def test_grounded_search_keeps_cited_public_urls_once(self):
        response = self.grounded(['https://www.kbb.com/honda/hr-v/2027/specs/', 'https://www.kbb.com/honda/hr-v/2027/specs/',
                                  'file:///etc/passwd'])
        with patch('services.llm.client.converse', return_value=response) as call:
            urls = web_search.grounded_search('find it')
        self.assertEqual(urls, ['https://www.kbb.com/honda/hr-v/2027/specs/'])
        self.assertEqual(call.call_args.kwargs['toolConfig'], {'tools': [{'systemTool': {'name': 'nova_grounding'}}]})

    def test_official_search_adds_only_the_makers_grounded_pages_on_bedrock(self):
        response = self.grounded(['https://automobiles.honda.com/hr-v/specs', 'https://www.kbb.com/honda/hr-v/'])
        with patch.dict('os.environ', {'LLM_PROVIDER': 'bedrock'}),                 patch.object(web_search, 'spec_pages', return_value=['https://automobiles.honda.com/hr-v']),                 patch('services.llm.client.converse', return_value=response):
            urls = asyncio.run(web_search.find_official_urls('2027 HONDA HR-V', [], ['honda.com']))
        self.assertEqual(urls, ['https://automobiles.honda.com/hr-v', 'https://automobiles.honda.com/hr-v/specs'])

    def test_no_grounding_off_bedrock(self):
        with patch.dict('os.environ', {'LLM_PROVIDER': 'litellm'}),                 patch.object(web_search, 'spec_pages', return_value=[]),                 patch('services.llm.client.converse') as call:
            asyncio.run(web_search.find_pages('2027 HONDA HR-V'))
        call.assert_not_called()
