"""Prices in any currency, converted to USD.

Foreign pages state prices in their own currency ("10,699,700円", "¥459,800" on a Chinese site, "45.990 €",
"45.98万元"). The currency comes from the price text (symbol or code) and, when that is ambiguous or missing,
from the page's address (toyota.jp, /zh-cn/). Exchange rates are fetched once a day; if that fails, the
built-in rates below are used and the provenance says so.
"""
import json
import re
import time
import urllib.request
from datetime import date
from urllib.parse import urlparse

# USD per one unit of each currency, used only when live rates cannot be fetched. Approximate.
FALLBACK_USD_PER_UNIT = {
    'USD': 1.0, 'CAD': 0.72, 'MXN': 0.055, 'BRL': 0.18, 'EUR': 1.08, 'GBP': 1.27, 'CHF': 1.13, 'SEK': 0.095,
    'NOK': 0.093, 'DKK': 0.145, 'PLN': 0.25, 'TRY': 0.029, 'JPY': 0.0067, 'CNY': 0.14, 'KRW': 0.00073,
    'TWD': 0.031, 'HKD': 0.128, 'SGD': 0.74, 'THB': 0.028, 'INR': 0.012, 'AUD': 0.66, 'NZD': 0.6,
    'AED': 0.272, 'SAR': 0.267, 'ZAR': 0.055, 'MYR': 0.22, 'IDR': 0.000063, 'PHP': 0.018, 'VND': 0.00004,
}
RATES_URL = 'https://open.er-api.com/v6/latest/USD'
_cache = {'at': 0.0, 'rates': None, 'date': None}

CODES = '|'.join(FALLBACK_USD_PER_UNIT) + '|RMB'
# Unambiguous marks in the price text, checked in order (multi-character dollar signs before a bare "$").
SYMBOLS = [
    (r'円', 'JPY'), (r'元|人民币|rmb', 'CNY'), (r'₩|원', 'KRW'), (r'€', 'EUR'), (r'£', 'GBP'), (r'₹|\brs\.?\s?\d', 'INR'),
    (r'฿', 'THB'), (r'r\$', 'BRL'), (r'c\$|ca\$', 'CAD'), (r'a\$|au\$', 'AUD'), (r'nz\$', 'NZD'), (r'mx\$', 'MXN'),
    (r'hk\$', 'HKD'), (r'nt\$', 'TWD'), (r's\$', 'SGD'), (r'us\$', 'USD'), (r'zł', 'PLN'), (r'₺', 'TRY'),
]
# Page address hints: country domains and locale paths.
DOMAINS = {
    'jp': 'JPY', 'cn': 'CNY', 'kr': 'KRW', 'tw': 'TWD', 'hk': 'HKD', 'sg': 'SGD', 'th': 'THB', 'in': 'INR',
    'my': 'MYR', 'id': 'IDR', 'ph': 'PHP', 'vn': 'VND', 'au': 'AUD', 'nz': 'NZD', 'ca': 'CAD', 'mx': 'MXN',
    'br': 'BRL', 'uk': 'GBP', 'ch': 'CHF', 'se': 'SEK', 'no': 'NOK', 'dk': 'DKK', 'pl': 'PLN', 'tr': 'TRY',
    'ae': 'AED', 'sa': 'SAR', 'za': 'ZAR',
    **{eu: 'EUR' for eu in ('de', 'fr', 'it', 'es', 'nl', 'be', 'at', 'ie', 'pt', 'fi', 'gr', 'sk', 'si', 'lu', 'ee', 'lv', 'lt')},
}
LOCALE = re.compile(r'(?:^|[/_.-])(?:[a-z]{2})[-_]([a-z]{2})(?:[/_.-]|$)', re.I)


def currency_from_url(url):
    """Currency suggested by the page's address, or None (a .com site with no locale says nothing)."""
    if not url:
        return None
    parts = urlparse(url if '//' in url else f'//{url}')
    host = (parts.hostname or '').lower()
    tld = host.rsplit('.', 1)[-1] if '.' in host else ''
    if tld in DOMAINS:
        return DOMAINS[tld]
    match = LOCALE.search(parts.path or '')
    if match:
        country = match.group(1).lower()
        return DOMAINS.get('uk' if country == 'gb' else country)
    return None


def detect_currency(text, url=''):
    """ISO code of the currency a price is written in."""
    t = str(text or '')
    low = t.lower()
    # Codes count only in capitals, so words like "try" or "sar" in a quote are not read as currencies
    code = re.search(rf'\b({CODES})\b', t)
    if code:
        found = code.group(1).upper()
        return 'CNY' if found == 'RMB' else found
    for pattern, cur in SYMBOLS:
        if re.search(pattern, low):
            return cur
    from_url = currency_from_url(url)
    if re.search(r'[¥￥]', t):
        # The yen sign is used for both yen and yuan: the page (or its script) decides
        if from_url in ('JPY', 'CNY'):
            return from_url
        return 'JPY' if re.search(r'[぀-ヿ]', t) else 'CNY'
    if '$' in t:
        return from_url if from_url in ('CAD', 'AUD', 'NZD', 'MXN', 'HKD', 'TWD', 'SGD', 'BRL') else 'USD'
    return from_url or 'USD'


def parse_amount(text):
    """The first amount in the text, reading thousands and decimal separators in either style, with 万/千/k units."""
    t = str(text or '')
    match = re.search(r'\d[\d.,\s  \']*\d|\d', t)
    if not match:
        return None
    raw = re.sub(r'[\s  \']', '', match.group(0))
    if ',' in raw and '.' in raw:
        decimal = ',' if raw.rfind(',') > raw.rfind('.') else '.'
        raw = raw.replace('.' if decimal == ',' else ',', '').replace(',', '.')
    elif ',' in raw:
        raw = raw.replace(',', '') if re.fullmatch(r'\d{1,3}(,\d{3})+', raw) else raw.replace(',', '.')
    elif '.' in raw and re.fullmatch(r'\d{1,3}(\.\d{3})+', raw):
        raw = raw.replace('.', '')
    try:
        amount = float(raw)
    except ValueError:
        return None
    after = t[match.end():match.end() + 3].strip().lower()
    if after.startswith('万'):
        amount *= 10_000
    elif after.startswith('千'):
        amount *= 1_000
    elif after.startswith('lakh'):
        amount *= 100_000
    elif re.match(r'k\b', after):
        amount *= 1_000
    return round(amount, 2)


def usd_rates():
    """USD per unit for every currency, live (cached a day) or the fallback table. Returns (rates, date, source)."""
    if _cache['rates'] and time.time() - _cache['at'] < 86_400:
        return _cache['rates'], _cache['date'], 'live'
    try:
        with urllib.request.urlopen(RATES_URL, timeout=8) as response:
            data = json.load(response)
        per_usd = data['rates']
        rates = {code: 1 / value for code, value in per_usd.items() if value}
        _cache.update(at=time.time(), rates=rates, date=str(data.get('time_last_update_utc', ''))[:16] or str(date.today()))
        return rates, _cache['date'], 'live'
    except Exception:
        return FALLBACK_USD_PER_UNIT, 'built-in', 'fallback'


def to_usd(price_text, url='', context=''):
    """(USD amount or None, details for provenance). `context` (the quote) helps find the currency."""
    amount = parse_amount(price_text)
    if amount is None:
        amount = parse_amount(context)
    if amount is None:
        return None, {}
    currency = detect_currency(f'{price_text} {context}', url)
    if currency == 'USD':
        return round(amount, 2), {}
    rates, rate_date, source = usd_rates()
    rate = rates.get(currency) or FALLBACK_USD_PER_UNIT.get(currency)
    if not rate:
        return None, {'original_price': str(price_text), 'currency': currency, 'conversion': 'no_rate'}
    return round(amount * rate), {
        'original_price': str(price_text or context), 'currency': currency, 'usd_per_unit': round(rate, 6),
        'rate_date': rate_date, 'rate_source': source,
    }
