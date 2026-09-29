"""Deterministic URL and quote checks used before any LLM answer is accepted."""
import ipaddress
from urllib.parse import urlparse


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
