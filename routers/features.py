"""Read-only dashboard access; Supabase credentials stay on the server.

Rows from several tables are served as one list (FEATURES_TABLES, comma-separated). Each row is tagged with
data_source ('excel' for the imported spreadsheet, 'scraped' for collected rows) and gets a table-qualified id.
FEATURES_CLASSES (comma-separated, e.g. MPV) limits every page of the dashboard to those segments.
"""
import os
import logging
import time
from typing import Dict, List, Tuple
from postgrest.exceptions import APIError

from fastapi import APIRouter, HTTPException, Query
from db import supabase

router = APIRouter(prefix="/api/features", tags=["features"])
logger = logging.getLogger(__name__)
SOURCES = {"2025_data": "excel", "fcri_features": "scraped"}
PAGE = 1000

# In-memory cache to prevent concurrent UI requests from hammering Supabase PostgREST
_CACHE: Dict[str, Tuple[float, List[dict]]] = {}
CACHE_TTL = 45  # seconds


def tables():
    names = os.getenv("FEATURES_TABLES") or os.getenv("FEATURES_TABLE") or "2025_data,fcri_features"
    return [name.strip() for name in names.split(",") if name.strip()]


def invalidate_features_cache():
    """Clear memory cache when new data is collected."""
    _CACHE.clear()


def read_page(table_name, start):
    for attempt in range(3):
        try:
            return (supabase.table(table_name).select("*")
                    .order("id").range(start, start + PAGE - 1).execute()).data
        except APIError as exc:
            if (exc.code != "PGRST303" or "JWT issued at future" not in exc.message
                    or attempt == 2):
                raise
            logger.warning("Supabase rejected JWT timestamp; retrying feature read")
            time.sleep(attempt + 1)


def read_table(table_name):
    now = time.time()
    if table_name in _CACHE:
        cached_time, cached_rows = _CACHE[table_name]
        if now - cached_time < CACHE_TTL:
            return [dict(r) for r in cached_rows]

    rows, start = [], 0
    while True:
        page = read_page(table_name, start)
        rows += page
        if len(page) < PAGE:
            break
        start += PAGE
    source = SOURCES.get(table_name, table_name)
    for row in rows:
        row["data_source"] = source
        row["id"] = f"{source}-{row.get('id')}"

    _CACHE[table_name] = (now, rows)
    return [dict(r) for r in rows]


@router.get("")
def list_features(offset: int = Query(0, ge=0), limit: int = Query(500, ge=1, le=500)):
    try:
        rows = [row for table_name in tables() for row in read_table(table_name)]
        classes = {c.strip() for c in os.getenv("FEATURES_CLASSES", "").split(",") if c.strip()}
        if classes:
            rows = [row for row in rows if row.get("class") in classes]
        return {"rows": rows[offset:offset + limit]}
    except Exception:
        logger.exception("Unable to read %s", ", ".join(tables()))
        raise HTTPException(status_code=502, detail="Unable to load vehicle data from Supabase. Check the backend connection.")
