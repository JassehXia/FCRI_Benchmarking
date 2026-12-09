import unittest
from unittest.mock import MagicMock, patch

from pydantic import ValidationError

from schemas.agent import CollectionRequest
from services.agent.seat_pipeline import Collector, Run, short_drive, trim_key
from services.interpretation.interpret import powertrain_supported
from services.interpretation.locales import accept_language
from services.scraping.page_capture import cell_status, is_seat_row, seat_text
from services.validation.validator import numbers, valid_value
from tests.test_seat_pipeline import REQUEST


class ValueTests(unittest.TestCase):
    def test_number_must_be_in_its_quote(self):
        self.assertFalse(valid_value('msrp', '60400', '604km all electric range (FWD)'))
        self.assertTrue(valid_value('msrp', '64700', 'Single Motor 7-seater Ultra\t439,800\t64,700'))
        self.assertTrue(valid_value('total_weight', '4,521 lbs', 'models start at approximately 4,521 pounds.'))
        self.assertFalse(valid_value('total_weight', '2050', 'models start at approximately 4,521 pounds.'))

    def test_unit_words_scale_numbers(self):
        self.assertEqual(numbers('指导价 43.98万'), [439800.0])
        self.assertTrue(valid_value('msrp', '439800', '指导价 43.98万元'))

    def test_codes_and_counts(self):
        self.assertFalse(valid_value('dr_height', 'Memory', 'Driver Front Seat Height Type: Memory'))
        self.assertTrue(valid_value('dr_height', 'pwr', 'power height'))
        self.assertFalse(valid_value('mid_f_d', 'POWER SLIDE', 'power-sliding second row'))
        self.assertFalse(valid_value('positions', '7, 6', 'seats 7 or 6'))
        self.assertTrue(valid_value('positions', '7', 'seats 7'))
        self.assertTrue(valid_value('mid_arrangement', '2+2+3 layout', 'free text is kept'))
        self.assertTrue(valid_value('fr_heat', 'NA', 'not offered'))


class FieldWordTests(unittest.TestCase):
    def test_quote_must_name_the_equipment(self):
        self.assertFalse(valid_value('fr_avs', 'O', '前排座椅自适应腰托 七座 Ultra版: ●', 'CN'))
        self.assertTrue(valid_value('fr_avs', 'O', '前排座椅加热/通风 七座 Ultra版: ●', 'CN'))
        self.assertTrue(valid_value('fr_avs', 'O', 'Leather Seating with Climate Controlled Front Seats'))
        self.assertFalse(valid_value('dr_lumbar', 'O', 'Eight-way power front passenger’s seat. ALL'))
        self.assertTrue(valid_value('mid_ottoman', 'O', '2nd-row Power Lounge Seats w/ Power Leg Extension'))
        self.assertTrue(valid_value('fr_heat', 'NA', 'not offered'))  # absence needs no word

    def test_chinese_vocabulary_from_the_pilot(self):
        self.assertTrue(is_seat_row('乘坐人数', 'CN'))
        self.assertFalse(is_seat_row('外后视镜(加热/电动折叠/记忆)', 'CN'))
        self.assertFalse(is_seat_row('座椅防下滑', 'CN'))


class AnyMarketTests(unittest.TestCase):
    def test_number_formats_per_market(self):
        self.assertEqual(numbers('ab 45.990 €', 'DE'), [45990.0])
        self.assertEqual(numbers('Leergewicht 2.345,5 kg', 'DE'), [2345.5])
        self.assertEqual(numbers('49 990 € (MJ 2026)', 'DE'), [49990.0, 2026.0])
        self.assertEqual(numbers('$45,990.50', 'US'), [45990.5])
        self.assertEqual(numbers('税込 540万円', 'JP'), [5400000.0])
        self.assertTrue(valid_value('msrp', '45990', 'Preis ab 45.990 €', 'DE'))
        self.assertFalse(valid_value('msrp', '45.99', 'Preis ab 45.990 €', 'DE'))

    def test_page_market_signals(self):
        from services.agent.browsing import other_market
        self.assertTrue(other_market('https://www.toyota.de/neuwagen/proace', 'JP'))  # another market's country domain
        self.assertFalse(other_market('https://toyota.jp/alphard/', 'JP'))
        self.assertFalse(other_market('https://www.example.io/specs', 'JP'))  # generic domains are kept
        self.assertTrue(other_market('https://www.drive.com.au/reviews/zeekr-009', 'CN', 'en-AU'))  # declared region
        self.assertTrue(other_market('https://example.com/a', 'DE', 'ja'))  # language the market doesn't list
        self.assertFalse(other_market('https://example.com/a', 'CN', 'zh-Hans-CN'))
        self.assertFalse(other_market('https://example.com/a', 'US', 'en'))
        self.assertFalse(other_market('https://example.com/a', 'US', ''))
        self.assertTrue(other_market('https://www.kia.com/mx/showroom/sportage.html', 'US', official=True))  # country folder
        self.assertFalse(other_market('https://www.kia.com/us/en/sportage', 'US', official=True))
        self.assertFalse(other_market('https://www.honda.com/en/hr-v', 'US'))  # the market's own language

    def test_any_foreign_country_domain_is_another_market(self):
        from services.agent.browsing import other_market
        self.assertTrue(other_market('https://www.vw-nutzfahrzeuge.at/multivan/varianten', 'DE'))  # not a configured market
        self.assertTrue(other_market('https://www.volkswagen.com.au/en/models/t7-multivan.html', 'DE'))
        self.assertFalse(other_market('https://www.volkswagen-nutzfahrzeuge.de/de/modelle/multivan.html', 'DE'))
        self.assertFalse(other_market('https://www.carexpert.co.nz/x', 'DE', official=True))  # a domain the run names is trusted
        self.assertFalse(other_market('https://www.caranddriver.com/x', 'US'))

    def test_spec_documents_and_model_years(self):
        jp = Collector(Run(1, dict(REQUEST, brand='TOYOTA', model='ALPHARD', market='JP')))
        self.assertTrue(jp.right_year('生産年月：2026年06月～'))
        self.assertTrue(jp.right_year('© TOYOTA MOTOR CORPORATION'))  # Japanese pages rarely state a model year
        self.assertFalse(Collector(Run(1, REQUEST)).right_year('2025 Camry'))

    def test_grade_variants_and_powertrain_in_labels(self):
        from services.interpretation.interpret import powertrain_of
        self.assertEqual(powertrain_of('プラグインハイブリッド車', 'JP'), 'PHEV')
        self.assertEqual(powertrain_of('ハイブリッド車、ガソリン車', 'JP'), 'UNKNOWN')  # two powertrains
        jp = Collector(Run(1, dict(REQUEST, brand='TOYOTA', model='ALPHARD', market='JP')))
        key = jp.add_config('Z（プラグインハイブリッド車）', '', 'UNKNOWN')
        self.assertEqual((key[0], jp.configs[key]['pt']), ('z', 'PHEV'))
        de = Collector(Run(1, dict(REQUEST, brand='VOLKSWAGEN', model='MULTIVAN', market='DE')))
        key = de.add_config('Life mit langem Überhang', '', 'UNKNOWN')
        self.assertEqual((key[0], de.configs[key]['configuration']), ('life', 'mit langem Überhang'))

    def test_wrong_lang_on_an_official_page_is_ignored(self):
        from services.agent.browsing import Pages
        pages = Pages({}, ['toyota.com'], 'US')
        sid, new = pages.add({'url': 'https://www.toyota.com/camry/', 'kind': 'official', 'lang': 'en-GB', 'grids': [], 'text': 'x'})
        self.assertTrue(new)
        sid, new = pages.add({'url': 'https://www.whatcar.com/camry', 'kind': 'web', 'lang': 'en-GB', 'grids': [], 'text': 'x'})
        self.assertFalse(new)

    def test_language_draft_is_checked_against_known_codes(self):
        import json
        from scripts import draft_language
        locales = json.loads(draft_language.LOCALES.read_text(encoding='utf-8'))
        draft = {'powertrain': {'BEV': ['Elektro']}, 'drives': {'AWD': ['Allrad']}, 'field_words': {'avs': ['belüft']}}
        draft_language.check(draft, locales)  # known codes pass
        with self.assertRaises(SystemExit):
            draft_language.check(dict(draft, drives={'XWD': ['?']}), locales)
        self.assertIn('German', draft_language.prompt(locales, 'de', 'German'))


class SavedValueTests(unittest.TestCase):
    def test_wrong_saved_value_is_dropped_and_good_one_kept(self):
        from services.agent.seat_pipeline import drop_invalid
        row = {'fr_avs': 'O', 'fr_heat': 'O', 'verbatim_citations': {'fr_avs': '前排座椅自适应腰托'},
               'provenance': {'fr_avs': {'status': 'official', 'value': 'O', 'quote': '前排座椅自适应腰托'},
                              'fr_heat': {'status': 'official', 'value': 'O', 'quote': '前排座椅加热'}}}
        drop_invalid(row, 'CN')
        self.assertEqual((row['fr_avs'], 'fr_avs' in row['provenance'], row['verbatim_citations']), ('ERR', False, {}))
        self.assertEqual(row['fr_heat'], 'O')
        self.assertFalse(valid_value('rr_remote_raise', 'PWR', '三排座椅电动折叠', 'CN'))


class ThirdPartyTableTests(unittest.IsolatedAsyncioTestCase):
    async def test_columns_match_official_trims_and_fill_gaps_only(self):
        from unittest.mock import AsyncMock
        from schemas.evidence import Column, PageIdentity
        c = Collector(Run(1, dict(REQUEST, brand='ZEEKR', model='009', market='CN')))
        c.run.save = AsyncMock()
        key = c.add_config('七座 Ultra版', '', 'BEV')
        c.sources['s1'] = {'url': 'https://www.zeekrlife.com/zh-cn/config', 'kind': 'official', 'retrieved_at': ''}
        c.add_evidence(key, 'fr_heat', value='O', availability='standard', package=None, quote='前排座椅加热',
                       applicability_quote='七座 Ultra版: ●', source_id='s1', official=True)
        grid = {'section': '', 'header': [], 'columns': 2, 'context': '2026款 七座Ultra | 2024款 七座过道',
                'rows': [{'label': '前排座椅加热/通风', 'cells': ['●', '●']}]}
        c.sources['s2'] = {'url': 'https://car.autohome.com.cn/config/series/6846.html', 'kind': 'web', 'title': '',
                           'text': '', 'grids': [grid], 'retrieved_at': ''}
        identity = PageIdentity(columns=[Column(trim='七座 Ultra版', quote='2026款 七座Ultra'), Column(trim='', quote='')])
        meaning = {'package': None, 'values': {'fr_heat': 'O', 'fr_avs': 'O'}}
        with patch('services.agent.seat_pipeline.identify_columns', AsyncMock(return_value=identity)), \
                patch('services.agent.seat_pipeline.interpret_rows', AsyncMock(return_value={'r1': meaning})):
            await c.read_tables(official=False)
        self.assertEqual(list(c.configs), [key])  # no trims added
        self.assertEqual(key not in c.table_keys, True)  # another site's table never proves absence
        self.assertEqual([i['official'] for i in c.evidence[key]['fr_heat']], [True])  # official value left alone
        self.assertEqual([i['official'] for i in c.evidence[key]['fr_avs']], [False])  # the gap is filled

    async def test_lineup_powertrain_from_another_site_only_while_unknown(self):
        from unittest.mock import AsyncMock
        from schemas.evidence import Facts
        for known, expected in ((False, 'BEV'), (True, 'ICE')):
            c = Collector(Run(1, REQUEST))
            a, b = c.add_config('LE', '', 'ICE' if known else 'UNKNOWN'), c.add_config('SE', '', 'UNKNOWN')
            c.sources['s1'] = {'url': 'https://example.com', 'kind': 'web', 'title': '', 'text': '2026 electric', 'grids': [], 'retrieved_at': ''}
            fact = {'field': 'pt', 'value': 'BEV', 'availability': 'standard', 'package': None, 'quote': 'electric',
                    'trims': ['ALL'], 'source_id': 's1'}
            with patch('services.agent.seat_pipeline.extract_facts', AsyncMock(return_value=Facts.model_validate({'facts': [fact]}).facts)):
                await c.apply_facts({'s1': {**c.sources['s1'], 'excerpt': ''}}, ['pt'])
            self.assertEqual(c.configs[a]['pt'], expected)


class LanguageTests(unittest.TestCase):
    def test_trim_key_keeps_any_script_and_ascii_is_unchanged(self):
        self.assertEqual(trim_key('SX-Prestige'), 'sx prestige')
        self.assertEqual(trim_key('Limited Platinum®'), 'limited platinum')
        self.assertEqual(trim_key('Ultra 版'), 'ultra 版')
        self.assertNotEqual(trim_key('旗舰版'), trim_key('豪华版'))

    def test_chinese_seat_rows_cells_and_drives(self):
        self.assertTrue(is_seat_row('主驾驶座椅电动调节', 'CN'))
        self.assertTrue(is_seat_row('第二排座椅按摩', 'CN'))
        self.assertFalse(is_seat_row('方向盘加热', 'CN'))
        self.assertFalse(is_seat_row('安全带未系提示', 'CN'))
        self.assertEqual(cell_status('标配', 'CN'), 'standard')
        self.assertEqual(cell_status('标配'), 'value')  # a US run never uses Chinese words
        self.assertEqual(cell_status('选配¥8000', 'CN'), 'optional')
        self.assertEqual(cell_status('无', 'CN'), 'not_available')
        self.assertEqual(short_drive('双电机四驱', 'CN'), 'AWD')

    def test_chinese_powertrain_and_excerpt(self):
        identity = MagicMock(powertrain='BEV', powertrain_quote='纯电动 MPV')
        self.assertTrue(powertrain_supported(identity, ['2026款 纯电动 MPV'], 'CN'))
        self.assertIn('2026款', seat_text('2026款 极氪009\n无关内容\n其他', market='CN'))

    def test_english_excerpt_unchanged(self):
        text = 'Overview\n2026 Camry\nPrice from $28,400\nCargo volume 15 cu ft\nUSB ports'
        self.assertEqual(seat_text(text), 'Overview\n2026 Camry\nPrice from $28,400\nCargo volume 15 cu ft')


class MarketTests(unittest.TestCase):
    def test_request_normalizes_names_and_checks_market(self):
        request = CollectionRequest(brand=' Zeekr ', model='009', market='cn')
        self.assertEqual((request.brand, request.model, request.market), ('ZEEKR', '009', 'CN'))
        self.assertEqual(CollectionRequest(model='Camry').model, 'CAMRY')
        with self.assertRaises(ValidationError):
            CollectionRequest(market='XX')

    def test_market_comes_from_the_site_and_must_agree_with_it(self):
        jp = 'https://toyota.jp/alphard/'
        self.assertEqual(CollectionRequest(site_url=jp).market, 'JP')
        self.assertEqual(CollectionRequest(site_url='https://www.toyota.com/camry/').market, 'US')
        self.assertEqual(CollectionRequest(site_url='https://www.toyota.com/camry/', market='jp').market, 'JP')
        with self.assertRaises(ValidationError):
            CollectionRequest(site_url=jp, market='US')  # run 279: a Japanese site read as US lost every field

    def test_pages_of_another_market_are_not_kept(self):
        from services.agent.browsing import Pages, other_market
        self.assertTrue(other_market('https://www.zeekrlife.com/en-au/models/009/', 'CN'))
        self.assertFalse(other_market('https://www.zeekrlife.com/zh-cn/models/009', 'CN'))
        self.assertFalse(other_market('https://www.toyota.com/camry/features/', 'US'))
        self.assertFalse(other_market('https://www.kia.com/us/en/carnival', 'US'))
        pages = Pages({}, ['zeekrlife.com'], 'CN')
        page = {'url': 'https://www.zeekrlife.com/en-au/models/009/', 'kind': 'official', 'grids': [], 'text': 'x'}
        self.assertEqual(pages.add(page), (None, False))

    def test_accept_language(self):
        self.assertEqual(accept_language('US'), 'en-US,en;q=0.9')
        self.assertEqual(accept_language('CN'), 'zh-CN,zh;q=0.9,en;q=0.8')

    def test_us_vehicle_name_unchanged_and_market_rows(self):
        self.assertEqual(Run(1, REQUEST).vehicle, '2026 Toyota Camry')
        run = Run(1, dict(REQUEST, brand='ZEEKR', model='009', market='CN'))
        self.assertEqual((run.vehicle, run.currency), ('2026 ZEEKR 009 (CN market)', 'CNY'))
        c = Collector(run)
        key = c.add_config('Ultra 版', '', 'BEV')
        row = c.settle(key, False)
        self.assertEqual((row['market'], row['msrp_currency']), ('CN', 'USD'))  # prices are converted; the CNY price stays in provenance

    def test_failed_search_is_not_remembered_as_empty(self):
        import asyncio
        from unittest.mock import AsyncMock
        c = Collector(Run(1, REQUEST))
        c.run.phase = AsyncMock()
        with patch('services.agent.seat_pipeline.web_search.find_official_urls', AsyncMock(return_value=None)):
            asyncio.run(c.search_official_pages({'missing_configurations': []}))
        self.assertNotIn('official_search', c.run.data)

    def test_field_coverage(self):
        c = Collector(Run(1, REQUEST))
        key = c.add_config('LE', 'FWD', 'ICE')
        self.assertEqual(c.update_coverage()['field_coverage'], 0.0)
        c.add_evidence(key, 'fr_heat', value='O', availability='standard', package=None, quote='Heated front seats',
                       applicability_quote='LE: standard', source_id='s1', official=True)
        c.sources['s1'] = {'url': 'https://www.toyota.com', 'retrieved_at': ''}
        self.assertGreater(c.update_coverage()['field_coverage'], 0.0)


if __name__ == '__main__':
    unittest.main()
