import unittest
from scripts.compare_excel import category, match, norm_trim, same_value


class CompareExcelTests(unittest.TestCase):
    def test_trim_names_normalise_across_sources(self):
        self.assertEqual(norm_trim('HYBRID LE'), norm_trim('LE AWD'))
        self.assertEqual(norm_trim('HYBRID WOODLAND EDITION'), norm_trim('Woodland AWD'))
        self.assertEqual(norm_trim('Premium Plus [45 TFSI quattro]'), 'PREMIUM PLUS')
        self.assertNotEqual(norm_trim('EX-L'), norm_trim('EX'))
        self.assertEqual(norm_trim('sx-prestige'), norm_trim('SX Prestige'))

    def test_categories(self):
        self.assertEqual([category(v) for v in ['PWR', 'O', 'OPTION', 'MAN (PWR OPTION)', 'NA', 'ERR', None]],
                         ['has', 'has', 'option', 'option', 'none', None, None])
        self.assertTrue(same_value('msrp', 40420.0, 40500))
        self.assertFalse(same_value('dr_slide', 'PWR', 'MAN'))

    def test_drivetrains_share_an_excel_row_and_powertrain_separates_trims(self):
        excel = [{'id': 1, 'trim': 'SELECT', 'pt': 'ICE'}, {'id': 2, 'trim': 'HYBRID SELECT', 'pt': 'PHEV'},
                 {'id': 3, 'trim': 'PINNACLE', 'pt': 'ICE'}]
        scraped = [{'trim': 'Select FWD', 'pt': 'ICE'}, {'trim': 'Select AWD', 'pt': 'ICE'},
                   {'trim': 'Hybrid Select', 'pt': 'PHEV'}, {'trim': 'Road Tripper', 'pt': 'ICE'}]
        pairs, missing, extra = match(excel, scraped)
        self.assertEqual([(x['id'], s['trim']) for x, s in pairs], [(1, 'Select FWD'), (1, 'Select AWD'), (2, 'Hybrid Select')])
        self.assertEqual([r['id'] for r in missing], [3])
        self.assertEqual([r['trim'] for r in extra], ['Road Tripper'])
