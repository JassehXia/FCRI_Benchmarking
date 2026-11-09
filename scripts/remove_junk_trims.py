"""Removes fcri_features rows whose "trim" is not a trim: page titles, years or only the model name
("Pricing, Photos, Specs More", "2027 SUV", "MDX"), saved before the scraper rejected them.

Each removed row is written in full to output/junk_trims_<date>.json first.

    python -m scripts.remove_junk_trims           # preview only
    python -m scripts.remove_junk_trims --apply   # back up, then delete
"""
import argparse
import json
from datetime import date
from pathlib import Path

from db import supabase
from services.agent.seat_pipeline import junk_trim


def all_rows():
    rows, offset = [], 0
    while True:
        page = supabase.table('fcri_features').select('*').order('id').range(offset, offset + 999).execute().data
        rows += page
        offset += 1000
        if len(page) < 1000:
            return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--apply', action='store_true', help='back up and delete (default: preview only)')
    args = parser.parse_args()
    junk = [r for r in all_rows() if junk_trim(r.get('trim') or '', r.get('maker') or '', r.get('model') or '')]
    for r in junk:
        documented = sum(1 for p in (r.get('provenance') or {}).values() if p.get('status') in ('official', 'third_party', 'manual'))
        print(f"{r['id']:>6}  {r['my']} {r['maker']} {r['model']}  trim={r['trim']!r}  documented values: {documented}")
    if not args.apply:
        print(f'{len(junk)} row(s) would be removed; run with --apply to back them up and delete them.')
        return
    if not junk:
        return
    backup = Path(__file__).resolve().parents[1] / 'output' / f'junk_trims_{date.today()}.json'
    backup.parent.mkdir(exist_ok=True)
    backup.write_text(json.dumps(junk, indent=1, ensure_ascii=False, default=str), encoding='utf-8')
    supabase.table('fcri_features').delete().in_('id', [r['id'] for r in junk]).execute()
    print(f'Removed {len(junk)} row(s); backup: {backup}')


if __name__ == '__main__':
    main()
