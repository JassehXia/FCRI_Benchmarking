import json
from urllib.parse import urlparse

from fastapi import APIRouter, BackgroundTasks, HTTPException

from db import supabase
from schemas.agent import CollectionRequest

router = APIRouter(prefix='/api/agent', tags=['Autonomous Agent'])


@router.get('/feature-definitions')
def feature_definitions():
    from services.seat_fields import DICTIONARY
    return DICTIONARY


@router.post('/collect', status_code=202)
async def start_collection(payload: CollectionRequest, background_tasks: BackgroundTasks):
    """Start a seat collection run for one vehicle and model year. Poll /collections/{run_id} for progress."""
    from services.llm_service import settings
    from services.seat_pipeline import collect
    from services.validation_service import public_url
    if not public_url(payload.site_url):
        raise HTTPException(422, 'Provide a public HTTP(S) starting URL')
    if any(y < 1900 or y > 2100 for y in payload.years):
        raise HTTPException(422, 'Invalid model year')
    request = payload.model_dump()
    if not request['official_domains']:
        host = urlparse(payload.site_url).hostname or ''
        request['official_domains'] = ['.'.join(host.split('.')[-2:])]
    if any('/' in d or '.' not in d or d.startswith('.') for d in request['official_domains']):
        raise HTTPException(422, 'Provide official manufacturer hostnames, e.g. toyota.com')
    try:
        settings()
    except ValueError as exc:
        raise HTTPException(503, str(exc))
    reuse_sources = None
    if payload.reuse_run_id:
        previous = collection_status(payload.reuse_run_id)
        old = previous.get('request', {})
        if any(old.get(k) != request[k] for k in ('brand', 'model', 'market', 'years')):
            raise HTTPException(422, 'Saved pages must be for the same manufacturer, model, market and year.')
        reuse_sources = previous.get('sources')
        if not reuse_sources:
            raise HTTPException(422, 'That run has no saved pages to reuse.')
    result = supabase.table('staging_scrapes').insert({
        'source_url': payload.site_url, 'target_label': f'AGENT {payload.brand} {payload.model}', 'status': 'queued',
        'raw_text_payload': {'request': request, 'phase': 'queued'}}).execute()
    run_id = result.data[0]['id']
    background_tasks.add_task(collect, run_id, request, reuse_sources)
    return {'run_id': run_id, 'status': 'queued'}


@router.get('/collections/{run_id}')
def collection_status(run_id: int):
    rows = supabase.table('staging_scrapes').select('*').eq('id', run_id).execute().data
    if not rows:
        raise HTTPException(404, 'Collection not found')
    row = rows[0]
    data = row.get('raw_text_payload') or {}
    if isinstance(data, str):
        data = json.loads(data)
    return {'run_id': run_id, 'status': row['status'], **data}
