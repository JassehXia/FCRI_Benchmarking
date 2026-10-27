"""Markets and languages from config/locales.json. Data only: a new market or language is a config entry, not code.
English words stay in the code's own patterns; other languages' words are added to them, which leaves English pages unchanged."""
import json
import re
from pathlib import Path

LOCALES = json.loads((Path(__file__).resolve().parents[2] / 'config/locales.json').read_text(encoding='utf-8'))
MARKETS, LANGUAGES = LOCALES['markets'], LOCALES['languages']
MULTIPLIERS = {word: factor for lang in LANGUAGES.values() for word, factor in lang.get('number_multipliers', {}).items()}


def words(kind):
    """Every configured language's words of one kind, e.g. 'seat_terms'."""
    return [w for lang in LANGUAGES.values() for w in lang.get(kind, [])]


def words_by_code(kind):
    """{code: [words]} across languages, e.g. kind 'drives' -> {'AWD': ['四驱', ...]}."""
    grouped = {}
    for lang in LANGUAGES.values():
        for code, ws in lang.get(kind, {}).items():
            grouped.setdefault(code, []).extend(ws)
    return grouped


def extend(pattern, ws):
    """A regex source with the given words added as escaped alternatives."""
    return f'{pattern}|{"|".join(map(re.escape, ws))}' if ws else pattern


def accept_language(market):
    """e.g. CN with languages zh, en -> 'zh-CN,zh;q=0.9,en;q=0.8'; US -> 'en-US,en;q=0.9'."""
    first, *rest = MARKETS[market]['languages']
    return ','.join([f'{first}-{market}', f'{first};q=0.9'] + [f'{lang};q={0.8 - 0.1 * i:.1f}' for i, lang in enumerate(rest)])


def language_names(market):
    return [LANGUAGES[lang]['name'] for lang in MARKETS[market]['languages']]
