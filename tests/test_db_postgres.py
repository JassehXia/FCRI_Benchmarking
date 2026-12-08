import datetime
import decimal
import unittest
from unittest.mock import MagicMock

from db_postgres import Query, _plain


def sql_of(query):
    text, params = query.build()
    return text.as_string(None), params


class QueryBuilderTests(unittest.TestCase):
    def setUp(self):
        self.client = MagicMock()
        self.client.json_columns.return_value = {'provenance'}

    def test_select_with_filters_order_and_range(self):
        text, params = sql_of(Query(self.client, 'fcri_features').select('id,route:raw_text_payload->route')
                              .eq('my', 2027).not_.is_('pt', 'null').order('id', desc=True).range(10, 19))
        self.assertEqual(text, 'SELECT "id", ("raw_text_payload"::jsonb -> \'route\') AS "route" FROM "fcri_features" '
                               'WHERE "my" = %s AND NOT ("pt" IS NULL) ORDER BY "id" DESC LIMIT 10 OFFSET 10')
        self.assertEqual(params, ['2027'])  # numbers go as text so Postgres casts to the column type

    def test_upsert_updates_non_key_columns_and_wraps_json(self):
        text, params = sql_of(Query(self.client, 'fcri_features').upsert(
            {'maker': 'K', 'model': 'X', 'provenance': {'a': 1}}, on_conflict='maker,model'))
        self.assertIn('ON CONFLICT ("maker", "model") DO UPDATE SET "provenance" = EXCLUDED."provenance" RETURNING *', text)
        self.assertEqual(params[2].obj, {'a': 1})

    def test_json_for_a_text_column_is_stored_as_text(self):
        _, params = sql_of(Query(self.client, 'staging_scrapes').insert({'status': 'queued', 'raw_text_payload': {'phase': 'queued'}}))
        self.assertEqual(params, ['queued', '{"phase": "queued"}'])

    def test_upsert_ignore_duplicates_does_nothing(self):
        text, _ = sql_of(Query(self.client, 'v').upsert({'dedup_key': 'k', 'q': 'x'}, on_conflict='dedup_key',
                                                        ignore_duplicates=True))
        self.assertTrue(text.endswith('ON CONFLICT ("dedup_key") DO NOTHING RETURNING *'))

    def test_update_and_delete_keep_their_filters(self):
        text, params = sql_of(Query(self.client, 'staging_scrapes').update({'status': 'failed'})
                              .in_('status', ['queued', 'processing']))
        self.assertEqual(text, 'UPDATE "staging_scrapes" SET "status" = %s WHERE "status" = ANY(%s) RETURNING *')
        self.assertEqual(params, ['failed', ['queued', 'processing']])
        self.assertEqual(sql_of(Query(self.client, '2025_data').delete().eq('id', 5))[0],
                         'DELETE FROM "2025_data" WHERE "id" = %s RETURNING *')

    def test_rows_come_back_json_like_postgrest(self):
        self.assertEqual(_plain(datetime.datetime(2026, 1, 2, 3, 4, tzinfo=datetime.timezone.utc)), '2026-01-02T03:04:00+00:00')
        self.assertEqual(_plain(decimal.Decimal('3')), 3)
        self.assertEqual(_plain(decimal.Decimal('1.5')), 1.5)


if __name__ == '__main__':
    unittest.main()
