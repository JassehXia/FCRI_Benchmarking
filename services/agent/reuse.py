"""Scoped, bounded reuse of collection captures. No network/model work here."""
import copy
import hashlib
import json

from services.interpretation.seat_fields import ERR, NA

CACHE_VERSION = 1


def same_scope(old, request):
    # Older runs saved brand and model as typed ("Camry"); requests are uppercase now.
    return (all(str(old.get(k, '')).casefold() == str(request.get(k, '')).casefold() for k in ('brand', 'model'))
            and all(old.get(k) == request.get(k) for k in ('market', 'years', 'site_url', 'official_domains')))


def payload(row):
    data = row.get('raw_text_payload') or {}
    return json.loads(data) if isinstance(data, str) else data


def cache_content(data):
    """Ignore capture timestamps (and the page language, recorded later than most saved readings), while retaining
    content and source identifiers."""
    if isinstance(data, dict):
        return {k: cache_content(v) for k, v in data.items() if k not in ('retrieved_at', 'lang')}
    if isinstance(data, (list, tuple)):
        return [cache_content(v) for v in data]
    return data


def cache_key(kind, data):
    encoded = json.dumps([CACHE_VERSION, kind, cache_content(data)], sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(encoded.encode()).hexdigest()


def supported(row, field):
    proof = (row.get('provenance') or {}).get(field) or {}
    if proof.get('status') in ('conflict', 'not_found'):
        return False
    if proof.get('na_reason') == 'not listed in the official feature comparison':
        return False  # absence from a partial table is not evidence of absence
    if row.get(field) == NA or row.get(field) is None:
        return proof.get('status') in ('not_applicable', 'not_listed') or proof.get('na_reason') == 'explicitly_unavailable'
    return row.get(field) not in ('', None, ERR) and bool(proof.get('quote') or
        (row.get('verbatim_citations') or {}).get(field))


def outranks(previous, field, proof):
    """An earlier supported value stands, unless it came from a third party and official evidence now exists.
    An NA inferred from absence (not_listed) never stands on its own: each run infers it again from its own tables,
    so a wrong inference (a trim merely mentioned in official text, run 287) does not outlive its cause."""
    earlier = ((previous.get('provenance') or {}).get(field) or {}).get('status')
    new = (proof or {}).get('status')
    if earlier == 'not_listed':
        return False
    return supported(previous, field) and not (earlier == 'third_party' and new == 'official')


def preserve(row, previous):
    for field in previous.get('provenance') or {}:
        if outranks(previous, field, (row.get('provenance') or {}).get(field)):
            row[field] = previous.get(field)
            row.setdefault('provenance', {})[field] = copy.deepcopy(previous['provenance'][field])
            quote = (previous.get('verbatim_citations') or {}).get(field)
            if quote:
                row.setdefault('verbatim_citations', {})[field] = quote
    return row


def fill_gaps(row, other):
    """Copies values `row` lacks from `other` (the same trim saved earlier, e.g. before its powertrain was known).
    An official value in `other` also replaces a third-party one in `row`."""
    for field, proof in (other.get('provenance') or {}).items():
        if supported(other, field) and proof.get('status') != 'not_listed' and not outranks(row, field, proof):
            row[field] = other.get(field)
            row.setdefault('provenance', {})[field] = copy.deepcopy(proof)
            quote = (other.get('verbatim_citations') or {}).get(field)
            if quote:
                row.setdefault('verbatim_citations', {})[field] = quote
    return row
