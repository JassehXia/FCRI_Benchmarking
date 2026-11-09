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
from db import execute_retry, supabase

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
            return execute_retry(supabase.table(table_name).select("*")
                    .order("id").range(start, start + PAGE - 1)).data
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


# ---- Manual edits ------------------------------------------------------------------------------------------
# Corrections and new trims entered in the dashboard. Each changed field is marked status "manual" in the row's
# provenance with the previous value, who, when and a note; the note doubles as the quote, so a later scraper
# run keeps the manual value (see services/agent/reuse.py). Anyone who can open the dashboard can edit.
from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, Field

TABLE_OF = {source: table for table, source in SOURCES.items()}
PROTECTED = {"id", "staging_id", "created_at", "updated_at", "provenance", "verbatim_citations", "data_source"}
NUMERIC = {"msrp", "total_weight"}
NEW_ROW_TABLE = "fcri_features"
NEW_ROW_REQUIRED = ("maker", "model", "my", "trim")


class RowChanges(BaseModel):
    changes: Dict[str, Any] = Field(..., description="Column -> new value; empty string clears it")
    note: str = Field("", max_length=500, description="Why / where from, shown as the value's proof")
    editor: str = Field("", max_length=80)


class NewRow(BaseModel):
    row: Dict[str, Any]
    note: str = Field("", max_length=500)
    editor: str = Field("", max_length=80)


def clean_value(column: str, value: Any):
    if isinstance(value, str):
        value = value.strip()
    if value in ("", None):
        return None
    if column in NUMERIC:
        try:
            return float(str(value).replace("$", "").replace(",", ""))
        except ValueError:
            raise HTTPException(status_code=400, detail=f"{column} must be a number.")
    return value


def manual_proof(value, previous, note, editor, now):
    proof = {"status": "manual", "value": value, "previous_value": previous, "quote": note or "Entered manually",
             "editor": editor or None, "edited_at": now, "review_status": "manual"}
    if value in ("NA", None):
        proof["na_reason"] = "explicitly_unavailable"  # a manual "not available" is kept like a documented one
    return proof


def as_served(table_name, row):
    source = SOURCES.get(table_name, table_name)
    return {**row, "data_source": source, "id": f"{source}-{row.get('id')}"}


def split_row_id(row_id: str):
    source, _, number = row_id.rpartition("-")
    table_name = TABLE_OF.get(source)
    if not table_name or not number.isdigit():
        raise HTTPException(status_code=404, detail="Unknown row.")
    return table_name, int(number)


@router.patch("/{row_id}")
def update_row(row_id: str, body: RowChanges):
    table_name, number = split_row_id(row_id)
    found = supabase.table(table_name).select("*").eq("id", number).execute().data
    if not found:
        raise HTTPException(status_code=404, detail="Row not found; it may have been replaced by a newer collection run.")
    current = found[0]
    unknown = [c for c in body.changes if c in PROTECTED or c not in current]
    if unknown:
        raise HTTPException(status_code=400, detail=f"These columns cannot be edited: {', '.join(unknown)}")
    now = datetime.now(timezone.utc).isoformat()
    update, provenance, citations = {}, dict(current.get("provenance") or {}), dict(current.get("verbatim_citations") or {})
    for column, raw in body.changes.items():
        value = clean_value(column, raw)
        if value == current.get(column):
            continue
        update[column] = value
        provenance[column] = manual_proof(value, current.get(column), body.note.strip(), body.editor.strip(), now)
        citations[column] = provenance[column]["quote"]
    if not update:
        return as_served(table_name, current)
    update.update(provenance=provenance, verbatim_citations=citations, updated_at=now)
    try:
        saved = supabase.table(table_name).update(update).eq("id", number).execute().data[0]
    except APIError as exc:
        raise HTTPException(status_code=409 if exc.code == "23505" else 400, detail=exc.message)
    invalidate_features_cache()
    logger.info("Manual edit %s %s: %s", table_name, number, sorted(update))
    return as_served(table_name, saved)


@router.post("", status_code=201)
def create_row(body: NewRow):
    sample = supabase.table(NEW_ROW_TABLE).select("*").limit(1).execute().data
    if not sample:  # the columns are read from an existing row; without one any column name would pass
        raise HTTPException(status_code=503, detail=f"{NEW_ROW_TABLE} has no rows to take its columns from.")
    columns = set(sample[0]) - PROTECTED
    unknown = [c for c in body.row if c not in columns]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown columns: {', '.join(unknown)}")
    row = {c: clean_value(c, v) for c, v in body.row.items()}
    row = {c: v for c, v in row.items() if v is not None}
    missing = [c for c in NEW_ROW_REQUIRED if not row.get(c)]
    if missing:
        raise HTTPException(status_code=400, detail=f"Required: {', '.join(missing)}")
    row["my"] = str(row["my"])
    row.setdefault("pt", "UNKNOWN")
    now = datetime.now(timezone.utc).isoformat()
    note, editor = body.note.strip(), body.editor.strip()
    row["provenance"] = {c: manual_proof(v, None, note, editor, now) for c, v in row.items()
                         if c not in ("maker", "model", "my", "trim", "pt", "class")}
    row["verbatim_citations"] = {c: p["quote"] for c, p in row["provenance"].items()}
    try:
        saved = supabase.table(NEW_ROW_TABLE).insert(row).execute().data[0]
    except APIError as exc:
        if exc.code == "23505":
            raise HTTPException(status_code=409, detail="That make, model, year, trim and powertrain already exist; edit that row instead.")
        raise HTTPException(status_code=400, detail=exc.message)
    invalidate_features_cache()
    logger.info("Manual new row %s %s", NEW_ROW_TABLE, saved.get("id"))
    return as_served(NEW_ROW_TABLE, saved)


# ---- New feature columns --------------------------------------------------------------------------------
# "+ Add feature" in a group of the trim form adds a TEXT column to fcri_features through the
# add_feature_column SQL function (migrations/add_feature_column.sql). The scraper does not collect these.
import re

GROUP_PREFIX = {"Vehicle": "veh_", "Driver seat": "dr_", "Passenger seat": "as_", "Front row": "fr_",
                "2nd row": "mid_", "3rd row": "rr_"}


class NewColumn(BaseModel):
    group: str
    name: str = Field(..., min_length=2, max_length=40)


@router.post("/columns", status_code=201)
def add_column(body: NewColumn):
    prefix = GROUP_PREFIX.get(body.group)
    if not prefix:
        raise HTTPException(status_code=400, detail=f"Unknown group: {body.group}")
    slug = re.sub(r"[^a-z0-9]+", "_", body.name.lower()).strip("_")
    if not re.fullmatch(r"[a-z][a-z0-9_]{1,40}", slug):
        raise HTTPException(status_code=400, detail="Use a name that starts with a letter, e.g. 'Swivel'.")
    column = prefix + slug
    try:
        supabase.rpc("add_feature_column", {"column_name": column}).execute()
    except APIError as exc:
        logger.warning("add_feature_column %s failed: %s", column, exc.message)
        raise HTTPException(status_code=503, detail="Could not add the column. Run migrations/add_feature_column.sql "
                                                    f"in the Supabase SQL editor first. ({exc.message})")
    invalidate_features_cache()
    logger.info("New feature column %s", column)
    return {"column": column}
