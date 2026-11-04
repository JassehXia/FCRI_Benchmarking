"""Draft a new language's vocabulary for config/locales.json with one LLM call, for a person to review.

    python -m scripts.draft_language --language de --name German    # writes config/locales.draft.de.json
    python -m scripts.draft_language --language de --merge          # after review: copies the draft into locales.json

The reviewed Chinese entry and the English field words are the worked example of every key. Drafts are never read by
the pipeline, so nothing unreviewed changes collection results.
"""
import argparse
import json
from pathlib import Path

from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent.parent
LOCALES = ROOT / 'config' / 'locales.json'
EXAMPLE = 'zh'  # the reviewed language shown as the example


class Vocabulary(BaseModel):
    seat_terms: list[str]
    seat_objects: list[str]
    not_seat: list[str]
    safety_only: list[str]
    standard: list[str]
    optional: list[str]
    not_available: list[str]
    consent: list[str]
    powertrain: dict[str, list[str]]
    drives: dict[str, list[str]]
    field_words: dict[str, list[str]]
    number_multipliers: dict[str, float] = {}


def prompt(locales, language, name):
    example = {k: v for k, v in locales['languages'][EXAMPLE].items() if k != 'name'}
    return (
        f'Car spec pages are scanned with word lists to find seat features. Write the word lists for {name} ({language}), '
        f'matching the MEANING of each key in the {locales["languages"][EXAMPLE]["name"]} example below (do not translate '
        f'its words literally; give the words {name} manufacturer spec sheets and trim comparison tables actually use).\n'
        f'Keys: seat_terms = words on seat-related rows (seats, lumbar, headrest, massage, ventilation, heating, memory, '
        f'rows, upholstery, seating capacity, price, curb weight); seat_objects = words naming the seat itself or its parts; '
        f'not_seat = other equipment that shares those words (steering wheel, climate control, mirrors, tailgate, parking); '
        f'safety_only = seat-belt and airbag words; standard / optional / not_available = whole table-cell words for '
        f'"standard", "optional" and "not available"; consent = cookie-banner accept buttons; powertrain and drives = words '
        f'per code; field_words = per field, words a quote must contain to be about that equipment (English shown below); '
        f'number_multipliers = number words used in prices (only if the language has them, e.g. a word for 10,000).\n'
        f'Prefer short stems that match inflected forms. Use only words that are specific to the meaning.\n'
        f'Example ({EXAMPLE}): {json.dumps(example, ensure_ascii=False)}\n'
        f'English field words: {json.dumps(locales["languages"]["en"]["field_words"])}')


def check(draft, locales):
    """The draft must use the same codes as the reviewed entries."""
    example = locales['languages'][EXAMPLE]
    for key in ('powertrain', 'drives', 'field_words'):
        unknown = set(draft[key]) - set(example[key]) - set(locales['languages']['en'].get(key, {}))
        if unknown:
            raise SystemExit(f'Draft has unknown {key} codes: {sorted(unknown)}')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--language', required=True, help='Language code, e.g. de')
    parser.add_argument('--name', help='Language name, e.g. German (needed for a new draft)')
    parser.add_argument('--merge', action='store_true', help='Copy the reviewed draft into config/locales.json')
    args = parser.parse_args()
    locales = json.loads(LOCALES.read_text(encoding='utf-8'))
    draft_path = ROOT / 'config' / f'locales.draft.{args.language}.json'
    if args.merge:
        draft = json.loads(draft_path.read_text(encoding='utf-8'))
        check(draft, locales)
        locales['languages'][args.language] = {'name': locales['languages'].get(args.language, {}).get('name', args.name),
                                               **draft}
        LOCALES.write_text(json.dumps(locales, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        print(f'Merged {draft_path.name} into {LOCALES.name}.')
        return
    if not args.name:
        parser.error('--name is required for a new draft')
    from services.llm.client import extract
    draft = extract(prompt(locales, args.language, args.name), Vocabulary, timeout=120).model_dump()
    check(draft, locales)
    draft_path.write_text(json.dumps(draft, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'Draft written to {draft_path}. Review it, then run with --merge.')
    for key, value in draft.items():
        print(f'  {key}: {value}')


if __name__ == '__main__':
    main()
