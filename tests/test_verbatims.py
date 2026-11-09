import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from schemas.agent import CollectionRequest
from services.agent import verbatims


REQUEST = {'brand': 'HONDA', 'model': 'ODYSSEY', 'market': 'US', 'years': [2026],
           'collect_verbatims': True, 'allow_paid_calls': True, 'web_search': True}
TEXT = '2026 Honda Odyssey owner review. The second row seats are comfortable on long trips.'
SOURCE = {'url': 'https://www.reddit.com/r/HondaOdyssey/comments/abc/review/?utm_source=test#review', 'title': '2026 Honda Odyssey',
          'text': TEXT, 'kind': 'web', 'units': [TEXT]}
QUOTE = {'source_id': 's1', 'quote': 'The second row seats are comfortable on long trips.',
         'identity_excerpt': TEXT, 'source_category': 'owner', 'topic': 'second_row', 'sentiment': 'positive'}


class EvidenceTests(unittest.TestCase):
    def validate(self, item=None, source=None):
        return verbatims.validate_quote(verbatims.Quote.model_validate(item or QUOTE), source or SOURCE, REQUEST)

    def test_owner_and_expert_exact_quotes(self):
        self.assertEqual(self.validate()['quote'], QUOTE['quote'])
        item = {**QUOTE, 'source_category': 'expert'}
        self.assertEqual(self.validate(item, {**SOURCE, 'url': 'https://www.motortrend.com/reviews/2026-honda-odyssey/'})['source_category'], 'expert')

    def test_rejects_fabrication_missing_year_wrong_year_and_unrelated_text(self):
        for changes in ({'quote': 'The seats are amazing.'}, {'identity_excerpt': 'Honda Odyssey owner review.'},
                        {'quote': QUOTE['quote'].upper()},
                        {'identity_excerpt': TEXT.replace('2026', '2025')},
                        {'quote': '2026 Honda Odyssey owner review.'}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.validate({**QUOTE, **changes})

    def test_thread_title_cannot_supply_a_replys_year(self):
        source = {**SOURCE, 'units': ['The second row seats are comfortable on long trips.']}
        with self.assertRaises(ValueError):
            self.validate(source=source)

    def test_publication_year_is_not_model_year_evidence(self):
        text = '2026-01-02 Honda Odyssey owner review. ' + QUOTE['quote']
        with self.assertRaises(ValueError):
            self.validate({**QUOTE, 'identity_excerpt': text}, {**SOURCE, 'text': text, 'units': [text]})

    def test_trim_and_date_need_their_own_support(self):
        row = self.validate({**QUOTE, 'trim': 'Elite', 'publication_date': '2026-01-02'})
        self.assertIsNone(row['trim'])
        self.assertIsNone(row['publication_date'])

    def test_excerpt_and_source_word_limits(self):
        text = '2026 Honda Odyssey. The seats ' + 'comfortable ' * 76
        with self.assertRaises(ValueError):
            self.validate({**QUOTE, 'quote': text, 'identity_excerpt': text}, {**SOURCE, 'text': text, 'units': [text]})

    def test_url_and_quote_normalization_deduplicates(self):
        first = self.validate()
        other = self.validate(source={**SOURCE, 'url': 'https://www.reddit.com/r/HondaOdyssey/comments/abc/review/'})
        self.assertEqual(first['dedup_key'], other['dedup_key'])


class PhaseTests(unittest.IsolatedAsyncioTestCase):
    def run_record(self, **overrides):
        from services.llm.tracker import TokenUsageTracker
        request = {**REQUEST, **overrides}
        return SimpleNamespace(request=request, tracker=TokenUsageTracker(10),
                               data={'sources': {}}, left=lambda: 120, save=AsyncMock())

    async def test_disabled_audit_market_budget_deadline_skip_without_database(self):
        for changes in ({'collect_verbatims': False}, {'allow_paid_calls': False}, {'market': 'JP'}):
            run = self.run_record(**changes)
            with patch.object(verbatims, 'stored', side_effect=AssertionError('unexpected DB call')):
                await verbatims.research(run)
            self.assertEqual(run.data['verbatims']['status'], 'skipped')
        for kind in ('budget', 'deadline'):
            run = self.run_record()
            if kind == 'budget':
                run.tracker.model_calls = 10
            else:
                run.left = lambda: 0
            await verbatims.research(run)
            self.assertEqual(run.data['verbatims']['status'], 'skipped')

    async def test_missing_migration_is_independent_failure(self):
        run = self.run_record()
        with patch.object(verbatims, 'stored', side_effect=RuntimeError('missing table')):
            await verbatims.research(run)
        self.assertEqual(run.data['verbatims']['status'], 'error')
        self.assertNotIn('error', run.data)

    async def test_discovery_off_for_saved_runs_and_no_web_search(self):
        for changes in ({'reuse_run_id': 42}, {'web_search': False}):
            run = self.run_record(**changes)
            with patch.object(verbatims, 'stored', return_value=[]), \
                 patch.object(verbatims, 'discover_urls', AsyncMock()) as discovery:
                await verbatims.research(run)
            discovery.assert_not_called()

    async def test_specification_marketing_cannot_fill_discovery_slots(self):
        run = self.run_record()
        run.data['sources'] = {f's{i}': {**SOURCE, 'url': f'https://dealer.example.com/odyssey/{i}', 'kind': 'web'} for i in range(6)}
        run.data['verbatim_sources'] = dict(run.data['sources'])
        with patch.object(verbatims, 'stored', return_value=[]), \
             patch.object(verbatims, 'discover_urls', AsyncMock(return_value=[SOURCE['url']])) as discover, \
             patch.object(verbatims, 'capture_urls', AsyncMock()) as capture:
            await verbatims.research(run)
        discover.assert_awaited_once()
        self.assertEqual(capture.await_args.args[0], [SOURCE['url']])
        self.assertEqual(run.data['verbatim_sources'], {})

    async def test_social_posts_cannot_be_relabelled_as_expert_reviews(self):
        tool = verbatims.VerbatimCollector(REQUEST, {'s1': SOURCE}, [])
        with patch.object(verbatims, 'insert') as save:
            result = await tool.collect([verbatims.Quote(**{**QUOTE, 'source_category': 'expert'})])
        self.assertEqual(result['rejected'], 1)
        save.assert_not_called()

    async def test_cached_reviews_still_leave_room_for_independent_discovery(self):
        run = self.run_record()
        run.data['verbatim_sources'] = {f's{i}': {**SOURCE, 'url': f'https://reddit.com/r/cars/comments/{i}/'} for i in range(6)}
        with patch.object(verbatims, 'stored', return_value=[]), \
             patch.object(verbatims, 'discover_urls', AsyncMock(return_value=['https://x.com/owner/status/123'])) as discover, \
             patch.object(verbatims, 'capture_urls', AsyncMock()) as capture, \
             patch.object(verbatims, 'extract', return_value=verbatims.QuoteBatch()):
            await verbatims.research(run)
        discover.assert_awaited_once()
        self.assertEqual(len(capture.await_args.args[1]), 3)
        self.assertEqual(capture.await_args.args[0], ['https://x.com/owner/status/123'])

    async def test_tool_deduplicates_and_never_exceeds_ten(self):
        tool = verbatims.VerbatimCollector(REQUEST, {'s1': SOURCE}, [])
        with patch.object(verbatims, 'insert', side_effect=lambda row: row):
            result = await tool.collect([verbatims.Quote(**QUOTE), verbatims.Quote(**QUOTE)])
        self.assertEqual((result['accepted'], result['duplicates']), (1, 1))
        tool = verbatims.VerbatimCollector(REQUEST, {'s1': SOURCE}, [{}] * 10)
        with patch.object(verbatims, 'insert') as insert:
            await tool.collect([verbatims.Quote(**QUOTE)])
        insert.assert_not_called()

    async def test_source_word_limit_across_tool_calls(self):
        sentences = [f'The seats are comfortable on trip {i} ' + 'comfortable ' * 45 for i in range(5)]
        text = '2026 Honda Odyssey. ' + '. '.join(sentences)
        source = {**SOURCE, 'text': text, 'units': [text]}
        tool = verbatims.VerbatimCollector(REQUEST, {'s1': source}, [])
        items = [verbatims.Quote(**{**QUOTE, 'quote': s, 'identity_excerpt': text}) for s in sentences]
        with patch.object(verbatims, 'insert', side_effect=lambda row: row):
            await tool.collect(items[:2])
            result = await tool.collect(items[2:])
        self.assertEqual(result['accepted'], 3)
        self.assertEqual(result['rejected'], 2)

    async def test_shared_budget_reused_evidence_and_tool_saves(self):
        from services.llm.tracker import get_tracker, set_tracker, _current_tracker
        run = self.run_record(web_search=False)
        run.tracker.model_calls = 9
        run.data['sources'] = {'s1': SOURCE}
        def extract(*args, **kwargs):
            self.assertEqual(get_tracker().max_calls, 10)
            get_tracker().reserve_call()
            with self.assertRaises(RuntimeError):
                get_tracker().reserve_call()
            return verbatims.QuoteBatch(quotes=[verbatims.Quote(**QUOTE)])
        token = set_tracker(run.tracker)
        try:
            with patch.object(verbatims, 'stored', return_value=[]), \
                 patch.object(verbatims, 'insert', side_effect=lambda row: row), \
                 patch.object(verbatims, 'extract', extract):
                await verbatims.research(run)
        finally:
            _current_tracker.reset(token)
        self.assertEqual(run.data['verbatims']['accepted'], 1)
        self.assertEqual(run.data['verbatims']['model_calls'], 1)
        self.assertEqual(run.tracker.max_calls, 10)

    async def test_timeout_restores_budget_and_spec_phase(self):
        run = self.run_record()
        run.data['phase'] = 'finished'
        run.left = lambda: 0.01
        async def slow(*args, **kwargs):
            await asyncio.sleep(1)
        with patch.object(verbatims, 'stored', return_value=[]), patch.object(verbatims, 'discover_urls', slow):
            await verbatims.research(run)
        self.assertEqual(run.data['verbatims']['status'], 'error')
        self.assertEqual(run.data['phase'], 'finished')
        self.assertEqual(run.tracker.max_calls, 10)

    async def test_complete_spec_shortcut_still_attempts_research(self):
        from services.agent.seat_pipeline import Collector, Run, collect
        from tests.test_seat_pipeline import REQUEST as SPEC_REQUEST
        coverage = {'inventory_complete': True, 'missing_configurations': []}
        with patch.object(Collector, 'load_existing', AsyncMock()), \
             patch.object(Collector, 'update_coverage', return_value=coverage), \
             patch.object(Collector, 'missing_fields', return_value=[]), \
             patch.object(Run, 'save', AsyncMock()), \
             patch.object(verbatims, 'research', AsyncMock()) as research, \
             patch.object(Collector, 'publish') as publish:
            await collect(1, {**SPEC_REQUEST, 'collect_verbatims': True})
        research.assert_awaited_once()
        publish.assert_not_called()

    async def test_explicit_urls_still_read_when_discovery_disabled(self):
        run = self.run_record(web_search=False, reuse_run_id=4, verbatim_urls=[SOURCE['url']])
        with patch.object(verbatims, 'stored', return_value=[]), \
             patch.object(verbatims, 'capture_urls', AsyncMock()) as capture, \
             patch.object(verbatims, 'discover_urls', AsyncMock()) as discovery:
            await verbatims.research(run)
        capture.assert_awaited_once()
        discovery.assert_not_called()

    async def test_research_registers_only_collection_and_done_tools(self):
        import browser_use
        from browser_use.browser import BrowserSession
        history = MagicMock()
        history.errors.return_value = []
        history.extracted_content.return_value = []
        history.final_result.return_value = 'done'
        agent = MagicMock()
        agent.run = AsyncMock(return_value=history)
        tool = verbatims.VerbatimCollector(REQUEST, {'s1': SOURCE}, [])
        session = MagicMock()
        session.kill = AsyncMock()
        with patch.object(verbatims.browsing, 'browser_profile', AsyncMock(return_value=SimpleNamespace())), \
             patch.object(verbatims.browsing, 'browser_llm', return_value=None), \
             patch('browser_use.browser.BrowserSession', return_value=session), \
             patch.object(browser_use, 'Agent', return_value=agent) as create:
            await verbatims.browsing.run_agent('research', verbatims.browsing.Pages({}, []), 'verbatim', 3, 10,
                                             verbatim_collector=tool)
        tools = create.call_args.kwargs['tools']
        self.assertEqual(set(tools.registry.registry.actions), {'collect_verbatims', 'done'})
        action = tools.registry.registry.actions['collect_verbatims']
        params = action.param_model.model_validate({'quotes': [QUOTE]})
        with patch.object(verbatims, 'insert', side_effect=lambda row: row):
            result = await action.function(params=params)
        self.assertIn('"accepted": 1', result.extracted_content)


if __name__ == '__main__':
    unittest.main()
