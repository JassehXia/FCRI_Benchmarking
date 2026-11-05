"""Start Scrape form URL suggestion: known vehicles use config/vehicles.json, others fall back to the brand domain."""
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import main

VEHICLES = [
    {'class': 'MPV', 'brand': 'CHRYSLER', 'model': 'PACIFICA', 'url': None, 'skip': True},
    {'class': 'MPV', 'brand': 'CHRYSLER', 'model': 'PACIFICA', 'url': 'https://www.chrysler.com/pacifica.html'},
]


class SuggestUrlTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)

    def suggest(self, brand, model):
        with patch('routers.chat.KNOWN_VEHICLES', VEHICLES), patch('routers.chat.BRAND_DOMAINS', {'TOYOTA': 'toyota.com'}):
            return self.client.get('/api/agent/suggest-url', params={'brand': brand, 'model': model}).json()

    def test_known_vehicle_uses_saved_url_and_segment(self):
        self.assertEqual(self.suggest('Chrysler', 'Pacifica'),
                         {'url': 'https://www.chrysler.com/pacifica.html', 'market': 'US', 'known': True, 'segment': 'MPV'})

    def test_unknown_model_falls_back_to_brand_domain(self):
        self.assertEqual(self.suggest('Toyota', 'Grand Highlander'),
                         {'url': 'https://www.toyota.com/grand-highlander', 'market': 'US', 'known': False, 'segment': None})


if __name__ == '__main__':
    unittest.main()
