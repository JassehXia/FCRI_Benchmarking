import unittest
from unittest.mock import MagicMock, patch

import httpx
from openai import APIConnectionError
from pydantic import ValidationError

from schemas.agent import CollectionRequest
from services.agent.seat_pipeline import Collector, Run, short_drive, trim_key
from services.interpretation.interpret import powertrain_supported
from services.interpretation.locales import accept_language
from services.llm.client import create
from services.scraping.page_capture import cell_status, is_seat_row, seat_text
from services.validation.validator import numbers, valid_value
from tests.test_seat_pipeline import REQUEST


class RetryTests(unittest.TestCase):
    def test_dropped_connection_is_retried_once(self):
        client = MagicMock()
        dropped = APIConnectionError(request=httpx.Request('POST', 'https://gateway'))
        client.chat.completions.create.side_effect = [dropped, 'response']
        with patch('services.llm.tracker.reserve_call') as reserve, patch('services.llm.client.time.sleep'):
            self.assertEqual(create(client, model='m'), 'response')
        self.assertEqual(reserve.call_count, 2)  # both attempts count against the ceiling

    def test_second_failure_is_raised(self):
        client = MagicMock()
        client.chat.completions.create.side_effect = APIConnectionError(request=httpx.Request('POST', 'https://gateway'))
        with patch('services.llm.tracker.reserve_call'), patch('services.llm.client.time.sleep'):
            with self.assertRaises(APIConnectionError):
                create(client, model='m')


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


class LanguageTests(unittest.TestCase):
    def test_trim_key_keeps_any_script_and_ascii_is_unchanged(self):
        self.assertEqual(trim_key('SX-Prestige'), 'sx prestige')
        self.assertEqual(trim_key('Limited Platinum®'), 'limited platinum')
        self.assertEqual(trim_key('Ultra 版'), 'ultra 版')
        self.assertNotEqual(trim_key('旗舰版'), trim_key('豪华版'))

    def test_chinese_seat_rows_cells_and_drives(self):
        self.assertTrue(is_seat_row('主驾驶座椅电动调节'))
        self.assertTrue(is_seat_row('第二排座椅按摩'))
        self.assertFalse(is_seat_row('方向盘加热'))
        self.assertFalse(is_seat_row('安全带未系提示'))
        self.assertEqual(cell_status('标配'), 'standard')
        self.assertEqual(cell_status('选配¥8000'), 'optional')
        self.assertEqual(cell_status('无'), 'not_available')
        self.assertEqual(short_drive('双电机四驱'), 'AWD')

    def test_chinese_powertrain_and_excerpt(self):
        identity = MagicMock(powertrain='BEV', powertrain_quote='纯电动 MPV')
        self.assertTrue(powertrain_supported(identity, ['2026款 纯电动 MPV']))
        self.assertIn('2026款', seat_text('2026款 极氪009\n无关内容\n其他'))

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
        self.assertEqual((row['market'], row['msrp_currency']), ('CN', 'CNY'))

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
