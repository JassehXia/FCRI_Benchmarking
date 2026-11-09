"""Compare scraped rows (fcri_features) with the Excel answer key (2025_data). Reads Supabase only; no model calls.

    python -m scripts.compare_excel --class MPV --year 2026

Reports, per model: Excel trims the scraper did not produce (missing rows) and scraped trims the Excel lacks.
For matched trims: coverage (Excel has a value -> scraper found one) and agreement, both by category
(has / option / none) and exactly. Every disagreement goes to output/compare_<class>_<year>.csv with the
scraper's quote and source link, so either side can be checked.
"""
import argparse
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

from routers.features import read_table
from services.interpretation.seat_fields import ERR, FIELDS, NA, NOT_RESEARCHED, NUMERIC, OTHER

ROOT = Path(__file__).resolve().parent.parent
COMPARED = [f for f in FIELDS if f not in NOT_RESEARCHED and f not in OTHER]
DROP = re.compile(r'\[.*?\]|\b(fwd|awd|rwd|4wd|2wd|4x4|4x2|quattro|4matic|xdrive\w*|hybrid|plug-in|phev|edition)\b', re.I)


def norm_trim(trim):
    return ' '.join(DROP.sub(' ', str(trim or '')).replace('-', ' ').upper().split())


def category(value):
    text = str(value).strip().upper() if value is not None else ''
    if text in ('', ERR, 'NONE'):
        return None
    if text == NA:
        return 'none'
    return 'option' if 'OPTION' in text or text == 'OPT' else 'has'


def same_value(field, excel, scraped):
    if field in NUMERIC or field == 'positions':
        try:
            a, b = float(str(excel).split()[0]), float(str(scraped).split()[0])
            return abs(a - b) <= 0.01 * max(abs(a), 1)
        except (ValueError, IndexError):
            return False
    return ' '.join(str(excel).upper().split()) == ' '.join(str(scraped).upper().split())


def match(excel_rows, scraped_rows):
    """Pairs each scraped row with an Excel row of the same normalised trim and powertrain.
    Drivetrain variants (LE FWD, LE AWD) both pair with the Excel's single LE row."""
    by_trim = defaultdict(list)
    for row in excel_rows:
        by_trim[norm_trim(row['trim'])].append(row)
    pairs, extra, used = [], [], set()
    for row in scraped_rows:
        candidates = by_trim.get(norm_trim(row['trim']), [])
        same_pt = [c for c in candidates if c['pt'] == row['pt']]
        chosen = same_pt or (candidates if row['pt'] == 'UNKNOWN' and len(candidates) == 1 else [])
        if chosen:
            pairs.append((chosen[0], row))
            used.add(chosen[0]['id'])
        else:
            extra.append(row)
    missing = [r for r in excel_rows if r['id'] not in used]
    return pairs, missing, extra


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--class', dest='segment', help='vehicle class, e.g. MPV (default: every class)')
    parser.add_argument('--year', required=True)
    args = parser.parse_args()

    def rows(table):
        found = defaultdict(list)
        for r in read_table(table):
            # The Excel covers the US market only.
            wanted = r.get('market', 'US') == 'US' if table == 'fcri_features' else (not args.segment or r.get('class') == args.segment)
            if str(r.get('my')) == args.year and wanted:
                found[(str(r['maker']).upper(), str(r['model']).upper())].append(r)
        return found
    excel, scraped = rows('2025_data'), rows('fcri_features')
    issues = json.loads((ROOT / 'config' / 'excel_known_issues.json').read_text())
    def known_issue(r):
        return next((i for i in issues if all(str(r.get(k, '')).upper() == str(i[k]).upper() for k in ('maker', 'model', 'my', 'pt'))), None)
    excluded = [r for v in excel.values() for r in v if known_issue(r)]
    excel = {k: [r for r in v if not known_issue(r)] for k, v in excel.items()}
    scraped = {k: v for k, v in scraped.items() if k in excel or (args.segment and any(r.get('class') == args.segment for r in v))}

    totals = defaultdict(int)
    per_field = defaultdict(lambda: defaultdict(int))
    disagreements = []
    print(f'{args.segment or "All classes"} MY{args.year}: Excel vs scraped\n')
    for vehicle in sorted(set(excel) | set(scraped)):
        pairs, missing, extra = match(excel.get(vehicle, []), scraped.get(vehicle, []))
        print(f"{' '.join(vehicle):28} Excel {len(excel.get(vehicle, [])):2} trims, scraped {len(scraped.get(vehicle, [])):2}, "
              f"matched {len(pairs):2}")
        if missing:
            print(f"    missing rows: {', '.join(str(r.get('trim') or '') + ' (' + str(r.get('pt') or '') + ')' for r in missing)}")
        if extra:
            print(f"    not in Excel: {', '.join(str(r.get('trim') or '') + ' (' + str(r.get('pt') or '') + ')' for r in extra)}")
        totals['excel_rows'] += len(excel.get(vehicle, []))
        totals['missing_rows'] += len(missing)
        for xl, sc in pairs:
            for field in COMPARED:
                want, got = category(xl.get(field)), category(sc.get(field))
                if field in NUMERIC and xl.get(field) is not None:
                    want = 'has'
                    got = 'has' if sc.get(field) is not None else None
                if want is None:
                    continue
                stats = per_field[field]
                stats['excel'] += 1
                if got is None:
                    continue
                stats['found'] += 1
                stats['category'] += want == got
                exact = same_value(field, xl.get(field), sc.get(field))
                stats['exact'] += exact
                if not exact:
                    proof = (sc.get('provenance') or {}).get(field) or {}
                    disagreements.append({'vehicle': ' '.join(vehicle), 'excel_trim': xl['trim'], 'scraped_trim': sc['trim'],
                                          'field': field, 'excel': xl.get(field), 'scraped': sc.get(field),
                                          'same_category': want == got, 'quote': proof.get('quote'),
                                          'source': proof.get('status'), 'source_url': proof.get('source_url')})

    excel_values = sum(s['excel'] for s in per_field.values())
    found = sum(s['found'] for s in per_field.values())
    cat_ok = sum(s['category'] for s in per_field.values())
    exact_ok = sum(s['exact'] for s in per_field.values())
    pct = lambda n, d: f'{100 * n / d:.1f}%' if d else 'n/a'
    for issue in issues:
        n = sum(1 for r in excluded if known_issue(r) is issue)
        if n:
            print(f"\nExcluded {n} Excel row(s), known Excel error: {issue['issue']}")
    print(f"\nRows:      {totals['excel_rows'] - totals['missing_rows']}/{totals['excel_rows']} Excel trims scraped "
          f"({totals['missing_rows']} missing)")
    print(f'Coverage:  {pct(found, excel_values)} of the Excel values have a scraped value ({found}/{excel_values})')
    print(f'Agreement: {pct(cat_ok, found)} same category (has/option/none), {pct(exact_ok, found)} exact')
    print('\nFields with the most disagreements:')
    worst = sorted(per_field.items(), key=lambda kv: kv[1]['found'] - kv[1]['category'], reverse=True)[:12]
    for field, s in worst:
        if s['found'] - s['category']:
            print(f"  {field:26} {s['found'] - s['category']:3} of {s['found']} differ   (found {s['found']}/{s['excel']})")
    out = ROOT / 'output' / f'compare_{args.segment or "all"}_{args.year}.csv'
    out.parent.mkdir(exist_ok=True)
    with out.open('w', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=['vehicle', 'excel_trim', 'scraped_trim', 'field', 'excel', 'scraped',
                                                    'same_category', 'quote', 'source', 'source_url'])
        writer.writeheader()
        writer.writerows(disagreements)
    print(f'\n{len(disagreements)} disagreement(s) written to {out}')


if __name__ == '__main__':
    main()
