import unittest
from unittest.mock import patch, MagicMock
from fastapi import HTTPException
from postgrest.exceptions import APIError
from routers.features import list_features


class FeatureRetryTests(unittest.TestCase):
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
