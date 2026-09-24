"""Read-only dashboard access; Supabase credentials stay on the server."""
import logging

from fastapi import APIRouter, HTTPException, Query
from db import supabase

router = APIRouter(prefix="/api/features", tags=["features"])
logger = logging.getLogger(__name__)


@router.get("")
def list_features(offset: int = Query(0, ge=0), limit: int = Query(500, ge=1, le=500)):
    try:
        result = (supabase.table("fcri_features").select("*")
                  .order("id").range(offset, offset + limit - 1).execute())
        return {"rows": result.data}
    except Exception:
        logger.exception("Unable to read fcri_features")
        raise HTTPException(status_code=502, detail="Unable to load vehicle data from Supabase. Check the backend connection.")
