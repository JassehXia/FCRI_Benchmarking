"""Deterministic URL and quote checks used before any LLM answer is accepted."""
import ipaddress
import re
import socket
from functools import lru_cache
from urllib.parse import urlparse

from services.interpretation.locales import MARKETS, MULTIPLIERS, market_languages, words_by_code
from services.interpretation.seat_fields import ADJUSTMENT_CODES, CLOSED, COUNTS, NA, NUMERIC


def public_url(url):
    parsed = urlparse(url)
    host = parsed.hostname or ''
    if parsed.scheme not in ('http', 'https') or not host or parsed.username or parsed.password:
        return False
    if host == 'localhost' or host.endswith(('.local', '.internal')) or '.' not in host:
        return False
    try:
        return ipaddress.ip_address(host).is_global
    except ValueError:
        return True


def resolves_public(url):
    """public_url, and the host resolves only to public addresses: for addresses a user supplies, which the server's
    browser then opens (a name like 127.0.0.1.nip.io passes public_url but points inside).
    shortcut: a public page that redirects to an internal address is still followed; block in the browser if needed."""
    if not public_url(url):
        return False
    try:
        infos = socket.getaddrinfo(urlparse(url).hostname, None)
    except (socket.gaierror, UnicodeError):
        return False
    return all(ipaddress.ip_address(info[4][0].split('%')[0]).is_global for info in infos)


def official(url, domains):
    host = (urlparse(url).hostname or '').lower()
    return any(host == d or host.endswith('.' + d) for d in domains)


def contains_quote(quote, text):
    return bool(quote.strip()) and ' '.join(quote.split()).casefold() in ' '.join(text.split()).casefold()


UNITS = '(' + '|'.join(map(re.escape, MULTIPLIERS)) + ')?' if MULTIPLIERS else '()'
# Thousands groups and decimals per market convention: "45,990.50" (US, CN, JP) or "45.990,50" / "45 990,50" (DE).
NUMBER = {'.': re.compile(r'(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*' + UNITS),
          ',': re.compile(r'(\d{1,3}(?:[.\s  ]\d{3})+(?:,\d+)?|\d+(?:,\d+)?)\s*' + UNITS)}


@lru_cache(maxsize=None)
def field_words(market='US'):
    """field suffix (heat, avs, lumbar, ...) -> words in English and the market's own languages."""
    return words_by_code('field_words', ['en', *market_languages(market)])


def numbers(text, market='US'):
    """Numbers stated in a text, with unit words applied: "¥439,800" -> 439800, "43.98万" -> 439800,
    and in a decimal-comma market "45.990 €" -> 45990."""
    decimal = MARKETS.get(market, {}).get('decimal', '.')
    found = []
    for m in NUMBER[decimal].finditer(str(text)):
        digits = m.group(1).replace(',', '') if decimal == '.' else re.sub(r'[.\s  ]', '', m.group(1)).replace(',', '.')
        found.append(round(float(digits) * MULTIPLIERS.get(m.group(2), 1), 2))
    return found


def valid_value(field, value, quote, market='US'):
    """A value is kept only if it is well-formed for its field and, for numbers, stated in its quote
    (an MSRP of 60400 read from "604km range" is rejected). Equipment with a distinctive word needs that word in
    the quote, in any configured language (ventilation read from a lumbar-support row is rejected)."""
    value = str(value).strip()
    if value.upper() == NA:
        return True
    needed = field_words(market).get(field.split('_', 1)[-1])
    if needed and not any(w.casefold() in quote.casefold() for w in needed):
        return False
    if field in NUMERIC:
        stated = numbers(value, market)
        return bool(stated) and stated[0] in numbers(quote, market)
    if field in CLOSED:
        return value.upper() in ADJUSTMENT_CODES
    if field in COUNTS:
        return value.isdigit()
    return True
