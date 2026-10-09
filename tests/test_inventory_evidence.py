import unittest
from schemas.evidence import Column
from services.agent.browsing import shows_configuration
from services.agent.seat_pipeline import short_drive

TABS = 'select limited pinnacle'  # every per-trim page repeats all trim tabs


def page(trim, drive):
    return {'url': f'https://www.chrysler.com/pacifica/specs.{trim}.html', 'title': '2026 Chrysler Pacifica Specs',
            'text': f'{TABS} Powertrain Drive type {drive} Transmission 9-speed automatic', 'grids': [{'rows': []}]}


class InventoryEvidenceTests(unittest.TestCase):
    def test_per_trim_spec_page_proves_only_its_own_trim_and_drive(self):
        limited_fwd = page('limited', 'Front-wheel')
        self.assertTrue(shows_configuration(Column(trim='Limited', configuration='FWD', quote='limited FWD'), limited_fwd))
        self.assertTrue(shows_configuration(Column(trim='Limited', configuration='Front-wheel', quote='x'), limited_fwd))
        self.assertFalse(shows_configuration(Column(trim='Limited', configuration='AWD', quote='limited AWD'), limited_fwd))
        self.assertFalse(shows_configuration(Column(trim='Select', configuration='FWD', quote='select FWD'), limited_fwd))

    def test_exact_quote_still_works_and_pages_without_tables_need_it(self):
        comparison = {'url': 'https://x.com/compare', 'title': '', 'text': 'LE 2.5L FWD | XLE 2.5L AWD', 'grids': []}
        self.assertTrue(shows_configuration(Column(trim='XLE', configuration='AWD', quote='XLE 2.5L AWD'), comparison))
        self.assertFalse(shows_configuration(Column(trim='XLE', configuration='AWD', quote='XLE AWD'), comparison))

    def test_drive_words_without_drive(self):
        self.assertEqual([short_drive(x) for x in ['Front-wheel', 'All-wheel', 'front-wheel drive']], ['FWD', 'AWD', 'FWD'])
