import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from scripts import collect_batch
from types import SimpleNamespace


def page(url, title):
    return {'kind': 'web', 'url': url, 'title': title, 'text': title, 'grids': [], 'retrieved_at': ''}


class StartPageTests(unittest.IsolatedAsyncioTestCase):
    async def find(self, vehicle, pages):
        async def fake_open(urls, found, **kwargs):
            for p in pages:
                found.add(dict(p))
        with patch('services.agent.web_search.find_model_page', AsyncMock(return_value=['https://redirect/1'])), \
             patch('services.agent.browsing.open_pages', fake_open):
            return await collect_batch.find_start_url(vehicle)

    async def test_first_official_page_naming_the_model(self):
        vehicle = {'class': 'HD3', 'brand': 'MAZDA', 'model': 'CX-90', 'years': [2026]}
        url, _ = await self.find(vehicle, [page('https://www.cars.com/mazda/cx-90', '2026 Mazda CX-90 review'),
                                           page('https://www.mazdausa.com/vehicles/cx-50', 'Mazda CX-50'),
                                           page('https://www.mazdausa.com/vehicles/cx-90', '2026 Mazda CX-90')])
        self.assertEqual(url, 'https://www.mazdausa.com/vehicles/cx-90')

    async def test_no_official_page_means_no_url(self):
        vehicle = {'class': 'HD3', 'brand': 'MAZDA', 'model': 'CX-90', 'years': [2026]}
        url, _ = await self.find(vehicle, [page('https://www.cars.com/mazda/cx-90', '2026 Mazda CX-90')])
        self.assertIsNone(url)

    async def test_brand_without_domain_makes_no_call(self):
        with patch('services.agent.web_search.find_model_page', AsyncMock()) as search:
            url, calls = await collect_batch.find_start_url({'brand': 'UNKNOWN', 'model': 'X', 'years': [2026]})
        self.assertEqual((url, calls), (None, 0))
        search.assert_not_called()


class VehicleFileTests(unittest.TestCase):
    def test_found_url_is_saved_and_skipped_entries_are_hidden(self):
        entries = [{'class': 'HD3', 'brand': 'MAZDA', 'model': 'CX-90', 'years': [2026], 'url': None},
                   {'class': 'MPV', 'brand': 'CHRYSLER', 'model': 'PACIFICA', 'years': [2026], 'url': None, 'skip': True}]
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'vehicles.json'
            path.write_text(json.dumps(entries))
            with patch.object(collect_batch, 'VEHICLES', path):
                self.assertEqual([v['model'] for v in collect_batch.load_vehicles([], [])], ['CX-90'])
                collect_batch.save_start_url(entries[0], 'https://www.mazdausa.com/vehicles/cx-90')
                saved = json.loads(path.read_text())
        self.assertEqual(saved[0]['url'], 'https://www.mazdausa.com/vehicles/cx-90')
        self.assertEqual(saved[0]['url_source'], 'search')
        self.assertIsNone(saved[1]['url'])


class FeedbackSequenceTests(unittest.IsolatedAsyncioTestCase):
    def args(self):
        return SimpleNamespace(gap_fill_calls=12, max_model_calls=26, retry_discovery=False, keep_history=False,
                               no_verbatims=False, no_web_search=False, verbatim_url=['https://example.com/review'])

    def test_spec_passes_defer_feedback_and_keep_supplied_urls(self):
        vehicle = {'brand': 'HONDA', 'model': 'ODYSSEY', 'class': 'MPV', 'url': 'https://automobiles.honda.com/odyssey'}
        for gap in (False, True):
            request = collect_batch.build_request(vehicle, 2026, self.args(), reuse_run_id=4 if gap else None, gap_fill=gap)
            self.assertFalse(request['collect_verbatims'])
            self.assertEqual(request['verbatim_urls'], ['https://example.com/review'])

    async def test_final_research_uses_only_final_pass_leftovers(self):
        request = {'brand': 'HONDA', 'model': 'ODYSSEY', 'market': 'US', 'years': [2026],
                   'max_model_calls': 12, 'total_timeout': 1200, 'reuse_run_id': 3}
        status = {'run_id': 4, 'status': 'partial', 'request': request, 'sources': {},
                  'elapsed_seconds': 400, 'token_usage': {'model_calls': 11, 'prompt_tokens': 100, 'completion_tokens': 20}}
        result = {'run_id': 3, 'gap_fill_run_id': 4, 'calls': 30, 'prompt_tokens': 200, 'completion_tokens': 40}
        async def research(run):
            self.assertTrue(run.request['collect_verbatims'])
            self.assertIsNone(run.request['reuse_run_id'])
            self.assertEqual(run.tracker.max_calls - run.tracker.model_calls, 1)
            self.assertLessEqual(run.left(), 800)
            run.tracker.reserve_call()
            run.data['verbatims'] = {'status': 'empty'}
        with patch.object(collect_batch, 'collection_status', return_value=status) as lookup, \
             patch('services.agent.verbatims.research', research), \
             patch('services.agent.seat_pipeline.Run.save', AsyncMock()) as save:
            result = await collect_batch.collect_feedback(result, self.args())
        lookup.assert_called_once_with(4)
        save.assert_awaited_once_with('partial')
        self.assertEqual(result['calls'], 31)
