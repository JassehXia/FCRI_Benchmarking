"""Seat feature pictures for the dashboard's citation popup.

GET  /api/media        the feature's picture group and its saved picture, if any (no LLM, no browsing).
                       group is null for features a photo cannot show; the dashboard then shows no picture button.
POST /api/media/find   search once now when nothing is saved (or retry=true); see services/media/finder.py
"""
import asyncio
import logging
from typing import List

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from services.interpretation.seat_fields import DICTIONARY, NUMERIC
from services.media import finder

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/media", tags=["Feature Media"])

MISSING_TABLE = "The feature_media table is missing or out of date. Run migrations/feature_media.sql in the Supabase SQL editor."


class FindRequest(BaseModel):
    maker: str = Field(..., min_length=1, max_length=60)
    model: str = Field(..., min_length=1, max_length=80)
    my: str = Field(..., min_length=4, max_length=8)
    field: str
    value: str = Field("", max_length=120, description="The cell's value; PWR / MAN pick the power or manual seat picture")
    trim: str = Field("", max_length=120)
    source_urls: List[str] = Field(default_factory=list, max_length=5)
    retry: bool = False


def check_field(field: str):
    # Only features in a picture group (finder.GROUPS), never prices, weights or seat counts.
    if field not in DICTIONARY or field in NUMERIC or not finder.has_picture(field):
        raise HTTPException(status_code=400, detail=f"No pictures for '{field}'.")


def group_view(field: str):
    group = finder.GROUP_OF.get(field)
    return group and {"key": group.key, "title": group.title, "members": list(group.members)}


def database_error(exc: Exception):
    logger.exception("feature_media lookup failed")
    text = str(exc)
    if ("feature_media" in text or "picture_group" in text or "variant" in text) and (
            "does not exist" in text or "PGRST205" in text or "PGRST204" in text or "42703" in text):
        return HTTPException(status_code=503, detail=MISSING_TABLE)
    return HTTPException(status_code=502, detail="Could not reach the picture store in Supabase.")


@router.get("")
async def saved_media(maker: str = Query(...), model: str = Query(...), my: str = Query(...), field: str = Query(...),
                      value: str = Query("")):
    group = finder.GROUP_OF.get(field)
    if not group:
        return {"media": None, "group": None}
    try:
        media = await asyncio.to_thread(finder.cached, maker, model, my, group.key, finder.seat_type(group, value))
    except Exception as exc:
        raise database_error(exc)
    return {"media": media, "group": group_view(field)}


@router.post("/find")
async def find_media(body: FindRequest):
    check_field(body.field)
    try:
        record = await finder.find(body.maker, body.model, body.my, body.field, body.value, body.trim, body.source_urls, body.retry)
    except RuntimeError as exc:
        if "budget" in str(exc).lower():
            raise HTTPException(status_code=429, detail="Picture search hit its model-call limit; try again later.")
        raise HTTPException(status_code=502, detail=str(exc))
    except HTTPException:
        raise
    except Exception as exc:
        if any(word in str(exc) for word in ("feature_media", "picture_group", "variant")):
            raise database_error(exc)
        logger.exception("Picture search failed for %s %s %s %s", body.my, body.maker, body.model, body.field)
        raise HTTPException(status_code=502, detail=f"Picture search failed: {exc}")
    return {"media": record, "group": group_view(body.field)}
