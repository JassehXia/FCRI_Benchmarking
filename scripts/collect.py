"""Run one seat collection from the terminal (same pipeline as the dashboard button).

    python -m scripts.collect                                   # 2026 Toyota Camry
    python -m scripts.collect --brand Honda --model "Accord" --url https://automobiles.honda.com/accord-sedan --year 2026
    python -m scripts.collect --no-saved-route --no-web-search
    python -m scripts.collect --reuse-run 85                    # re-read run 85's saved pages, no browsing
"""
import argparse
import asyncio
import logging

from db import supabase
from routers.agent import collection_status
from schemas.agent import CollectionRequest
from services.agent.seat_pipeline import collect

SHOW = ['positions', 'trim_matl', 'dr_recline', 'dr_slide', 'dr_height', 'dr_lumbar', 'dr_memory', 'fr_heat', 'fr_avs',
        'mid_arrangement', 'rr_arrangement', 'msrp']


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--brand', default='Toyota')
    parser.add_argument('--model', default='Camry')
    parser.add_argument('--url', default='https://www.toyota.com/camry/features/')
    parser.add_argument('--year', type=int, default=2026)
    parser.add_argument('--market', help='Market code from config/locales.json, e.g. US or JP; defaults to the --url country domain, else US')
    parser.add_argument('--domain', action='append', default=[],
                        help='Another official manufacturer domain (repeatable), e.g. volkswagen-nutzfahrzeuge.de')
    parser.add_argument('--audit-only', action='store_true', help='Inspect saved data without model calls or browsing')
    parser.add_argument('--max-model-calls', type=int, default=20)
    parser.add_argument('--browser-step-limit', type=int, default=12)
    parser.add_argument('--max-steps', type=int, default=6, help='Browser agent steps for finding the official pages')
    parser.add_argument('--retry-discovery', action='store_true', help='Search and browse again even where the last attempt found nothing')
    parser.add_argument('--fresh', action='store_true', help='Disable automatic saved-data reuse')
    parser.add_argument('--no-web-search', action='store_true')
    parser.add_argument('--no-verbatims', action='store_true', help='Skip seating feedback research')
    parser.add_argument('--verbatim-url', action='append', default=[], help='Public review/forum URL (repeatable, at most 6)')
    parser.add_argument('--no-saved-route', action='store_true')
    parser.add_argument('--keep-history', action='store_true', help='Keep older staging rows instead of replacing them')
    parser.add_argument('--reuse-run', type=int, help="re-read the official pages saved by this run instead of browsing")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(name)s %(message)s')

    host = args.url.split('/')[2]
    request = CollectionRequest(brand=args.brand, model=args.model, market=args.market, site_url=args.url, years=[args.year],
                                official_domains=list(dict.fromkeys(['.'.join(host.split('.')[-2:]), *args.domain])),
                                web_search=not args.no_web_search,
                                collect_verbatims=not args.no_verbatims, verbatim_urls=args.verbatim_url,
                                use_saved_route=not args.no_saved_route, reuse_run_id=args.reuse_run,
                                fill_missing_only=not args.fresh, allow_paid_calls=not args.audit_only,
                                max_model_calls=args.max_model_calls, browser_step_limit=args.browser_step_limit,
                                max_steps=args.max_steps, retry_discovery=args.retry_discovery,
                                keep_history=args.keep_history).model_dump()
    reuse = None
    if args.reuse_run:
        previous = collection_status(args.reuse_run)
        from services.agent.reuse import same_scope
        if not same_scope(previous.get('request', {}), request):
            parser.error('Saved run must match the manufacturer, model, year, market, site and domains.')
        reuse = previous.get('sources')
        if not reuse:
            parser.error('Saved run has no captures.')
    run_id = supabase.table('staging_scrapes').insert({
        'source_url': args.url, 'target_label': f"AGENT {request['brand']} {request['model']}", 'status': 'queued',
        'raw_text_payload': {'request': request, 'phase': 'queued'}}).execute().data[0]['id']
    asyncio.run(collect(run_id, request, reuse))

    status = collection_status(run_id)
    print(f"\nRun {run_id}: {status['status']} in {status.get('elapsed_seconds')}s, {len(status.get('sources', {}))} pages")
    coverage = status.get('coverage') or {}
    print(f"Coverage: {coverage.get('captured_configurations', 0)} captured; expected {coverage.get('expected_configurations') or 'not verified'}; "
          f"{coverage.get('field_coverage', 0.0)}% of researched fields supported")
    if status.get('rejected_values'):
        print('Rejected malformed values:', status['rejected_values'])
    print('Missing configurations:', ', '.join(c['label'] for c in coverage.get('missing_configurations', [])) or ('none' if coverage.get('inventory_complete') else 'unknown — full inventory has not been verified'))
    changes = status.get('changes') or {}
    print('New configurations:', ', '.join(changes.get('new_configurations', [])) or 'none')
    print('Newly supported fields:', sum(len(fields) for fields in changes.get('filled_fields', {}).values()))
    usage = status.get('token_usage') or {}
    print(f"Model calls: {usage.get('model_calls', 0)}/{usage.get('max_model_calls', '?')}")
    if usage and usage.get('total_tokens'):
        print(f"Token Usage: {usage['total_tokens']:,} tokens (${usage.get('estimated_cost_usd', 0.0):.4f})")
        for model, m_data in usage.get('by_model', {}).items():
            print(f"  - {model}: {m_data['total_tokens']:,} tokens (${m_data.get('cost_usd', 0.0):.4f}, {m_data.get('calls', 0)} calls)")
    for note in status.get('limitations', []):
        print('  limitation:', note)
    if status.get('error'):
        print('  error:', status['error'])
    if status.get('verbatims'):
        print('Seating feedback:', status['verbatims'])
    for row in status.get('results', []):
        print(f"\n{row['trim']} ({row['pt']})")
        for field in SHOW:
            print(f'  {field:16} {row[field]}')
        errors = [f for f, p in row['provenance'].items() if p.get('status') == 'not_found']
        print(f'  ERR fields ({len(errors)}): {", ".join(errors)}')


if __name__ == '__main__':
    main()
