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
        row = {'model': 'Camry', 'trim': 'LE FWD', 'pt': 'FHEV', 'staging_id': 2, 'dr_slide': 'MAN',
               'provenance': {'dr_slide': {'quote': 'Manual seat'}}}
        client = MagicMock()
        client.table.return_value.select.return_value.ilike.return_value.order.return_value.limit.return_value.execute.return_value.data = [history]
        (client.table.return_value.select.return_value.eq.return_value.ilike.return_value.eq.return_value.eq.return_value
         .execute.return_value.data) = [row]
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

    def test_bare_column_covers_a_trims_only_drivetrain(self):
        c = collector()
        c.add_config('EX-L', '', 'ICE')
        c.add_config('Elite', '', 'ICE')
        c.inventory_complete = True
        c.inventory[:] = [{'label': 'EX-L FWD'}, {'label': 'Elite FWD'}, {'label': 'Elite AWD'}]
        # EX-L has one drivetrain, so its bare column covers it; Elite has two, so one bare column can't.
        self.assertEqual(c.update_coverage()['missing_configurations'], [{'label': 'Elite FWD'}, {'label': 'Elite AWD'}])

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
        async def tables(c, selected=None, official=True):
            if not official:
                return  # the third-party gap-fill pass after the official text
            events.append('extract')
            self.assertEqual(selected, {'s2'})
            self.assertEqual(c.run.tracker.max_calls, 8)
        with patch.object(Collector, 'load_existing', load), patch.object(Collector, 'find_official_pages', discover), \
             patch.object(Collector, 'read_tables', tables), patch.object(Collector, 'read_official_text', AsyncMock()), \
             patch.object(Collector, 'web_search', AsyncMock(return_value='')), \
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
        # Official pages are re-read once; the second call is the other-sites pass.
        self.assertEqual([(c.args, c.kwargs) for c in tables.await_args_list], [((None,), {}), ((), {'official': False})])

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
    async def test_pages_are_looked_up_only_with_a_call_left_to_read_them(self):
        c = collector()
        c.add_config('LE', 'FWD', 'ICE')
        c.request = dict(REQUEST, web_search=True)
        c.run.tracker = TokenUsageTracker(max_calls=6)
        c.run.tracker.model_calls = 5
        with patch('services.agent.web_search.find_pages', AsyncMock(return_value=[])) as find, patch.object(Run, 'save', AsyncMock()):
            await c.web_search()
        find.assert_called_once()
        self.assertEqual(find.call_args.kwargs['max_queries'], 0)  # the one call left reads pages; no paid search
        c.run.tracker.model_calls = 6
        with patch('services.agent.web_search.find_pages', AsyncMock()) as find, patch.object(Run, 'save', AsyncMock()):
            note = await c.web_search()
        find.assert_not_called()
        self.assertIn('budget', note)


class NoRepeatDiscoveryTests(unittest.IsolatedAsyncioTestCase):
    async def test_fruitless_previous_attempt_skips_browsing(self):
        c = collector()
        c.last_discovery = {'attempted': True, 'new_configurations': 0}
        with patch('services.agent.browsing.run_agent', AsyncMock()) as browser, \
             patch('services.agent.web_search.find_official_urls', AsyncMock(return_value=[])), patch.object(Run, 'phase', AsyncMock()):
            await c.find_official_pages()
        browser.assert_not_called()
        self.assertTrue(any('found no new trims' in l for l in c.run.data['limitations']))

    async def test_retry_flag_and_productive_attempts_still_browse(self):
        for last, retry in (({'attempted': True, 'new_configurations': 0}, True), ({'attempted': True, 'new_configurations': 3}, False)):
            c = collector()
            c.request = dict(REQUEST, retry_discovery=retry, max_steps=10)
            c.last_discovery = last
            with patch('services.agent.browsing.run_agent', AsyncMock(return_value=('done', True))) as browser, \
                 patch('services.agent.web_search.find_official_urls', AsyncMock(return_value=[])), patch.object(Run, 'phase', AsyncMock()):
                await c.find_official_pages()
            browser.assert_awaited_once()


def official_page(url, year=2026):
    return {'kind': 'web', 'url': url, 'title': f'{year} Sienna Limited specs', 'text': f'{year} Sienna Limited seats', 'grids': [],
            'retrieved_at': '2026-10-08T00:00:00+00:00'}


class SearchFirstTests(unittest.IsolatedAsyncioTestCase):
    async def search(self, c, pages, urls=('https://x',)):
        async def fake_open(found_urls, found, **kwargs):
            for page in pages:
                found.add(dict(page))
        with patch('services.agent.web_search.find_official_urls', AsyncMock(return_value=list(urls))) as find, \
             patch('services.agent.browsing.open_pages', fake_open), patch.object(Run, 'phase', AsyncMock()), \
             patch.object(Collector, 'read_tables', AsyncMock()) as tables, \
             patch.object(Collector, 'read_official_text', AsyncMock(side_effect=lambda ids: c.add_config('Limited', 'AWD', 'FHEV'))):
            added = await c.search_official_pages(c.update_coverage())
        return added, find, tables

    async def test_reads_official_pages_and_keeps_other_sites_unread(self):
        c = collector()
        before = set(c.sources)
        pages = [official_page('https://www.toyota.com/sienna/limited'), official_page('https://www.cars.com/sienna'),
                 official_page('https://www.toyota.com/sienna/2027', year=2027)]
        with patch.object(Collector, 'read_third_party', AsyncMock()) as third:
            added, _, tables = await self.search(c, pages)
        kinds = {c.sources[sid]['url']: c.sources[sid]['kind'] for sid in set(c.sources) - before}
        self.assertEqual(kinds, {'https://www.toyota.com/sienna/limited': 'official', 'https://www.cars.com/sienna': 'web'})
        self.assertEqual(added, 1)
        tables.assert_awaited_once()
        third.assert_not_called()  # other sites never decide trims; the gap fill reads them later
        self.assertEqual(c.run.data['official_search'], {'attempted': True, 'urls': 1, 'new_pages': 2, 'official_pages': 1})

    async def test_third_party_pages_do_not_add_trims(self):
        c = collector()
        c.sources['w1'] = {'url': 'https://www.cars.com/sienna', 'kind': 'web', 'title': '2026 Sienna', 'text': '2026 Sienna Limited heated seats',
                           'grids': [], 'retrieved_at': '2026-10-08T00:00:00+00:00'}
        identity = PageIdentity(year=2026, columns=[Column(trim='Limited', quote='Sienna Limited')])
        with patch('services.agent.seat_pipeline.identify_trims', AsyncMock(return_value=identity)), \
             patch.object(Collector, 'apply_facts', AsyncMock()) as facts, patch.object(Run, 'phase', AsyncMock()):
            await c.read_third_party({'w1'})
        self.assertEqual(c.configs, {})
        facts.assert_awaited_once()

    async def test_unofficial_trims_only_when_official_names_none(self):
        c = collector()
        c.sources['w1'] = {'url': 'https://www.cars.com/sienna', 'kind': 'web', 'title': '2026 Sienna', 'text': '2026 Sienna Limited heated seats',
                           'grids': [], 'retrieved_at': '2026-10-08T00:00:00+00:00'}
        identity = PageIdentity(year=2026, columns=[Column(trim='Limited', quote='Sienna Limited')])
        with patch('services.agent.seat_pipeline.identify_trims', AsyncMock(return_value=identity)), \
             patch.object(Collector, 'apply_facts', AsyncMock()) as facts, patch.object(Run, 'phase', AsyncMock()):
            await c.read_unofficial_trims()
        key = next(iter(c.configs))
        self.assertEqual(key[0], 'limited')
        self.assertTrue(c.configs[key]['unofficial'])
        self.assertEqual(c.settle(key, False)['provenance']['trim']['status'], 'third_party')
        facts.assert_awaited_once()
        c.add_config('Limited', '', 'UNKNOWN')  # the official site names it later
        self.assertNotIn('unofficial', c.configs[key])

    async def test_third_party_pages_for_another_year_are_ignored(self):
        c = collector()
        c.sources['w1'] = {'url': 'https://www.cars.com/sienna', 'kind': 'web', 'title': '', 'text': '2026', 'grids': [], 'retrieved_at': ''}
        identity = PageIdentity(year=2027, year_quote='2027', columns=[Column(trim='Limited', quote='Limited')])
        with patch('services.agent.seat_pipeline.identify_trims', AsyncMock(return_value=identity)), \
             patch.object(Collector, 'apply_facts', AsyncMock()) as facts, patch.object(Run, 'phase', AsyncMock()):
            await c.read_third_party({'w1'})
        self.assertNotIn('limited', {k[0] for k in c.configs})
        facts.assert_not_called()

    async def test_fruitless_search_is_not_repeated(self):
        c = collector()
        c.last_official_search = {'attempted': True, 'new_pages': 0}
        added, find, _ = await self.search(c, [])
        self.assertEqual(added, 0)
        find.assert_not_called()

    async def test_trims_from_search_still_need_the_official_selectors(self):
        c = collector()
        c.request = dict(REQUEST, max_steps=10, browser_step_limit=6)
        c.configs.update({k: {'year': 2026, 'trim': k, 'configuration': '', 'label': k, 'pt': ''} for k in ('LE', 'SE', 'XLE')})
        c.evidence.update({k: {} for k in c.configs})
        with patch.object(Collector, 'search_official_pages', AsyncMock(return_value=2)), \
             patch('services.agent.browsing.run_agent', AsyncMock(return_value=('done', True))) as browser, patch.object(Run, 'phase', AsyncMock()):
            await c.find_official_pages()
        browser.assert_awaited_once()
        self.assertEqual(browser.call_args.args[3], 10)  # trims found by search alone don't cap the steps (run 266 stopped at 9/10)

    async def test_browsing_cut_short_by_budget_is_retried(self):
        c = collector()
        c.request = dict(REQUEST, max_steps=10)
        c.last_discovery = {'attempted': True, 'new_configurations': 0, 'budget_exhausted': True}
        with patch.object(Collector, 'search_official_pages', AsyncMock(return_value=0)), \
             patch('services.agent.browsing.run_agent', AsyncMock(return_value=('done', True))) as browser, patch.object(Run, 'phase', AsyncMock()):
            await c.find_official_pages()
        browser.assert_awaited_once()

    async def test_search_without_new_trims_falls_back_to_browser(self):
        c = collector()
        c.request = dict(REQUEST, max_steps=10)
        with patch.object(Collector, 'search_official_pages', AsyncMock(return_value=0)), \
             patch('services.agent.browsing.run_agent', AsyncMock(return_value=('done', True))) as browser, patch.object(Run, 'phase', AsyncMock()):
            await c.find_official_pages()
        browser.assert_awaited_once()


class PruneHistoryTests(unittest.TestCase):
    def test_points_features_at_new_run_then_deletes_older_rows(self):
        c = collector()
        c.run.id = 10
        c.history_ids = {4, 7, 12}
        client = MagicMock()
        calls = []
        client.table.side_effect = lambda name: calls.append(name) or client
        for method in ('update', 'delete', 'eq', 'ilike', 'in_'):
            getattr(client, method).return_value = client
        with patch('services.agent.seat_pipeline.supabase', client):
            c.prune_history()
        self.assertEqual(calls, ['fcri_features', 'staging_scrapes'])  # re-point first, then delete
        client.update.assert_called_once_with({'staging_id': 10})
        client.delete.assert_called_once()
        self.assertEqual([call.args for call in client.in_.call_args_list], [('staging_id', [4, 7]), ('id', [4, 7])])

    def test_keep_history_and_audit_never_delete(self):
        for request in (dict(REQUEST, keep_history=True), dict(REQUEST, allow_paid_calls=False), dict(REQUEST, fill_missing_only=False)):
            c = collector()
            c.request = request
            c.run.id = 10
            c.history_ids = {4}
            client = MagicMock()
            with patch('services.agent.seat_pipeline.supabase', client):
                c.prune_history()
            client.delete.assert_not_called()

    def test_failed_delete_is_only_logged(self):
        c = collector()
        c.run.id = 10
        c.history_ids = {4}
        client = MagicMock()
        client.delete.side_effect = RuntimeError('foreign key')
        with patch('services.agent.seat_pipeline.supabase', client):
            c.prune_history()  # must not raise


class TrimIdentityTests(unittest.TestCase):
    def test_bare_trim_joins_its_known_variant(self):
        c = collector()
        gas = c.add_config('LX', 'gas', 'ICE')
        c.add_config('LXS', 'gas', 'ICE')
        hybrid = c.add_config('LXS', 'Hybrid', 'FHEV')
        self.assertEqual(c.add_config('lx', '', 'ICE'), gas)
        self.assertEqual(c.add_config('lxs', '', 'FHEV'), hybrid)  # same powertrain preferred
        xle = c.add_config('XLE', 'Front-Wheel Drive', 'FHEV')
        self.assertEqual(c.add_config('XLE', '', 'FHEV'), xle)
        self.assertEqual(len(c.configs), 4)

    def test_spelling_and_stored_labels_are_one_trim(self):
        c = collector()
        key = c.add_config('SX Prestige', 'gas', 'ICE')
        self.assertEqual(c.add_config('sx-prestige', '', 'ICE'), key)
        self.assertEqual(c.add_config('SX Prestige [gas]', '', 'ICE'), key)  # label read back from fcri_features
        self.assertEqual(len(c.configs), 1)

    def test_first_variant_takes_over_bare_trim_and_its_evidence(self):
        c = collector()
        bare = c.add_config('Platinum', '', 'FHEV')
        c.evidence[bare]['dr_heat'] = [{'value': 'YES'}]
        key = c.add_config('Platinum', 'All-Wheel Drive', 'FHEV')
        self.assertEqual(list(c.configs), [key])
        self.assertEqual(c.configs[key]['trim'], 'Platinum AWD')
        self.assertEqual(c.evidence[key]['dr_heat'], [{'value': 'YES', 'trim_level': True}])

    def test_drive_only_name_is_the_known_powertrain_variant(self):
        c = collector()
        gas = c.add_config('LX', 'gas', 'ICE')
        hybrid = c.add_config('LXS', 'Hybrid', 'FHEV')
        lxs_gas = c.add_config('LXS', 'gas', 'ICE')
        self.assertEqual(c.add_config('LX', 'FWD', 'ICE'), gas)  # every Carnival is FWD
        self.assertEqual(c.add_config('LXS', 'FWD', 'ICE'), lxs_gas)
        self.assertEqual(c.add_config('Camry Hybrid LXS', 'FWD', 'UNKNOWN'), hybrid)
        self.assertEqual(len(c.configs), 3)

    def test_different_drives_stay_apart(self):
        c = collector()
        fwd = c.add_config('LE', 'FWD', 'FHEV')
        self.assertNotEqual(c.add_config('LE', 'All-Wheel Drive', 'FHEV'), fwd)
        self.assertEqual(c.add_config('LE', '', 'FHEV'), fwd)


class LineupFactTests(unittest.IsolatedAsyncioTestCase):
    async def apply(self, c, fact_trims, field, kind):
        from schemas.evidence import Facts
        c.sources['s1'] = {'url': 'https://example.com', 'kind': kind, 'title': '', 'text': f'2026 {fact_trims} {field}', 'grids': [], 'retrieved_at': ''}
        fact = {'field': field, 'value': 'O', 'availability': 'optional', 'package': '', 'quote': 'available heated rear seats',
                'trims': fact_trims, 'source_id': 's1'}
        with patch('services.agent.seat_pipeline.extract_facts', AsyncMock(return_value=Facts.model_validate({'facts': [fact]}).facts)):
            await c.apply_facts({'s1': {**c.sources['s1'], 'excerpt': ''}}, [field])

    async def test_third_party_all_trims_fact_is_not_smeared(self):
        c = collector()
        lx, sx = c.add_config('LX', 'gas', 'ICE'), c.add_config('SX', 'gas', 'ICE')
        await self.apply(c, ['all'], 'mid_heat', 'web')
        self.assertEqual(c.evidence[lx], {})
        await self.apply(c, ['SX'], 'mid_heat', 'web')
        self.assertIn('mid_heat', c.evidence[sx])
        self.assertNotIn('mid_heat', c.evidence[lx])

    async def test_official_all_trims_fact_applies_except_prices(self):
        c = collector()
        lx, sx = c.add_config('LX', 'gas', 'ICE'), c.add_config('SX', 'gas', 'ICE')
        await self.apply(c, ['all'], 'fr_heat', 'official')
        self.assertIn('fr_heat', c.evidence[lx])
        await self.apply(c, ['all'], 'msrp', 'official')
        self.assertNotIn('msrp', c.evidence[sx])


class DrivetrainPriceTests(unittest.IsolatedAsyncioTestCase):
    async def test_price_naming_only_the_trim_is_not_copied_to_each_drivetrain(self):
        # Run 266: "XLE $34,900" (the FWD price) landed on XLE AWD too, whose price is $36,425.
        from schemas.evidence import Fact
        c = collector()
        c.sources['s1']['text'] = c.sources['s1']['excerpt'] = 'XLE $34,900. XLE All-Wheel Drive $36,425.'
        bare = c.add_config('XLE', '', 'FHEV')
        facts = [Fact(field='msrp', value='34900', availability='standard', trims=['XLE'], source_id='s1', quote='XLE $34,900')]
        with patch('services.agent.seat_pipeline.extract_facts', AsyncMock(return_value=facts)):
            await c.apply_facts({'s1': c.sources['s1']}, ['msrp'])
        awd = c.add_config('XLE', 'All-Wheel Drive', 'FHEV')  # takes over the bare entry's price
        self.assertEqual(c.settle(awd, False)['msrp'], 34900)  # one drivetrain known: the trim's price is its price
        fwd = c.add_config('XLE', 'Front-Wheel Drive', 'FHEV')
        facts = [Fact(field='msrp', value='36425', availability='standard', trims=['XLE AWD'], source_id='s1',
                      quote='XLE All-Wheel Drive $36,425')]
        with patch('services.agent.seat_pipeline.extract_facts', AsyncMock(return_value=facts)):
            await c.apply_facts({'s1': c.sources['s1']}, ['msrp'])
        self.assertEqual(c.settle(awd, False)['msrp'], 36425)
        self.assertIsNone(c.settle(fwd, False)['msrp'])  # never priced by its own drivetrain
