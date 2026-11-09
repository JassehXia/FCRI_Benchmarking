import unittest
from services.agent.reuse import outranks, supported
from services.agent.seat_pipeline import keep_supported_values
from services.interpretation.seat_fields import ERR, FIELDS, NA
from tests.test_seat_pipeline import collector


def heated_seats_on(c, key):
    """The captured official table lists premium equipment (heated front seats) for this configuration."""
    c.evidence[key]['fr_heat'] = [{'value': 'O', 'availability': 'standard', 'package': '', 'quote': 'Heated front seats',
                                   'applicability_quote': 'standard', 'source_id': 's1', 'official': True}]


class NotListedTests(unittest.TestCase):
    def test_equipment_absent_from_a_complete_official_table_is_not_listed(self):
        c = collector()
        key = c.add_config('LE', 'FWD', 'ICE')
        c.table_keys.add(key)
        c.inventory_complete = True
        heated_seats_on(c, c.add_config('XLE', 'FWD', 'ICE'))
        row = c.settle(key, False)
        self.assertEqual(row['dr_massage'], NA)
        self.assertEqual(row['provenance']['dr_massage']['status'], 'not_listed')
        self.assertEqual(row['msrp'], None)  # not equipment: still needs a source
        self.assertEqual(row['provenance']['msrp']['status'], 'not_found')

    def test_without_verified_inventory_absence_stays_unknown(self):
        c = collector()
        key = c.add_config('LE', 'FWD', 'ICE')
        c.table_keys.add(key)
        self.assertEqual(c.settle(key, False)['dr_massage'], ERR)

    def test_a_page_listing_no_premium_equipment_proves_no_absence(self):
        # A price/grade table (toyota.jp Alphard, run 278) names no heated seats for any grade: that is not "no heated seats".
        c = collector()
        key = c.add_config('Executive Lounge', '2WD', 'FHEV')
        c.table_keys.add(key)
        c.inventory_complete = True
        row = c.settle(key, False)
        self.assertEqual(row['fr_heat'], ERR)
        self.assertEqual(row['mid_ottoman'], ERR)

    def test_official_text_alone_proves_no_absence(self):
        # Explorer run 287: a sentence about the Platinum's heated seats said nothing about its memory seat.
        c = collector()
        c.inventory_complete = True
        key = c.add_config('Platinum', 'AWD', 'ICE')
        heated_seats_on(c, key)  # official evidence, but from text: the trim is not a column of an official table
        row = c.settle(key, False)
        self.assertEqual(row['fr_heat'], 'O')
        self.assertEqual(row['dr_memory'], ERR)

    def test_a_rerun_infers_from_a_table_documented_earlier(self):
        # A rerun reads table cells only for missing fields: the premium equipment documented by the earlier run
        # still shows the table lists such equipment.
        c = collector()
        c.inventory_complete = True
        key = c.add_config('LE', 'FWD', 'ICE')
        c.table_keys.add(key)
        c.previous[('XLE FWD', 'ICE')] = {'fr_heat': 'O', 'provenance': {'fr_heat': {'status': 'official', 'quote': 'Heated'}}}
        self.assertEqual(c.settle(key, False)['dr_massage'], NA)

    def test_an_inferred_na_is_not_inherited(self):
        c = collector()
        key = c.add_config('Platinum', 'AWD', 'ICE')
        c.previous[(c.configs[key]['trim'], 'ICE')] = {
            'dr_memory': NA, 'provenance': {'dr_memory': {'status': 'not_listed'}}}
        self.assertEqual(c.settle(key, False)['dr_memory'], ERR)

    def test_not_listed_counts_as_settled_but_yields_to_real_evidence(self):
        old = {'dr_massage': NA, 'provenance': {'dr_massage': {'status': 'not_listed'}}}
        self.assertTrue(supported(old, 'dr_massage'))
        self.assertFalse(outranks(old, 'dr_massage', {'status': 'third_party'}))
        self.assertFalse(outranks(old, 'dr_massage', {'status': 'not_found'}))  # re-inferred each run, never inherited

    def test_inferred_na_never_overwrites_a_documented_value(self):
        row = {f: ERR for f in FIELDS} | {'dr_massage': NA, 'provenance': {'dr_massage': {'status': 'not_listed'}},
                                          'verbatim_citations': {}}
        old = {'dr_massage': 'O', 'provenance': {'dr_massage': {'status': 'third_party', 'quote': 'massage seats'}}}
        keep_supported_values(row, old)
        self.assertEqual(row['dr_massage'], 'O')


class NotListedScopeTests(unittest.TestCase):
    def test_basic_functions_are_never_inferred_from_absence(self):
        c = collector()
        key = c.add_config('LE', 'FWD', 'ICE')
        c.table_keys.add(key)
        c.inventory_complete = True
        row = c.settle(key, False)
        for field in ('mid_recline', 'rr_recline', 'fr_res', 'mid_walk_in'):
            self.assertEqual(row[field], ERR, field)

    def test_section_names_are_not_configurations(self):
        c = collector()
        self.assertEqual(c.configs[c.add_config('lx', 'Exterior', 'ICE')]['trim'], 'lx')
        self.assertEqual(c.configs[c.add_config('VOYAGER LX', 'voyager lx', 'ICE')]['trim'], 'VOYAGER LX')
