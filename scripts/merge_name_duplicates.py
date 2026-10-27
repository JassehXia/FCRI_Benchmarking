"""One-off: give every fcri_features row its uppercase model name, merging rows that differ only by capitalisation
("Pacifica" beside "PACIFICA"). Values are merged with the pipeline's own rule (reuse.fill_gaps: the kept row gains
the supported values it lacks; official values replace third-party ones).

    python -m scripts.merge_name_duplicates            # dry run: prints what would change
    python -m scripts.merge_name_duplicates --apply    # writes the changes
"""
import argparse
from collections import defaultdict

from db import supabase
from services.agent.reuse import fill_gaps, supported
from services.interpretation.seat_fields import FIELDS


def plan(rows):
    """[(kept row, rows merged into it and deleted)] for every group that needs a change."""
    groups = defaultdict(list)
    for row in rows:
        groups[(row['maker'], row['model'].upper(), row['my'], row['trim'], row['pt'], row.get('market', 'US'))].append(row)
    changes = []
    for group in groups.values():
        if all(r['model'] == r['model'].upper() for r in group):
            continue
        # Keep the row already named in uppercase, else the best documented one.
        group.sort(key=lambda r: (r['model'] != r['model'].upper(), -sum(supported(r, f) for f in FIELDS)))
        kept, merged = group[0], group[1:]
        for other in merged:
            fill_gaps(kept, other)
        kept['model'] = kept['model'].upper()
        changes.append((kept, merged))
    return changes


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true', help='Write the changes (default: dry run)')
    args = parser.parse_args()
    rows = supabase.table('fcri_features').select('*').limit(10000).execute().data
    changes = plan(rows)
    for kept, merged in changes:
        print(f"{kept['maker']} {kept['model']} {kept['my']} {kept['trim']} ({kept['pt']}): keep row {kept['id']}"
              + (f", merge and delete {[r['id'] for r in merged]}" if merged else ', rename only'))
    print(f'{len(changes)} row(s) to update, {sum(len(m) for _, m in changes)} to delete.')
    if not args.apply:
        print('Dry run only. Add --apply to write.')
        return
    for kept, merged in changes:
        # Update before deleting, so a failed write loses nothing. No collision: the kept row is the uppercase one
        # whenever one exists, and the merged rows are not uppercase.
        update = {k: kept.get(k) for k in ['model', 'provenance', 'verbatim_citations', *FIELDS]}
        supabase.table('fcri_features').update(update).eq('id', kept['id']).execute()
        for other in merged:
            supabase.table('fcri_features').delete().eq('id', other['id']).execute()
    print('Applied.')


if __name__ == '__main__':
    main()
