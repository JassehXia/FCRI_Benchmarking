"""Markets and languages from config/locales.json. Data only: a new market or language is a config entry, not code.
English words stay in the code's own patterns; other languages' words are added to them, which leaves English pages unchanged."""
import json
import re
from pathlib import Path

LOCALES = json.loads((Path(__file__).resolve().parents[2] / 'config/locales.json').read_text(encoding='utf-8'))
MARKETS, LANGUAGES = LOCALES['markets'], LOCALES['languages']
MULTIPLIERS = {word: factor for lang in LANGUAGES.values() for word, factor in lang.get('number_multipliers', {}).items()}


def words(kind, languages=None):
    """The words of one kind, e.g. 'seat_terms', of the given languages (default: every configured language)."""
    return [w for code, lang in LANGUAGES.items() if languages is None or code in languages for w in lang.get(kind, [])]


def words_by_code(kind, languages=None):
    """{code: [words]} across languages, e.g. kind 'drives' -> {'AWD': ['四驱', ...]}."""
    grouped = {}
    for code_, lang in LANGUAGES.items():
        if languages is None or code_ in languages:
            for code, ws in lang.get(kind, {}).items():
                grouped.setdefault(code, []).extend(ws)
    return grouped


def market_languages(market):
    return MARKETS.get(market, MARKETS['US'])['languages']


def market_of_url(url):
    """The market whose country domain the site uses (toyota.jp -> JP), or None for .com and other global domains."""
    from urllib.parse import urlparse
    tld = (urlparse(url or '').hostname or '').rsplit('.', 1)[-1].lower()
    return next((code for code, market in MARKETS.items() if tld in market.get('tlds', [])), None)


def extend(pattern, ws):
    """A regex source with the given words added as escaped alternatives."""
    return f'{pattern}|{"|".join(map(re.escape, ws))}' if ws else pattern


def accept_language(market):
    """e.g. CN with languages zh, en -> 'zh-CN,zh;q=0.9,en;q=0.8'; US -> 'en-US,en;q=0.9'."""
    first, *rest = MARKETS[market]['languages']
    return ','.join([f'{first}-{market}', f'{first};q=0.9'] + [f'{lang};q={0.8 - 0.1 * i:.1f}' for i, lang in enumerate(rest)])


def language_names(market):
    return [LANGUAGES[lang]['name'] for lang in MARKETS[market]['languages']]
