"""Manual edits from the dashboard: provenance marking, new trims. Supabase is faked; nothing is written."""
import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

import main
from services.agent.reuse import outranks, supported

ROW = {'id': 7, 'maker': 'ACURA', 'model': 'MDX', 'my': '2026', 'trim': 'ADVANCE', 'pt': 'ICE', 'class': 'AD3',
       'msrp': 66900.0, 'dr_massage': 'ERR', 'fr_avs': 'O', 'fr_heat': None, 'staging_id': 218,
       'provenance': {'fr_avs': {'status': 'official', 'quote': 'Ventilated front seats'}}, 'verbatim_citations': {}}


def fake_supabase(row=ROW, insert_error=None):
    client = MagicMock()
    table = client.table.return_value
    table.select.return_value.eq.return_value.execute.return_value.data = [dict(row)] if row else []
    table.select.return_value.limit.return_value.execute.return_value.data = [dict(ROW)]
    table.update.side_effect = lambda values: MagicMock(eq=lambda *_: MagicMock(execute=lambda: MagicMock(data=[{**row, **values}])))
    def insert(values):
        if insert_error:
            raise insert_error
        return MagicMock(execute=lambda: MagicMock(data=[{**values, 'id': 99}]))
    table.insert.side_effect = insert
    return client


class ManualEditTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)

    def patch_row(self, body, row=ROW):
        db = fake_supabase(row)
        with patch('routers.features.supabase', db):
            return self.client.patch('/api/features/excel-7', json=body), db

    def test_edit_marks_manual_and_keeps_old_value(self):
        res, db = self.patch_row({'changes': {'dr_massage': 'PWR', 'msrp': '$67,400'}, 'note': 'acura.com spec sheet', 'editor': 'Hanshil'})
        self.assertEqual(res.status_code, 200)
        saved = res.json()
        self.assertEqual(saved['id'], 'excel-7')
        self.assertEqual(saved['msrp'], 67400.0)
        proof = saved['provenance']['dr_massage']
        self.assertEqual((proof['status'], proof['previous_value'], proof['quote'], proof['editor']), ('manual', 'ERR', 'acura.com spec sheet', 'Hanshil'))
        self.assertEqual(saved['provenance']['fr_avs']['status'], 'official')  # untouched fields keep their proof
        db.table.assert_any_call('2025_data')

    def test_scraper_keeps_manual_values(self):
        res, _ = self.patch_row({'changes': {'dr_massage': 'PWR', 'fr_avs': 'NA'}})
        saved = res.json()
        for field in ('dr_massage', 'fr_avs'):
            self.assertTrue(supported(saved, field), field)
            self.assertTrue(outranks(saved, field, {'status': 'official'}), field)

    def test_unknown_row_is_404(self):
        res, _ = self.patch_row({'changes': {'dr_massage': 'PWR'}}, row=None)
        self.assertEqual(res.status_code, 404)

    def test_protected_and_unknown_columns_refused(self):
        for column in ('provenance', 'staging_id', 'no_such_column'):
            res, _ = self.patch_row({'changes': {column: 'x'}})
            self.assertEqual(res.status_code, 400, column)

    def test_new_trim_goes_to_scraped_table_marked_manual(self):
        db = fake_supabase()
        with patch('routers.features.supabase', db):
            res = self.client.post('/api/features', json={'row': {'maker': 'ACURA', 'model': 'RDX', 'my': 2026, 'trim': 'A-SPEC', 'fr_heat': 'O'}, 'note': 'window sticker'})
        self.assertEqual(res.status_code, 201)
        saved = res.json()
        self.assertEqual((saved['id'], saved['my'], saved['pt']), ('scraped-99', '2026', 'UNKNOWN'))
        self.assertEqual(saved['provenance']['fr_heat']['status'], 'manual')
        db.table.assert_any_call('fcri_features')

    def test_new_trim_needs_identity_and_rejects_duplicates(self):
        db = fake_supabase()
        with patch('routers.features.supabase', db):
            res = self.client.post('/api/features', json={'row': {'maker': 'ACURA', 'model': 'RDX'}})
        self.assertEqual(res.status_code, 400)
        from postgrest.exceptions import APIError
        dup = APIError({'code': '23505', 'message': 'duplicate key'})
        with patch('routers.features.supabase', fake_supabase(insert_error=dup)):
            res = self.client.post('/api/features', json={'row': {'maker': 'ACURA', 'model': 'MDX', 'my': '2026', 'trim': 'ADVANCE', 'pt': 'ICE'}})
        self.assertEqual(res.status_code, 409)


if __name__ == '__main__':
    unittest.main()


class NewColumnTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)

    def test_adds_prefixed_column(self):
        db = MagicMock()
        with patch('routers.features.supabase', db):
            res = self.client.post('/api/features/columns', json={'group': 'Driver seat', 'name': 'Swivel base'})
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json(), {'column': 'dr_swivel_base'})
        db.rpc.assert_called_once_with('add_feature_column', {'column_name': 'dr_swivel_base'})

    def test_bad_group_or_name_refused(self):
        db = MagicMock()
        with patch('routers.features.supabase', db):
            for body in ({'group': 'Trunk', 'name': 'Swivel'}, {'group': 'Vehicle', 'name': '9 lives'}):
                self.assertEqual(self.client.post('/api/features/columns', json=body).status_code, 400, body)
        db.rpc.assert_not_called()
