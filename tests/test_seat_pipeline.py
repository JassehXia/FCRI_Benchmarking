import unittest
from unittest.mock import AsyncMock, patch

from schemas.evidence import Column, PageIdentity
from services.scraping.page_capture import cell_status, is_seat_row, package_name
from services.interpretation.seat_fields import seat_rows
from services.agent.seat_pipeline import Collector, Run, combine, keep_supported_values, short_drive

REQUEST = {'brand': 'Toyota', 'model': 'Camry', 'market': 'US', 'site_url': 'https://www.toyota.com/camry/features/',
           'official_domains': ['toyota.com'], 'years': [2026], 'max_configurations': 20, 'max_steps': 30,
           'total_timeout': 600, 'web_search': True, 'use_saved_route': True, 'reuse_run_id': None,
           'collect_verbatims': False}

# Rows as the capture script returns them from toyota.com (LE FWD, SE FWD columns).
GRID = {'section': '', 'header': [], 'columns': 2, 'context': '2026 CAMRY\nLE\nFront-Wheel Drive\nSE\nFront-Wheel Drive\n', 'rows': [
    {'label': "Fabric-trimmed front seats; 6-way manual front driver's and passenger seat", 'cells': ['standard', 'not available']},
    {'label': "Fabric-trimmed front seats; 8-way power-adjustable front driver's seat with power lumbar support",
     'cells': ['available | available as part of an option package', 'not available']},
    {'label': "SofTex®- and fabric-trimmed front seats; 8-way power-adjustable front driver's seat with power lumbar support",
     'cells': ['not available', 'standard']},
    {'label': 'Heated front seats', 'cells': ['available | available as part of an option package', 'not available']},
    {'label': 'Heated and ventilated front seats', 'cells': ['not available', 'not available']},
]}
MEANINGS = {
    "Fabric-trimmed front seats; 6-way manual front driver's and passenger seat":
        {'dr_slide': 'MAN', 'dr_recline': 'MAN', 'as_slide': 'MAN', 'as_recline': 'MAN', 'trim_matl': 'CLOTH'},
    "Fabric-trimmed front seats; 8-way power-adjustable front driver's seat with power lumbar support":
        {'dr_slide': 'PWR', 'dr_recline': 'PWR', 'dr_lumbar': 'O', 'trim_matl': 'CLOTH'},
    "SofTex®- and fabric-trimmed front seats; 8-way power-adjustable front driver's seat with power lumbar support":
        {'dr_slide': 'PWR', 'dr_recline': 'PWR', 'dr_lumbar': 'O', 'trim_matl': 'SOFTEX + FABRIC'},
    'Heated front seats': {'fr_heat': 'O'},
    'Heated and ventilated front seats': {'fr_heat': 'O', 'fr_avs': 'O'},
}


async def fake_rows(lines, vehicle, currency='USD'):
    return {i: {'package': None, 'values': MEANINGS[text]} for i, text in lines.items()}


def collector():
    run = Run(1, REQUEST)
    run.save = AsyncMock()
    c = Collector(run)
    c.sources['s1'] = {'url': 'https://www.toyota.com/camry/features/interior/1/2', 'kind': 'official', 'title': '2026 Camry',
                       'text': '', 'grids': [GRID], 'retrieved_at': '2026-09-29T00:00:00Z'}
    return c


class CellTests(unittest.TestCase):
    def test_cell_status(self):
        self.assertEqual(cell_status('standard'), 'standard')
        self.assertEqual(cell_status('available | available as part of an option package'), 'optional')
        self.assertEqual(cell_status('not available'), 'not_available')
        self.assertEqual(cell_status('—'), 'not_available')
        self.assertEqual(cell_status('Leather-trimmed'), 'value')
        self.assertEqual(cell_status(''), 'unknown')

    def test_seat_row_filter(self):
        self.assertTrue(is_seat_row('Heated front seats'))
        self.assertTrue(is_seat_row('60/40 split fold-down rear seat'))
        self.assertFalse(is_seat_row('Rear seat reminder'))
        self.assertFalse(is_seat_row('Dual zone automatic climate control'))
        self.assertFalse(is_seat_row('Dual zone automatic climate control with air filter, humidity sensor and rear-seat vents'))
        self.assertFalse(is_seat_row('Leather-trimmed heated tilt/telescopic steering wheel with paddle shifters'))
        self.assertFalse(is_seat_row('Leather-trimmed shift knob'))
        self.assertTrue(is_seat_row('Heated front seats and steering wheel'))
        self.assertTrue(is_seat_row('Leather-trimmed front seats; 8-way power-adjustable driver seat'))

    def test_package_name(self):
        self.assertIsNone(package_name('available | available as part of an option package'))
        self.assertIsNone(package_name('Optional'))
        self.assertEqual(package_name('available | Cold Weather Package'), 'Cold Weather Package')
        self.assertEqual(package_name('Available with Premium Pkg'), 'Available with Premium Pkg')

    def test_helpers(self):
        self.assertEqual(combine(['MAN'], ['PWR']), 'MAN (PWR OPTION)')
        self.assertEqual(combine([], ['O']), 'OPTION')
        self.assertEqual(combine(['CLOTH'], ['LEATHER']), 'CLOTH (LEATHER OPTION)')
        self.assertEqual(combine(['O'], []), 'O')
        self.assertEqual(short_drive('2.5L 4-Cyl. Engine All-Wheel Drive'), 'AWD')
        self.assertEqual(seat_rows('5'), 2)
        self.assertEqual(seat_rows('7'), 3)
        self.assertIsNone(seat_rows(None))
        self.assertEqual(Collector.number('3649', 'Curb weight (lb.)'), 1655.2)
        self.assertEqual(Collector.number('$29,600'), 29600.0)
        self.assertIsNone(Collector.number('ERR'))


class TableTests(unittest.IsolatedAsyncioTestCase):
    async def settle_table(self, positions=None):
        c = collector()
        identity = PageIdentity(year=2026, year_quote='2026 CAMRY', columns=[
            Column(trim='LE', configuration='Front-Wheel Drive', quote='LE\nFront-Wheel Drive'),
            Column(trim='SE', configuration='Front-Wheel Drive', quote='SE\nFront-Wheel Drive')])
        with patch('services.agent.seat_pipeline.identify_columns', AsyncMock(return_value=identity)), \
                patch('services.agent.seat_pipeline.interpret_rows', fake_rows):
            await c.read_tables()
        rows = {}
        for key, config in c.configs.items():
            if positions:
                c.add_evidence(key, 'positions', value=positions, availability='standard', package=None, quote='Seats 5',
                               applicability_quote='ALL', source_id='s1', official=True)
            rows[config['trim']] = c.settle(key, searched=True)
        return rows

    async def test_trims_get_their_own_cells(self):
        rows = await self.settle_table()
        le, se = rows['LE FWD'], rows['SE FWD']
        self.assertEqual(le['dr_recline'], 'MAN (PWR OPTION)')
        self.assertEqual(se['dr_recline'], 'PWR')
        self.assertEqual(le['dr_lumbar'], 'OPTION')
        self.assertEqual(se['trim_matl'], 'SOFTEX + FABRIC')
        self.assertEqual(le['fr_heat'], 'OPTION')
        self.assertEqual(le['provenance']['fr_heat']['source_url'], 'https://www.toyota.com/camry/features/interior/1/2')

    async def test_absent_equipment_is_na_and_unknown_attribute_is_err(self):
        rows = await self.settle_table()
        le, se = rows['LE FWD'], rows['SE FWD']
        self.assertEqual(se['fr_heat'], 'NA')                       # the table says not available
        self.assertEqual(se['provenance']['fr_heat']['na_reason'], 'explicitly_unavailable')
        self.assertEqual(le['fr_avs'], 'ERR')                        # combined unavailable row does not prove a single field
        self.assertEqual(le['dr_massage'], 'ERR')                    # absence from a captured table is unresolved
        self.assertEqual(le['dr_height'], 'ERR')                    # every seat has some height answer; no source said
        self.assertEqual(le['provenance']['dr_height']['status'], 'not_found')
        self.assertIsNone(le['msrp'])                               # numeric column: empty, reason in provenance
        self.assertEqual(le['provenance']['msrp']['status'], 'not_found')

    async def test_row_count_settles_third_row(self):
        rows = await self.settle_table(positions='5')
        self.assertEqual(rows['LE FWD']['rr_arrangement'], 'NA')
        self.assertEqual(rows['LE FWD']['provenance']['rr_arrangement']['status'], 'not_applicable')
        self.assertEqual(rows['LE FWD']['mid_arrangement'], 'ERR')

    async def test_missing_fields_include_unproven_equipment(self):
        c = collector()
        identity = PageIdentity(year=2026, columns=[Column(trim='LE', quote='LE'), Column(trim='SE', quote='SE')])
        with patch('services.agent.seat_pipeline.identify_columns', AsyncMock(return_value=identity)), \
                patch('services.agent.seat_pipeline.interpret_rows', fake_rows):
            await c.read_tables()
        missing = c.missing_fields()
        self.assertIn('dr_height', missing)
        self.assertIn('pt', missing)
        self.assertIn('dr_massage', missing)
        self.assertNotIn('dr_wt', missing)


class JunkTrimTests(unittest.TestCase):
    def test_page_titles_and_the_model_name_are_not_trims(self):
        c = collector()  # 2026 Toyota Camry
        for name in ('Pricing, Photos, Specs More', '2027 SUV', 'Camry', 'Toyota Camry', ''):
            self.assertIsNone(c.add_config(name, '', 'UNKNOWN'), name)
        self.assertIsNotNone(c.add_config('XLE', 'AWD', 'ICE'))
        self.assertIsNotNone(c.add_config('XSE', 'FWD', 'ICE'))
        self.assertIsNotNone(c.add_config('A-Spec Advance', '', 'ICE'))  # a real Acura trim, not page text


class MergeTests(unittest.TestCase):
    def test_failed_search_keeps_documented_value(self):
        row = {'dr_height': 'ERR', 'msrp': None, 'fr_heat': 'NA',
               'provenance': {'dr_height': {'status': 'not_found'}, 'msrp': {'status': 'not_found'}, 'fr_heat': {}},
               'verbatim_citations': {}}
        row.update({f: 'NA' for f in __import__('services.interpretation.seat_fields', fromlist=['FIELDS']).FIELDS if f not in row})
        old = {'dr_height': 'PWR', 'msrp': 29600.0, 'fr_heat': 'O', 'provenance': {'dr_height': {'quote': 'power height'}},
               'verbatim_citations': {'dr_height': 'power height'}}
        keep_supported_values(row, old)
        self.assertEqual(row['dr_height'], 'PWR')
        self.assertEqual(row['msrp'], 29600.0)
        self.assertEqual(row['fr_heat'], 'NA')   # a documented NA from the new run wins
        self.assertEqual(row['provenance']['dr_height']['latest_search'], {'status': 'not_found'})


if __name__ == '__main__':
    unittest.main()


class TextGridTests(unittest.TestCase):
    def test_box_layout_comparison_is_read_from_page_text(self):
        from services.scraping.page_capture import seat_grids, text_grids
        text = ('2027 Carnival MPV\nLX\nLXS\nEX\nInterior Features\n'
                "6-Way Manual Driver's Seat\nStandard\nNot Available\nNot Available\n"
                "Heated Front Seats*\nNot Available\nStandard\nStandard\n"
                'Leather Seat Trim\nNot Available\nNot Available\nAvailable\n'
                'Privacy Glass\nStandard\nStandard\nStandard\n')
        grid = seat_grids(text_grids(text))[0]
        self.assertEqual(grid['columns'], 3)
        self.assertEqual([r['label'] for r in grid['rows']], ["6-Way Manual Driver's Seat", 'Heated Front Seats', 'Leather Seat Trim'])
        self.assertIn('2027 Carnival MPV', grid['context'])

    def test_ordinary_text_is_not_a_grid(self):
        from services.scraping.page_capture import text_grids
        self.assertEqual(text_grids('Seats\nStandard\nfeatures heated seats\nAvailable\nOptional\n'), [])
