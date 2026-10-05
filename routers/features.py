"""Read-only dashboard access; Supabase credentials stay on the server."""
import os
import logging
import time
from postgrest.exceptions import APIError

from fastapi import APIRouter, HTTPException, Query
from db import supabase

router = APIRouter(prefix="/api/features", tags=["features"])
logger = logging.getLogger(__name__)


@router.get("")
def list_features(offset: int = Query(0, ge=0), limit: int = Query(500, ge=1, le=500)):
    table_name = os.getenv("FEATURES_TABLE", "2025_data")
    try:
        for attempt in range(3):
            try:
                result = (supabase.table(table_name).select("*")
                          .order("id").range(offset, offset + limit - 1).execute())
                break
            except APIError as exc:
                if (exc.code != "PGRST303" or "JWT issued at future" not in exc.message
                        or attempt == 2):
                    raise
                logger.warning("Supabase rejected JWT timestamp; retrying feature read")
                time.sleep(attempt + 1)
        return {"rows": result.data}
    except Exception:
        logger.exception("Unable to read %s", table_name)
        raise HTTPException(status_code=502, detail="Unable to load vehicle data from Supabase. Check the backend connection.")
