import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from scripts import collect_batch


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
