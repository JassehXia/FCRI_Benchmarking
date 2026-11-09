"""Collect a whole segment from config/vehicles.json, one vehicle at a time.

    python -m scripts.collect_batch --class MPV                  # dry run: prints the plan, no browsing or model calls
    python -m scripts.collect_batch --class MPV --run            # paid run, capped by --total-calls
    python -m scripts.collect_batch --class MPV --year 2026 --run   # same year as the Excel, for compare_excel

Pass 1 reads the official site only (no web search). Pass 2 (gap fill) re-uses pass 1's saved pages, does no
browsing, and reads review-site pages found in their sitemaps for the fields still missing; facts still need exact quotes.

Vehicles already complete in staging finish without browsing or model calls. When a site shows an
older model year than requested, the next year in `years` is tried on the pages already captured
(no new browsing). The batch stops on the first sign of bot blocking and never retries a blocked site.

A vehicle without a `url` gets one: with --run, the brand site's sitemap gives the model's page (no model call)
(config/brand_domains.json) and it is written back to vehicles.json, so later runs reuse the same start page.
Entries with "skip": true are left out.
"""
import argparse
import asyncio
import json
import logging
import re
import time
from datetime import datetime
from pathlib import Path

from db import supabase
from routers.agent import collection_status
from schemas.agent import CollectionRequest
from services.agent import browsing, web_search
from services.agent.seat_pipeline import collect
from services.llm.tracker import TokenUsageTracker, set_tracker

ROOT = Path(__file__).resolve().parent.parent
BLOCKED = re.compile(r'access denied|request unsuccessful|pardon our interruption|are you a robot|captcha|'
                     r'verify you are human|\b403\b|forbidden|unusual traffic', re.I)
OLDER_YEAR = re.compile(r'model year (\d{4})')


VEHICLES = ROOT / 'config' / 'vehicles.json'


def load_vehicles(classes, models):
    vehicles = json.loads(VEHICLES.read_text())
    wanted = {m.casefold() for m in models}
    return [v for v in vehicles if not v.get('skip') and (not classes or v['class'] in classes)
            and (not wanted or v['model'].casefold() in wanted)]


def brand_domain(brand):
    return json.loads((ROOT / 'config' / 'brand_domains.json').read_text()).get(brand)


async def find_start_url(vehicle):
    """One search call for the model's page on the brand's own site; the first opened page there that names the model.
    Returns (url, calls used)."""
    domain = brand_domain(vehicle['brand'])
    if not domain:
        return None, 0
    tracker = TokenUsageTracker(max_calls=1)
    token = set_tracker(tracker)
    try:
        urls = await web_search.find_model_page(f"{vehicle['years'][0]} {vehicle['brand'].title()} {vehicle['model'].title()}", domain,
                                                vehicle.get('market', 'US'))
    finally:
        set_tracker(None)
    pages = browsing.Pages({}, [domain], vehicle.get('market', 'US'))
    if urls:
        await browsing.open_pages(urls, pages, kind='web', require_tables=False)
    plain = lambda text: re.sub(r'[^a-z0-9]', '', text.casefold())  # "CX-90" matches cx90, "IONIQ 9" matches ioniq-9
    for source in pages.sources.values():
        if source['kind'] == 'official' and plain(vehicle['model']) in plain(f"{source.get('title', '')} {source['url']}"):
            return source['url'], tracker.model_calls
    return None, tracker.model_calls


def save_start_url(vehicle, url):
    """Written back so every later run uses the same start page (saved history is matched on it)."""
    vehicles = json.loads(VEHICLES.read_text())
    for entry in vehicles:
        if entry['class'] == vehicle['class'] and entry['brand'] == vehicle['brand'] and entry['model'] == vehicle['model'] and not entry.get('skip'):
            entry.update(url=url, url_verified=False, url_source='search')
    VEHICLES.write_text(json.dumps(vehicles, indent=1, ensure_ascii=False) + '\n')


def build_request(vehicle, year, args, reuse_run_id=None, gap_fill=False):
    host = vehicle['url'].split('/')[2]
    return CollectionRequest(
        brand=vehicle['brand'], model=vehicle['model'], market=vehicle.get('market'), segment=vehicle['class'],
        site_url=vehicle['url'], years=[year],
        official_domains=list(dict.fromkeys(['.'.join(host.split('.')[-2:]), *vehicle.get('official_domains', [])])),
        web_search=gap_fill,
        collect_verbatims=False, verbatim_urls=getattr(args, 'verbatim_url', []),
        max_model_calls=args.gap_fill_calls if gap_fill else args.max_model_calls,
        retry_discovery=args.retry_discovery, keep_history=args.keep_history,
        reconnaissance=not getattr(args, 'no_recon', False)).model_dump()


def blocked(status):
    texts = [status.get('error') or ''] + status.get('limitations', [])
    texts += [f"{s.get('title', '')} {s.get('text', '')[:2000]}" for s in (status.get('sources') or {}).values()
              if s.get('kind') == 'official']
    return next((m.group(0) for t in texts if (m := BLOCKED.search(t))), None)


async def run_one(request, reuse_sources=None):
    run_id = supabase.table('staging_scrapes').insert({
        'source_url': request['site_url'], 'target_label': f"AGENT {request['brand']} {request['model']}",
        'status': 'queued', 'raw_text_payload': {'request': request, 'phase': 'queued'}}).execute().data[0]['id']
    await collect(run_id, request, reuse_sources)
    return run_id, collection_status(run_id)


async def collect_vehicle(vehicle, args):
    """Tries each year in order; a later year only re-reads pages the first attempt captured."""
    years, reuse, previous_id, result = [args.year] if args.year else list(vehicle['years']), None, None, {}
    while years:
        year = years.pop(0)
        run_id, status = await run_one(build_request(vehicle, year, args, previous_id), reuse)
        usage = status.get('token_usage') or {}
        calls = usage.get('model_calls', 0)
        coverage = status.get('coverage') or {}
        result = {'class': vehicle['class'], 'vehicle': f"{vehicle['brand']} {vehicle['model']}", 'year': year,
                  'run_id': run_id, 'status': status['status'], 'calls': result.get('calls', 0) + calls,
                  'prompt_tokens': result.get('prompt_tokens', 0) + usage.get('prompt_tokens', 0),
                  'completion_tokens': result.get('completion_tokens', 0) + usage.get('completion_tokens', 0),
                  'trims': coverage.get('captured_configurations', 0),
                  'field_coverage': coverage.get('field_coverage', 0.0),
                  'inventory_complete': coverage.get('inventory_complete', False),
                  'missing_fields': sum(len(f) for f in (coverage.get('missing_fields') or {}).values()),
                  'blocked': blocked(status), 'notes': status.get('limitations', [])[:3] + ([status['error']] if status.get('error') else [])}
        result['sources'] = status.get('sources')
        if result['blocked'] or status.get('configurations'):
            return result
        shown = {int(y) for note in status.get('limitations', []) for y in OLDER_YEAR.findall(note)}
        if not (years and years[0] in shown and status.get('sources')):
            return result  # nothing suggests the next year would succeed; don't spend more
        reuse, previous_id = status['sources'], run_id
    return result


async def gap_fill(vehicle, result, args):
    """Pass 2: web search for the missing fields of a pass 1 run, on its saved pages, without browsing."""
    request = build_request(vehicle, result['year'], args, reuse_run_id=result['run_id'], gap_fill=True)
    run_id, status = await run_one(request, result['sources'])
    coverage = status.get('coverage') or {}
    usage = status.get('token_usage') or {}
    result.update(gap_fill_run_id=run_id, status=status['status'],
                  calls=result['calls'] + usage.get('model_calls', 0),
                  prompt_tokens=result.get('prompt_tokens', 0) + usage.get('prompt_tokens', 0),
                  completion_tokens=result.get('completion_tokens', 0) + usage.get('completion_tokens', 0),
                  missing_before=result['missing_fields'],
                  missing_fields=sum(len(f) for f in (coverage.get('missing_fields') or {}).values()),
                  trims=max(result['trims'], coverage.get('captured_configurations', 0)),
                  field_coverage=coverage.get('field_coverage', result['field_coverage']),
                  inventory_complete=coverage.get('inventory_complete', result['inventory_complete']))
    return result


async def collect_feedback(result, args):
    """One attempt after both spec passes, using only the final pass's unspent calls and time."""
    from services.agent.seat_pipeline import Run
    from services.agent.verbatims import research
    from services.llm.tracker import TokenUsageTracker, set_tracker, _current_tracker
    run_id = result.get('gap_fill_run_id', result['run_id'])
    status = collection_status(run_id)
    request = dict(status['request'], collect_verbatims=not getattr(args, 'no_verbatims', False),
                   web_search=not args.no_web_search, reuse_run_id=None)
    tracker = TokenUsageTracker(request['max_model_calls'])
    usage = status.get('token_usage') or {}
    for field in ('model_calls', 'prompt_tokens', 'completion_tokens', 'total_tokens', 'by_model'):
        if field in usage:
            setattr(tracker, field, usage[field])
    tracker.total_cost_usd = usage.get('estimated_cost_usd', 0)
    before = tracker.summary()
    run = Run(run_id, request, tracker)
    run.data = {k: v for k, v in status.items() if k not in ('run_id', 'status')}
    run.deadline -= status.get('elapsed_seconds', 0)
    token = set_tracker(tracker)
    try:
        await research(run)
        # Keep the original elapsed time as well as this final research pass.
        run.started -= status.get('elapsed_seconds', 0)
        await run.save(status['status'])
    finally:
        _current_tracker.reset(token)
    result['verbatims'] = run.data['verbatims']
    for field in ('calls', 'prompt_tokens', 'completion_tokens'):
        tracked = 'model_calls' if field == 'calls' else field
        result[field] = result.get(field, 0) + getattr(tracker, tracked) - before[tracked]
    return result


def print_plan(vehicles, args):
    year = f'MY{args.year} only' if args.year else 'years from vehicles.json'
    passes = 'official site only' if args.no_web_search else f'official site, then gap fill (<={args.gap_fill_calls} calls)'
    print(f'{len(vehicles)} vehicle(s), {year}; {passes}; up to {args.max_model_calls} calls each in pass 1, '
          f'batch ceiling {args.total_calls}.')
    for v in vehicles:
        flag = '' if v['url'] else ('  start page: found by search at run time (1 call)' if brand_domain(v['brand'])
                                    else '  SKIP: no URL and brand not in config/brand_domains.json')
        flag = flag or ('' if v.get('url_verified') else '  (URL not verified)')
        print(f"  {v['class']:4} {v['brand']:14} {v['model']:18} years {[args.year] if args.year else v['years']}  {v['url'] or '-'}{flag}")


async def main_async(args):
    vehicles = load_vehicles(args.classes, args.models)
    if not vehicles:
        raise SystemExit('No vehicles match. Check --class / --model against config/vehicles.json.')
    print_plan(vehicles, args)
    if not args.run:
        print('\nDry run only. Add --run to collect (uses paid model calls).')
        return
    results, spent = [], 0
    for i, vehicle in enumerate(v for v in vehicles if v['url'] or brand_domain(v['brand'])):
        if spent + (0 if vehicle['url'] else 1) + args.max_model_calls + (0 if args.no_web_search else args.gap_fill_calls) > args.total_calls:
            print(f'Stopping: the next vehicle could exceed the batch ceiling ({spent}/{args.total_calls} calls used).')
            break
        if i:
            time.sleep(args.pause)
        print(f"\n=== {vehicle['class']} {vehicle['brand']} {vehicle['model']} ===")
        if not vehicle['url']:
            url, calls = await find_start_url(vehicle)
            spent += calls
            if not url:
                print(f"No official start page found on {brand_domain(vehicle['brand'])}; skipped ({calls} call).")
                continue
            print(f'Start page found by search: {url} (saved to config/vehicles.json)')
            save_start_url(vehicle, url)
            vehicle['url'] = url
        result = await collect_vehicle(vehicle, args)
        if not args.no_web_search and not result['blocked'] and result['trims'] and result['missing_fields']:
            print(f"Pass 1 left {result['missing_fields']} missing field(s); gap fill with web search.")
            result = await gap_fill(vehicle, result, args)
        if not result['blocked']:
            result = await collect_feedback(result, args)
        result.pop('sources', None)
        spent += result['calls']
        results.append(result)
        print(f"{result['status']}: MY{result['year']}, {result['trims']} trims, {result['missing_fields']} missing fields, "
              f"{result['calls']} calls (batch total {spent})")
        if result['blocked']:
            print(f"Stopping the batch: {vehicle['url']} looks blocked ({result['blocked']!r}). Do not retry this site.")
            break
    out = ROOT / 'output' / f"batch_{datetime.now():%Y%m%d_%H%M%S}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(results, indent=1))
    print(f'\n{"class":5} {"vehicle":30} {"MY":5} {"status":8} {"trims":>5} {"fields%":>7} {"missing":>7} {"calls":>5} {"prompt_tok":>11} {"comp_tok":>9}')
    for r in results:
        print(f"{r['class']:5} {r['vehicle']:30} {r['year']:<5} {r['status']:8} {r['trims']:>5} {r.get('field_coverage', 0.0):>7} "
              f"{r['missing_fields']:>7} {r['calls']:>5} "
              f"{r.get('prompt_tokens', 0):>11,} {r.get('completion_tokens', 0):>9,}")
    total_prompt = sum(r.get('prompt_tokens', 0) for r in results)
    total_comp = sum(r.get('completion_tokens', 0) for r in results)
    print(f'\n{spent} model calls in total ({total_prompt:,} prompt tokens, {total_comp:,} completion tokens, {total_prompt + total_comp:,} total tokens). Report: {out}')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--class', dest='classes', action='append', default=[], help='Segment, e.g. MPV (repeatable)')
    parser.add_argument('--model', dest='models', action='append', default=[], help='Limit to these models (repeatable)')
    parser.add_argument('--run', action='store_true', help='Actually collect; without it only the plan is printed')
    parser.add_argument('--max-model-calls', type=int, default=26, help='Ceiling per vehicle for pass 1')
    parser.add_argument('--total-calls', type=int, default=100, help='Ceiling for the whole batch')
    parser.add_argument('--browser-step-limit', type=int, default=6)
    parser.add_argument('--pause', type=int, default=10, help='Seconds between vehicles')
    parser.add_argument('--no-web-search', action='store_true', help='Skip pass 2 (gap fill)')
    parser.add_argument('--no-verbatims', action='store_true', help='Skip seating feedback research after the spec passes')
    parser.add_argument('--verbatim-url', action='append', default=[], help='Public review/forum URL (repeatable, at most 6)')
    parser.add_argument('--no-recon', action='store_true', help='Skip Phase 0 multi-pillar source reconnaissance')
    parser.add_argument('--retry-discovery', action='store_true', help='Browse again even where the last attempt found no new trims')
    parser.add_argument('--keep-history', action='store_true', help='Keep older staging rows instead of replacing them')
    parser.add_argument('--gap-fill-calls', type=int, default=12, help='Ceiling per vehicle for pass 2')
    parser.add_argument('--year', type=int, help='Collect only this model year instead of the years in vehicles.json')
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(name)s %(message)s')
    asyncio.run(main_async(args))


if __name__ == '__main__':
    main()
