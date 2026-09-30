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
    parser.add_argument('--no-web-search', action='store_true')
    parser.add_argument('--no-saved-route', action='store_true')
    parser.add_argument('--reuse-run', type=int, help="re-read the official pages saved by this run instead of browsing")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(name)s %(message)s')

    host = args.url.split('/')[2]
    request = CollectionRequest(brand=args.brand, model=args.model, site_url=args.url, years=[args.year],
                                official_domains=['.'.join(host.split('.')[-2:])], web_search=not args.no_web_search,
                                use_saved_route=not args.no_saved_route).model_dump()
    run_id = supabase.table('staging_scrapes').insert({
        'source_url': args.url, 'target_label': f'AGENT {args.brand} {args.model}', 'status': 'queued',
        'raw_text_payload': {'request': request, 'phase': 'queued'}}).execute().data[0]['id']
    reuse = collection_status(args.reuse_run)['sources'] if args.reuse_run else None
    asyncio.run(collect(run_id, request, reuse))

    status = collection_status(run_id)
    print(f"\nRun {run_id}: {status['status']} in {status.get('elapsed_seconds')}s, {len(status.get('sources', {}))} pages")
    usage = status.get('token_usage') or {}
    if usage and usage.get('total_tokens'):
        print(f"Token Usage: {usage['total_tokens']:,} tokens (${usage.get('estimated_cost_usd', 0.0):.4f})")
        for model, m_data in usage.get('by_model', {}).items():
            print(f"  - {model}: {m_data['total_tokens']:,} tokens (${m_data.get('cost_usd', 0.0):.4f}, {m_data.get('calls', 0)} calls)")
    for note in status.get('limitations', []):
        print('  limitation:', note)
    if status.get('error'):
        print('  error:', status['error'])
    for row in status.get('results', []):
        print(f"\n{row['trim']} ({row['pt']})")
        for field in SHOW:
            print(f'  {field:16} {row[field]}')
        errors = [f for f, p in row['provenance'].items() if p.get('status') == 'not_found']
        print(f'  ERR fields ({len(errors)}): {", ".join(errors)}')


if __name__ == '__main__':
    main()
