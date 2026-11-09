import os
import unittest
from unittest.mock import patch, MagicMock
from fastapi import HTTPException
from postgrest.exceptions import APIError
from routers.features import invalidate_features_cache, list_features


@patch.dict(os.environ, {'FEATURES_TABLES': '2025_data'})
class FeatureRetryTests(unittest.TestCase):
    def setUp(self):
        invalidate_features_cache()  # the 45 s read cache would otherwise serve another test's rows

    @patch('routers.features.time.sleep')
    @patch('routers.features.supabase')
    def test_transient_timestamp_retries_read(self, db, sleep):
        execute = db.table.return_value.select.return_value.order.return_value.range.return_value.execute
        execute.side_effect = [APIError({'code': 'PGRST303', 'message': 'JWT issued at future'}), MagicMock(data=[])]
        self.assertEqual(list_features(0, 500), {'rows': []})
        self.assertEqual(execute.call_count, 2)
        sleep.assert_called_once_with(1)

    @patch('routers.features.time.sleep')
    @patch('routers.features.supabase')
    def test_other_errors_not_retried(self, db, sleep):
        execute = db.table.return_value.select.return_value.order.return_value.range.return_value.execute
        execute.side_effect = APIError({'code': 'PGRST303', 'message': 'JWT expired'})
        with self.assertRaises(HTTPException):
            list_features(0, 500)
        self.assertEqual(execute.call_count, 1)
        sleep.assert_not_called()

    @patch('routers.features.time.sleep')
    @patch('routers.features.supabase')
    def test_persistent_timestamp_error_stops(self, db, sleep):
        execute = db.table.return_value.select.return_value.order.return_value.range.return_value.execute
        execute.side_effect = APIError({'code': 'PGRST303', 'message': 'JWT issued at future'})
        with self.assertRaises(HTTPException):
            list_features(0, 500)
        self.assertEqual(execute.call_count, 3)


class CombinedTablesTests(unittest.TestCase):
    def setUp(self):
        invalidate_features_cache()

    @patch.dict(os.environ, {'FEATURES_TABLES': '2025_data,fcri_features'})
    @patch('routers.features.supabase')
    def test_tables_are_tagged_and_paged_together(self, db):
        data = {'2025_data': [{'id': 1}, {'id': 2}], 'fcri_features': [{'id': 1}]}

        def table(name):
            chain = MagicMock()
            chain.select.return_value.order.return_value.range.return_value.execute.side_effect = lambda: MagicMock(data=[dict(r) for r in data[name]])
            return chain
        db.table.side_effect = table
        rows = list_features(0, 500)['rows']
        self.assertEqual([(r['id'], r['data_source']) for r in rows],
                         [('excel-1', 'excel'), ('excel-2', 'excel'), ('scraped-1', 'scraped')])
        self.assertEqual([r['id'] for r in list_features(2, 500)['rows']], ['scraped-1'])

    @patch.dict(os.environ, {'FEATURES_TABLES': 'fcri_features', 'FEATURES_CLASSES': 'MPV'})
    @patch('routers.features.supabase')
    def test_segment_filter(self, db):
        data = [{'id': 1, 'class': 'MPV'}, {'id': 2, 'class': None}, {'id': 3, 'class': 'HD3'}]
        db.table.return_value.select.return_value.order.return_value.range.return_value.execute.return_value = MagicMock(data=data)
        self.assertEqual([r['id'] for r in list_features(0, 500)['rows']], ['scraped-1'])
