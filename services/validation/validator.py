"""Deterministic URL and quote checks used before any LLM answer is accepted."""
import ipaddress
import re
from urllib.parse import urlparse

from services.interpretation.locales import MULTIPLIERS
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


def official(url, domains):
    host = (urlparse(url).hostname or '').lower()
    return any(host == d or host.endswith('.' + d) for d in domains)


def contains_quote(quote, text):
    return bool(quote.strip()) and ' '.join(quote.split()).casefold() in ' '.join(text.split()).casefold()


NUMBER = re.compile(r'(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(' + '|'.join(map(re.escape, MULTIPLIERS)) + ')?'
                    if MULTIPLIERS else r'(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)()')


def numbers(text):
    """Numbers stated in a text, with unit words applied: "¥439,800" -> 439800, "43.98万" -> 439800."""
    return [round(float(m.group(1).replace(',', '')) * MULTIPLIERS.get(m.group(2), 1), 2) for m in NUMBER.finditer(str(text))]


def valid_value(field, value, quote):
    """A value is kept only if it is well-formed for its field and, for numbers, stated in its quote
    (an MSRP of 60400 read from "604km range" is rejected)."""
    value = str(value).strip()
    if value.upper() == NA:
        return True
    if field in NUMERIC:
        stated = numbers(value)
        return bool(stated) and stated[0] in numbers(quote)
    if field in CLOSED:
        return value.upper() in ADJUSTMENT_CODES
    if field in COUNTS:
        return value.isdigit()
    return True
