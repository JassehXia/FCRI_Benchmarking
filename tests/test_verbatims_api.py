import unittest
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from routers.verbatims import router
from schemas.agent import CollectionRequest


app = FastAPI()
app.include_router(router)
client = TestClient(app)


class VerbatimApiTests(unittest.TestCase):
    @patch('routers.verbatims.supabase')
    def test_filters_and_pagination(self, db):
        query = MagicMock()
        db.table.return_value.select.return_value = query
        query.eq.return_value = query
        query.order.return_value = query
        query.range.return_value.execute.return_value.data = [{'id': 'quote-1'}]
        response = client.get('/api/verbatims', params=dict(make='Honda', model='Odyssey', year='2026',
                              market='us', topic='cushion', sentiment='positive', offset=10, limit=5))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['rows'], [{'id': 'quote-1'}])
        self.assertEqual([c.args for c in query.eq.call_args_list],
                         [('maker', 'HONDA'), ('model', 'ODYSSEY'), ('my', '2026'), ('market', 'US'),
                          ('topic', 'cushion'), ('sentiment', 'positive')])
        query.range.assert_called_once_with(10, 14)

    def test_invalid_filters_and_page_limits(self):
        for params in ({'topic': 'engine'}, {'sentiment': 'angry'}, {'offset': -1}, {'limit': 501}):
            self.assertEqual(client.get('/api/verbatims', params=params).status_code, 422)

    @patch('routers.verbatims.supabase')
    def test_missing_migration_is_actionable(self, db):
        db.table.side_effect = RuntimeError('table missing')
        response = client.get('/api/verbatims')
        self.assertEqual(response.status_code, 503)
        self.assertIn('migrations/vehicle_verbatims.sql', response.json()['detail'])

    def test_request_defaults_and_url_validation(self):
        self.assertTrue(CollectionRequest().collect_verbatims)
        for urls in (['file:///etc/passwd'], ['http://127.0.0.1/'], ['https://user:pass@example.com/'],
                     ['https://example.com/' + str(i) for i in range(7)]):
            with self.assertRaises(ValueError):
                CollectionRequest(verbatim_urls=urls)


if __name__ == '__main__':
    unittest.main()
