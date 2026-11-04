"""Converts MSRPs stored in a foreign currency (from runs before the scraper converted prices) to USD.

Each price's currency is read from its saved quote and source page, as the scraper now does. Prices that are
implausible even after conversion are cleared, with the reason in provenance.

    python -m scripts.fix_foreign_msrp           # preview only
    python -m scripts.fix_foreign_msrp --apply   # write the changes
"""
import argparse

from db import supabase
from services.agent.seat_pipeline import Collector
from services.interpretation.currency import detect_currency


def all_rows():
    rows, offset = [], 0
    while True:
        page = supabase.table('fcri_features').select('id,maker,model,my,trim,msrp,provenance').range(offset, offset + 999).execute().data
        rows += page
        offset += 1000
        if len(page) < 1000:
            return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--apply', action='store_true', help='write the converted prices (default: preview only)')
    args = parser.parse_args()
    changed = 0
    for row in all_rows():
        provenance = row.get('provenance') or {}
        proof = dict(provenance.get('msrp') or {})
        if not row.get('msrp') or proof.get('usd_per_unit'):
            continue
        if detect_currency(proof.get('quote', ''), proof.get('source_url', '')) == 'USD' and Collector.msrp_usd(row['msrp'], dict(proof)) == row['msrp']:
            continue
        usd = Collector.msrp_usd(row['msrp'], proof)
        changed += 1
        after = 'cleared (implausible)' if usd is None else f'{usd:,.0f} USD ({proof.get("currency")})'
        print(f"{row['maker']} {row['model']} {row['my']} {row['trim']}: {row['msrp']:,.0f} -> {after}")
        if args.apply:
            supabase.table('fcri_features').update({'msrp': usd, 'provenance': {**provenance, 'msrp': proof}}).eq('id', row['id']).execute()
    print(f"{changed} price(s) {'updated' if args.apply else 'would change; run with --apply to write them'}.")


if __name__ == '__main__':
    main()
