"""Read saved customer feedback; privileged database credentials remain server-side."""
import logging

from fastapi import APIRouter, HTTPException, Query

from db import execute_retry, supabase
from services.agent.verbatims import SENTIMENTS, TOPICS

router = APIRouter(prefix='/api/verbatims', tags=['verbatims'])
logger = logging.getLogger(__name__)


@router.get('')
def list_verbatims(make: str | None = None, model: str | None = None, year: str | None = None,
                   market: str | None = None, topic: TOPICS | None = None, sentiment: SENTIMENTS | None = None,
                   offset: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=500)):
    try:
        query = supabase.table('vehicle_verbatims').select('*')
        for column, value in (('maker', make), ('model', model), ('my', year), ('market', market),
                              ('topic', topic), ('sentiment', sentiment)):
            if value:
                query = query.eq(column, value.strip().upper() if column in ('maker', 'model', 'market') else value)
        return {'rows': execute_retry(query.order('retrieved_at', desc=True).order('id').range(offset, offset + limit - 1)).data}
    except Exception:
        logger.exception('Unable to read vehicle_verbatims')
        raise HTTPException(503, 'Unable to load verbatims. Check the backend connection and apply migrations/vehicle_verbatims.sql.')
