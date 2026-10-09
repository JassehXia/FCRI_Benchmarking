import unittest
from services.agent.reuse import outranks, supported
from services.agent.seat_pipeline import keep_supported_values
from services.interpretation.seat_fields import ERR, FIELDS, NA
from tests.test_seat_pipeline import collector


class NotListedTests(unittest.TestCase):
    def test_equipment_absent_from_a_complete_official_table_is_not_listed(self):
        c = collector()
        key = c.add_config('LE', 'FWD', 'ICE')
        c.table_keys.add(key)
        c.inventory_complete = True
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

    def test_not_listed_counts_as_settled_but_yields_to_real_evidence(self):
        old = {'dr_massage': NA, 'provenance': {'dr_massage': {'status': 'not_listed'}}}
        self.assertTrue(supported(old, 'dr_massage'))
        self.assertFalse(outranks(old, 'dr_massage', {'status': 'third_party'}))
        self.assertTrue(outranks(old, 'dr_massage', {'status': 'not_found'}))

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
