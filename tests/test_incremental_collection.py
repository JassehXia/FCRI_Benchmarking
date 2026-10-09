import copy
import unittest
from unittest.mock import AsyncMock, patch, MagicMock
from tests.test_seat_pipeline import collector, GRID, REQUEST, fake_rows
from schemas.evidence import PageIdentity, Column
from services.agent.reuse import same_scope, supported, outranks, preserve, fill_gaps
from services.agent.seat_pipeline import Collector, Run, collect
from services.llm.tracker import TokenUsageTracker


class ReuseTests(unittest.IsolatedAsyncioTestCase):
    async def test_table_replay_uses_no_model_calls(self):
        c = collector()
        identity = PageIdentity(year=2026, columns=[Column(trim='LE', quote='LE'), Column(trim='SE', quote='SE')])
        with patch('services.agent.seat_pipeline.identify_columns', AsyncMock(return_value=identity)), patch('services.agent.seat_pipeline.interpret_rows', fake_rows):
            await c.read_tables()
        c.request = dict(REQUEST, allow_paid_calls=False)
        with patch('services.agent.seat_pipeline.identify_columns', AsyncMock()) as name, patch('services.agent.seat_pipeline.interpret_rows', AsyncMock()) as explain:
            await c.read_tables()
            name.assert_not_called()
            explain.assert_not_called()
        self.assertEqual(c.settle(next(iter(c.configs)), False)['dr_slide'], 'MAN (PWR OPTION)')

    async def test_supported_value_and_explicit_na_are_preserved(self):
        c = collector()
        key = c.add_config('LE', 'FWD', 'FHEV')
        c.previous[('LE FWD', 'FHEV')] = {'positions': '5', 'dr_slide': 'PWR', 'fr_heat': 'NA',
            'provenance': {'positions': {'quote': 'Seats five'}, 'dr_slide': {'quote': 'Power seat'},
                           'fr_heat': {'na_reason': 'explicitly_unavailable'}}}
        row = c.settle(key, False)
        self.assertEqual(row['dr_slide'], 'PWR')
        self.assertEqual(row['fr_heat'], 'NA')
        self.assertNotIn('dr_slide', c.missing_fields())
        self.assertNotIn('fr_heat', c.missing_fields())

    async def test_audit_never_starts_browser_or_search(self):
        c = collector()
        c.request = dict(REQUEST, allow_paid_calls=False)
        with patch('services.agent.browsing.run_agent', AsyncMock()) as browser, patch('services.agent.web_search.find_pages', AsyncMock()) as search:
            await c.find_official_pages()
            await c.web_search()
            browser.assert_not_called()
            search.assert_not_called()

    async def test_load_matches_scope_and_reuses_structured_rows(self):
        c = collector()
        c.sources.clear()
        history = {'id': 2, 'raw_text_payload': {'request': REQUEST, 'sources': {},
                  'configurations': [{'trim': 'LE FWD', 'configuration': 'FWD', 'pt': 'FHEV'}]}}
        row = {'trim': 'LE FWD', 'pt': 'FHEV', 'staging_id': 2, 'dr_slide': 'MAN',
               'provenance': {'dr_slide': {'quote': 'Manual seat'}}}
        client = MagicMock()
        client.table.return_value.select.return_value.eq.return_value.order.return_value.limit.return_value.execute.return_value.data = [history]
        client.table.return_value.select.return_value.eq.return_value.eq.return_value.eq.return_value.execute.return_value.data = [row]
        with patch('services.agent.seat_pipeline.supabase', client):
            await c.load_existing()
        self.assertEqual(c.previous[('LE FWD', 'FHEV')]['dr_slide'], 'MAN')
        self.assertEqual(c.update_coverage()['captured_configurations'], 1)


class CoverageTests(unittest.TestCase):
    def test_scope_isolation(self):
        for field, value in [('market', 'CA'), ('years', [2025]), ('model', 'Corolla'), ('brand', 'Honda')]:
            self.assertFalse(same_scope(dict(REQUEST, **{field: value}), REQUEST))

    def test_inventory_reports_missing_drive_and_unknown_total(self):
        c = collector()
        c.add_config('Touring', 'FWD', 'ICE')
        self.assertIsNone(c.update_coverage()['expected_configurations'])
        c.inventory_complete = True
        c.inventory[:] = [{'label': 'Touring FWD'}, {'label': 'Touring AWD'}]
        coverage = c.update_coverage()
        self.assertEqual(coverage['expected_configurations'], 2)
        self.assertEqual(coverage['missing_configurations'], [{'label': 'Touring AWD'}])

    def test_old_inferred_na_is_still_a_gap(self):
        self.assertFalse(supported({'fr_heat': 'NA', 'provenance': {'fr_heat': {
            'status': 'official', 'na_reason': 'not listed in the official feature comparison'}}}, 'fr_heat'))

    def test_official_evidence_replaces_dealer_value(self):
        dealer = {'msrp': 29000.0, 'provenance': {'msrp': {'status': 'third_party', 'quote': 'Starting at $29,000 MSRP'}}}
        self.assertFalse(outranks(dealer, 'msrp', {'status': 'official'}))
        self.assertTrue(outranks(dealer, 'msrp', {'status': 'third_party'}))
        row = preserve({'msrp': 29600.0, 'provenance': {'msrp': {'status': 'official', 'quote': 'Base MSRP'}}}, dealer)
        self.assertEqual(row['msrp'], 29600.0)
        official = {'msrp': 29600.0, 'provenance': {'msrp': {'status': 'official', 'quote': 'Base MSRP'}}}
        self.assertEqual(preserve({'msrp': 29000.0, 'provenance': {'msrp': dealer['provenance']['msrp']}}, official)['msrp'], 29600.0)

    def test_inventory_needs_every_offered_trim(self):
        from services.agent.browsing import Pages
        pages = Pages({}, ['example.com'])
        pages.remember_options(['Base', 'Sport', 'Touring'])
        pages.remember_options(['2.0L Front-Wheel Drive', '2.0L All-Wheel Drive'])  # drivetrain list: no trim names
        self.assertEqual(pages.unrecorded_options(['Base', 'Touring']), ['Sport'])
        self.assertEqual(pages.unrecorded_options(['Base', 'sport', 'Touring']), [])

    def test_fill_gaps_from_row_saved_before_powertrain_known(self):
        seat = {'status': 'official', 'quote': 'Fabric-trimmed front seats'}
        unknown = {'trim_matl': 'CLOTH', 'fr_heat': 'OPTION', 'provenance': {'trim_matl': seat, 'fr_heat': seat}}
        hybrid = {'trim_matl': 'CLOTH', 'fr_heat': 'ERR', 'provenance': {
            'trim_matl': seat, 'fr_heat': {'status': 'not_found', 'na_reason': 'not_published_or_not_searched'}}}
        fill_gaps(hybrid, unknown)
        self.assertEqual(hybrid['fr_heat'], 'OPTION')
        self.assertEqual(hybrid['provenance']['fr_heat']['status'], 'official')

    def test_call_limit_includes_failed_attempts(self):
        tracker = TokenUsageTracker(max_calls=1)
        tracker.reserve_call()
        with self.assertRaisesRegex(RuntimeError, 'budget exhausted'):
            tracker.reserve_call()
        self.assertEqual(tracker.summary()['model_calls'], 1)

class EndToEndAuditTests(unittest.IsolatedAsyncioTestCase):
    async def test_audit_does_not_publish_or_call_models(self):
        async def load(c):
            c.add_config('Touring', 'AWD', 'FHEV')
        with patch.object(Collector, 'load_existing', load), patch.object(Run, 'save', AsyncMock()), \
             patch.object(Collector, 'publish') as publish, \
             patch('services.agent.browsing.run_agent', AsyncMock()) as browser, \
             patch('services.agent.web_search.find_pages', AsyncMock()) as search, \
             patch('services.agent.seat_pipeline.extract_facts', AsyncMock()) as extract:
            await collect(9, dict(REQUEST, allow_paid_calls=False))
            publish.assert_not_called()
            browser.assert_not_called()
            search.assert_not_called()
            extract.assert_not_called()

class DiscoveryPriorityTests(unittest.IsolatedAsyncioTestCase):
    async def test_discovery_precedes_extraction_and_reserves_calls(self):
        events = []
        async def load(c):
            c.add_config('Existing', 'FWD', 'ICE')
            c.sources['s1'] = {'text': 'old', 'grids': [], 'kind': 'official'}
        async def discover(c):
            events.append('discover')
            self.assertEqual(c.run.tracker.max_calls, 5)
            c.sources['s2'] = {'text': 'new', 'grids': [], 'kind': 'official'}
        async def tables(c, selected=None):
            events.append('extract')
            self.assertEqual(selected, {'s2'})
            self.assertEqual(c.run.tracker.max_calls, 8)
        with patch.object(Collector, 'load_existing', load), patch.object(Collector, 'find_official_pages', discover), \
             patch.object(Collector, 'read_tables', tables), patch.object(Collector, 'read_official_text', AsyncMock()), \
             patch.object(Collector, 'publish'), patch.object(Run, 'save', AsyncMock()):
            await collect(1, dict(REQUEST, max_model_calls=8))
        self.assertEqual(events, ['discover', 'extract'])

    async def test_failed_discovery_does_not_reextract_old_pages(self):
        async def load(c):
            c.add_config('Existing', 'FWD', 'ICE')
        with patch.object(Collector, 'load_existing', load), patch.object(Collector, 'find_official_pages', AsyncMock()), \
             patch.object(Collector, 'read_tables', AsyncMock()) as tables, \
             patch.object(Collector, 'read_official_text', AsyncMock()) as text, \
             patch.object(Collector, 'web_search', AsyncMock()) as search, \
             patch.object(Collector, 'publish'), patch.object(Run, 'save', AsyncMock()):
            await collect(1, dict(REQUEST, max_model_calls=8))
        tables.assert_not_called()
        text.assert_not_called()
        search.assert_not_called()

    async def test_explicit_replay_skips_discovery(self):
        async def load(c):
            c.add_config('Existing', 'FWD', 'ICE')
        with patch.object(Collector, 'load_existing', load), patch.object(Collector, 'find_official_pages', AsyncMock()) as discover, \
             patch.object(Collector, 'read_tables', AsyncMock()) as tables, \
             patch.object(Collector, 'read_official_text', AsyncMock()), \
             patch.object(Collector, 'publish'), patch.object(Run, 'save', AsyncMock()):
            await collect(1, dict(REQUEST, reuse_run_id=4))
        discover.assert_not_called()
        tables.assert_awaited_once_with(None)

    async def test_gap_fill_searches_saved_trims_without_browsing(self):
        async def load(c):
            c.add_config('Existing', 'FWD', 'ICE')  # inventory never verified complete
        with patch.object(Collector, 'load_existing', load), patch.object(Collector, 'find_official_pages', AsyncMock()) as discover, \
             patch.object(Collector, 'read_tables', AsyncMock()), patch.object(Collector, 'read_official_text', AsyncMock()), \
             patch.object(Collector, 'web_search', AsyncMock(return_value='')) as search, \
             patch.object(Collector, 'publish'), patch.object(Run, 'save', AsyncMock()):
            await collect(1, dict(REQUEST, reuse_run_id=4, gap_fill=True, web_search=True))
        discover.assert_not_called()
        search.assert_awaited_once()

class EfficiencyTests(unittest.IsolatedAsyncioTestCase):
    def test_cache_ignores_timestamp_but_detects_changed_content(self):
        from services.agent.reuse import cache_key
        a = {'s1': {'retrieved_at': 'yesterday', 'text': 'heated seats'}}
        b = {'s1': {'retrieved_at': 'today', 'text': 'heated seats'}}
        self.assertEqual(cache_key('facts', a), cache_key('facts', b))
        b['s1']['text'] = 'ventilated seats'
        self.assertNotEqual(cache_key('facts', a), cache_key('facts', b))
        self.assertNotEqual(cache_key('facts', a), cache_key('facts', {'s2': a['s1']}))

    async def test_recapture_uses_existing_table_extraction(self):
        c = collector()
        identity = PageIdentity(year=2026, columns=[Column(trim='LE', quote='LE'), Column(trim='SE', quote='SE')])
        with patch('services.agent.seat_pipeline.identify_columns', AsyncMock(return_value=identity)), patch('services.agent.seat_pipeline.interpret_rows', fake_rows):
            await c.read_tables()
        c.sources['s1']['retrieved_at'] = 'a later date'
        with patch('services.agent.seat_pipeline.identify_columns', AsyncMock()) as name, patch('services.agent.seat_pipeline.interpret_rows', AsyncMock()) as explain:
            await c.read_tables()
        name.assert_not_called()
        explain.assert_not_called()

    async def test_complete_run_skips_browser_extraction_search_and_publish(self):
        coverage = {'inventory_complete': True, 'missing_configurations': []}
        with patch.object(Collector, 'load_existing', AsyncMock()), patch.object(Collector, 'update_coverage', return_value=coverage), patch.object(Collector, 'missing_fields', return_value=[]), patch.object(Run, 'save', AsyncMock()), patch.object(Collector, 'find_official_pages', AsyncMock()) as browser, patch.object(Collector, 'read_tables', AsyncMock()) as tables, patch.object(Collector, 'web_search', AsyncMock()) as search, patch.object(Collector, 'publish') as publish:
            await collect(1, REQUEST)
        browser.assert_not_called()
        tables.assert_not_called()
        search.assert_not_called()
        publish.assert_not_called()


class WebSearchBudgetTests(unittest.IsolatedAsyncioTestCase):
    async def test_search_leaves_one_call_to_read_results(self):
        c = collector()
        c.add_config('LE', 'FWD', 'ICE')
        c.request = dict(REQUEST, web_search=True)
        c.run.tracker = TokenUsageTracker(max_calls=6)
        c.run.tracker.model_calls = 3
        with patch('services.agent.web_search.find_pages', AsyncMock(return_value=[])) as find, patch.object(Run, 'save', AsyncMock()):
            await c.web_search()
        self.assertEqual(find.call_args.kwargs['max_queries'], 2)
        c.run.tracker.model_calls = 5
        with patch('services.agent.web_search.find_pages', AsyncMock()) as find, patch.object(Run, 'save', AsyncMock()):
            note = await c.web_search()
        find.assert_not_called()
        self.assertIn('budget', note)


class NoRepeatDiscoveryTests(unittest.IsolatedAsyncioTestCase):
    async def test_fruitless_previous_attempt_skips_browsing(self):
        c = collector()
        c.last_discovery = {'attempted': True, 'new_configurations': 0}
        with patch('services.agent.browsing.run_agent', AsyncMock()) as browser:
            await c.find_official_pages()
        browser.assert_not_called()
        self.assertTrue(any('found no new trims' in l for l in c.run.data['limitations']))

    async def test_retry_flag_and_productive_attempts_still_browse(self):
        for last, retry in (({'attempted': True, 'new_configurations': 0}, True), ({'attempted': True, 'new_configurations': 3}, False)):
            c = collector()
            c.request = dict(REQUEST, retry_discovery=retry, max_steps=10)
            c.last_discovery = last
            with patch('services.agent.browsing.run_agent', AsyncMock(return_value=('done', True))) as browser, \
                 patch.object(Run, 'phase', AsyncMock()):
                await c.find_official_pages()
            browser.assert_awaited_once()
