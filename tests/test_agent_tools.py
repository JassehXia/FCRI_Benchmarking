"""The browser agent's own tools: the agent only names configurations; the tools find the proof."""
import unittest

from services.agent.browsing import prove_inventory, split_configuration
from services.agent.selectors import selectors_summary

HEADER = ('2027 CAMRY Full Specs XLE 2.5L 4-Cyl. Engine All-Wheel Drive Change Model '
          'Nightshade 2.5L 4-Cyl. Engine All-Wheel Drive Change Model LE 2.5L 4-Cyl. Engine Front-Wheel Drive Change Model')


def official(text, url='https://www.toyota.com/camry/features/', grids=True, title=''):
    return {'kind': 'official', 'text': text, 'url': url, 'title': title, 'grids': [{}] if grids else []}


class InventoryTests(unittest.TestCase):
    def test_configurations_split_into_trim_and_drive(self):
        self.assertEqual(split_configuration('LE 2.5L 4-Cyl. Engine Front-Wheel Drive'), ('LE', 'FWD'))
        self.assertEqual(split_configuration('Grand Touring AWD'), ('Grand Touring', 'AWD'))
        self.assertEqual(split_configuration('Nightshade'), ('Nightshade', ''))

    def test_the_tool_finds_the_proof_itself(self):
        records, unproven, year = prove_inventory(2027, ['XLE AWD', 'LE FWD', 'Nightshade AWD'], {'s1': official(HEADER)})
        self.assertEqual([r['label'] for r in records], ['XLE AWD', 'LE FWD', 'Nightshade AWD'])
        self.assertEqual(records[1]['quote'], 'LE 2.5L 4-Cyl. Engine Front-Wheel')  # exact page text up to the drive words
        self.assertEqual((unproven, '2027' in year), ([], True))

    def test_a_neighbouring_column_or_missing_drive_is_no_proof(self):
        # "LE AWD": the nearest AWD after a whole-word "LE" is absent ("XLE" is another trim); LE is only FWD here.
        records, unproven, _ = prove_inventory(2027, ['LE AWD', 'SE AWD', 'XLE AWD'], {'s1': official(HEADER)})
        self.assertEqual(([r['label'] for r in records], unproven), (['XLE AWD'], ['LE AWD', 'SE AWD']))
        text = 'SE 2.5L Engine XSE 2.5L Engine All-Wheel Drive 2027'
        records, unproven, _ = prove_inventory(2027, ['SE AWD', 'XSE AWD'], {'s1': official(text)})
        self.assertEqual(unproven, ['SE AWD'])  # the drive words belong to XSE, which sits in between

    def test_year_must_be_on_an_official_page(self):
        third_party = dict(official(HEADER), kind='web')
        self.assertEqual(prove_inventory(2027, ['XLE AWD'], {'s1': third_party})[2], '')

    def test_per_trim_spec_pages_count(self):
        page = official('2027 model. Drivetrain: All-Wheel Drive.', url='https://www.example.com/models/limited/specs')
        records, unproven, _ = prove_inventory(2027, ['Limited AWD'], {'s1': page})
        self.assertEqual(([r['label'] for r in records], unproven), (['Limited AWD'], []))


class SelectorSummaryTests(unittest.TestCase):
    def test_summary_lists_options_disabled_controls_and_the_next_call(self):
        summary = selectors_summary({'controls': [
            {'label': 'Select Configuration', 'in_dialog': True, 'options': [{'text': 'LE'}, {'text': 'XSE'}]},
            {'label': 'Select Trim', 'disabled': True, 'options': [{'text': 'AWD'}]}], 'options': []})
        self.assertIn("'Select Configuration' (in dialog; options: LE, XSE)", summary)
        self.assertIn("'Select Trim' (disabled until an earlier dropdown is chosen)", summary)
        self.assertIn('interact_selector(label=..., option=...)', summary)
        self.assertIn('screenshot', selectors_summary({'controls': [], 'options': []}))


class SingleDrivetrainTests(unittest.TestCase):
    # automobiles.honda.com: trims in the header, one "Drivetrain / Front-Wheel Drive" row far below.
    HONDA = ('2026 Odyssey Features & Specs CHANGE TRIMS EX-L Sport-L Touring Elite Starting at $42,795 '
             + 'Eco Assist System ' * 10 + 'Drivetrain\n\nFront-Wheel Drive\n\t\n\t\n10-Speed Automatic Transmission')

    def test_one_drivetrain_row_proves_every_trim_on_the_table(self):
        configs = ['EX-L FWD', 'Sport-L FWD', 'Touring FWD', 'Elite FWD']
        records, unproven, _ = prove_inventory(2026, configs, {'s1': official(self.HONDA)})
        self.assertEqual(([r['label'] for r in records], unproven), (configs, []))
        self.assertTrue(records[0]['quote'].endswith('Drivetrain Front-Wheel'))

    def test_not_when_another_drivetrain_is_on_the_page_or_no_table(self):
        self.assertEqual(prove_inventory(2026, ['EX-L FWD'], {'s1': official(self.HONDA + ' All-Wheel Drive')})[1], ['EX-L FWD'])
        self.assertEqual(prove_inventory(2026, ['EX-L FWD'], {'s1': official(self.HONDA, grids=False)})[1], ['EX-L FWD'])
        self.assertEqual(prove_inventory(2026, ['EX-L AWD'], {'s1': official(self.HONDA)})[1], ['EX-L AWD'])
