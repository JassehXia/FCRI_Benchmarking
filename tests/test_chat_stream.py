import unittest
from unittest.mock import patch

from routers.chat import PAYLOAD_MARKER, fetch_fcri_data, model_named, visible_length

PAIRS = [{'maker': 'TOYOTA', 'model': 'HIGHLANDER'}, {'maker': 'TOYOTA', 'model': 'GRAND HIGHLANDER'},
         {'maker': 'MAZDA', 'model': 'CX-90'}, {'maker': 'HONDA', 'model': 'ODYSSEY'}]


class PayloadMarkerTests(unittest.TestCase):
    def test_a_marker_split_across_chunks_is_never_shown(self):
        shown, text = '', ''
        for chunk in ['The Odyssey has heated seats. ``', '`json', '_payload\n{"actions": []}\n```']:
            text += chunk
            shown = text[:max(len(shown), visible_length(text))]
        self.assertEqual(shown, 'The Odyssey has heated seats. ')
        self.assertNotIn('`', shown)

    def test_prose_before_the_marker_in_the_same_chunk_is_shown(self):
        text = 'Done.' + PAYLOAD_MARKER + '{}'
        self.assertEqual(text[:visible_length(text)], 'Done.')
        self.assertEqual(visible_length('Use `code` here'), len('Use `code` here'))


class ModelLookupTests(unittest.TestCase):
    def test_longest_model_named_wins(self):
        self.assertEqual(model_named('Compare the Grand Highlander seats', PAIRS), ('TOYOTA', 'GRAND HIGHLANDER'))
        self.assertEqual(model_named('what about the cx-90?', PAIRS), ('MAZDA', 'CX-90'))
        self.assertIsNone(model_named('hello there', PAIRS))

    @patch('routers.chat.supabase')
    def test_a_named_model_filters_by_maker_and_model(self, db):
        table = db.table.return_value
        table.select.return_value.execute.return_value.data = PAIRS
        rows = table.select.return_value.ilike.return_value.ilike.return_value.limit.return_value.execute.return_value
        rows.data = [{'maker': 'HONDA', 'model': 'ODYSSEY', 'trim': 'EX-L'}]
        result = fetch_fcri_data('and its trims?', None, history=[{'role': 'user', 'content': 'Tell me about the Odyssey'}])
        self.assertEqual(result, rows.data)
        table.select.return_value.ilike.assert_called_with('maker', 'HONDA')
        table.select.return_value.ilike.return_value.ilike.assert_called_with('model', 'ODYSSEY')


if __name__ == '__main__':
    unittest.main()
