import unittest
from unittest import mock

from services.agent.seat_pipeline import Collector
from services.interpretation import currency
from services.interpretation.currency import detect_currency, parse_amount, to_usd

RATES = ({'JPY': 0.0067, 'CNY': 0.14, 'EUR': 1.08, 'KRW': 0.00073, 'CAD': 0.72}, '2026-11-03', 'live')


class CurrencyTest(unittest.TestCase):
    def test_detects_currency_from_text_and_page(self):
        self.assertEqual(detect_currency('10,699,700円（税込）', 'https://toyota.jp/alphard/'), 'JPY')
        self.assertEqual(detect_currency('¥459,800', 'https://www.zeekrlife.com/zh-cn/config'), 'CNY')   # yen sign on a Chinese page
        self.assertEqual(detect_currency('¥4,500,000', 'https://toyota.jp/'), 'JPY')
        self.assertEqual(detect_currency('45.990 €', ''), 'EUR')
        self.assertEqual(detect_currency('$52,000', 'https://www.honda.ca/en/pilot'), 'CAD')
        self.assertEqual(detect_currency('$38,500', 'https://automobiles.honda.com/pilot'), 'USD')
        self.assertEqual(detect_currency('38500', 'https://www.toyota.de/'), 'EUR')
        self.assertEqual(detect_currency('Try the $38,500 trim', ''), 'USD')                          # "try" is not a currency

    def test_parses_separators_and_units(self):
        self.assertEqual(parse_amount('10,699,700円'), 10_699_700)
        self.assertEqual(parse_amount('45.990 €'), 45_990)
        self.assertEqual(parse_amount('45.990,50 €'), 45_990.5)
        self.assertEqual(parse_amount('45.98万元'), 459_800)
        self.assertEqual(parse_amount('$38,500'), 38_500)
        self.assertIsNone(parse_amount('Contact dealer'))

    @mock.patch.object(currency, 'usd_rates', return_value=RATES)
    def test_converts_to_usd_with_details(self, _):
        usd, details = to_usd('10,699,700円', 'https://toyota.jp/alphard/')
        self.assertEqual(usd, round(10_699_700 * 0.0067))
        self.assertEqual(details['currency'], 'JPY')
        self.assertEqual(details['original_price'], '10,699,700円')
        self.assertEqual(to_usd('$38,500', 'https://automobiles.honda.com'), (38_500, {}))

    @mock.patch.object(currency, 'usd_rates', return_value=RATES)
    def test_pipeline_msrp(self, _):
        proof = {'quote': 'Executive Lounge 10,699,700円（税込）', 'source_url': 'https://toyota.jp/alphard/'}
        self.assertEqual(Collector.msrp_usd('10699700', proof), round(10_699_700 * 0.0067))
        self.assertEqual(proof['currency'], 'JPY')
        # Already converted on an earlier run: kept as is
        self.assertEqual(Collector.msrp_usd(71688.0, proof), 71688.0)
        # Still implausible after conversion: left empty with a reason
        odd = {'quote': '$99,999,999', 'source_url': ''}
        self.assertIsNone(Collector.msrp_usd('$99,999,999', odd))
        self.assertEqual(odd['na_reason'], 'implausible_price_after_conversion')


if __name__ == '__main__':
    unittest.main()
