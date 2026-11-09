import unittest
from unittest.mock import AsyncMock, patch

from schemas.evidence import Fact
from services.agent.seat_pipeline import foreign_manual
from tests.test_seat_pipeline import collector

MANUAL_URL = 'https://assets.sia.toyota.com/publications/en/om-s/OM08082U/pdf/OM08082U.pdf'


def fact(field, value, quote, trims=('ALL',)):
    return Fact(field=field, value=value, availability='standard', trims=list(trims), source_id='s9', quote=quote)


class ManualFactTests(unittest.IsolatedAsyncioTestCase):
    async def read(self, facts):
        c = collector()  # 2026 Toyota Camry
        keys = [c.add_config('LE', 'FWD', 'ICE'), c.add_config('XLE', 'AWD', 'ICE')]
        c.sources['s9'] = {'url': MANUAL_URL, 'kind': 'manual', 'title': 'owner\'s manual', 'text': 'manual text',
                           'grids': [], 'retrieved_at': '2026-11-06T00:00:00Z'}
        with patch('services.agent.seat_pipeline.extract_facts', AsyncMock(return_value=facts)):
            await c.apply_facts({'s9': dict(c.sources['s9'], excerpt='manual text')}, ['mid_slide', 'mid_recline'])
        return c, keys

    async def test_manual_mechanics_apply_to_every_trim_as_official(self):
        c, keys = await self.read([fact('mid_slide', 'MAN', 'Pull the lever to slide the second row seat')])
        for key in keys:
            row = c.settle(key, False)
            self.assertEqual(row['mid_slide'], 'MAN')
            self.assertEqual(row['provenance']['mid_slide']['status'], 'official')

    async def test_if_equipped_and_other_fields_are_ignored(self):
        c, keys = await self.read([
            fact('mid_recline', 'PWR', 'Power reclining second row seats (if equipped)'),
            fact('fr_heat', 'O', 'Seat heaters warm the front seats')])
        for key in keys:
            self.assertEqual(c.evidence[key], {})

    async def test_no_manual_means_no_call(self):
        c = collector()
        c.add_config('LE', 'FWD', 'ICE')
        extract = AsyncMock()
        with patch('services.media.finder.owners_manual', AsyncMock(return_value=(None, None))), \
                patch('services.agent.seat_pipeline.extract_facts', extract):
            await c.read_owners_manual()
        extract.assert_not_called()
        self.assertTrue(any('owner\'s manual' in l.lower() for l in c.run.data['limitations']))


class ForeignManualTests(unittest.TestCase):
    def test_other_markets_manuals_are_rejected(self):
        self.assertTrue(foreign_manual('https://www.kia.com/content/dam/kwcms/au/en/files/owners-manuals/carnival/x.pdf', 'US'))
        self.assertTrue(foreign_manual('https://www.toyota.ca/content/dam/toyota/documents/manuals/en/OM06266U/OM06266U.pdf', 'US'))
        self.assertFalse(foreign_manual(MANUAL_URL, 'US'))


if __name__ == '__main__':
    unittest.main()
