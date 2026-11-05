from fastapi import APIRouter, HTTPException, BackgroundTasks

from db import supabase
from schemas.agent import CollectionRequest

router = APIRouter(
    prefix="/api/agent",
    tags=["Autonomous Agent"],
)


@router.post("/collect", status_code=202)
async def start_collection(payload: CollectionRequest, background_tasks: BackgroundTasks):
    """Start a seat collection run for one vehicle and model year. Poll /collections/{run_id} for progress."""
    from urllib.parse import urlparse
    from services.llm.client import credentials_available
    from services.agent.seat_pipeline import collect
    from services.validation.validator import public_url

    if payload.gap_fill and not payload.reuse_run_id:
        raise HTTPException(422, "gap_fill needs reuse_run_id: the run whose saved pages to search from")
    if not public_url(payload.site_url):
        raise HTTPException(422, "Provide a public HTTP(S) starting URL")
    if any(y < 2010 or y > 2028 for y in payload.years):
        raise HTTPException(422, "Invalid model year")
    request = payload.model_dump()
    if not request["official_domains"]:
        host = urlparse(payload.site_url).hostname or ""
        request["official_domains"] = [".".join(host.split(".")[-2:])]
    if any("/" in d or "." not in d or d.startswith(".") for d in request["official_domains"]):
        raise HTTPException(422, "Provide official manufacturer hostnames, e.g. toyota.com")
    if not credentials_available():
        raise HTTPException(503, "No AWS credentials for Bedrock: set AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY (or a profile/role)")
    reuse_sources = None
    if payload.reuse_run_id:
        previous = collection_status(payload.reuse_run_id)
        old = previous.get("request", {})
        if (any(str(old.get(k, "")).casefold() != request[k].casefold() for k in ("brand", "model"))
                or any(old.get(k) != request[k] for k in ("market", "years"))):
            raise HTTPException(422, "Saved pages must be for the same manufacturer, model, market and year.")
        reuse_sources = previous.get("sources")
        if not reuse_sources:
            raise HTTPException(422, "That run has no saved pages to reuse.")
    result = supabase.table("staging_scrapes").insert({
        "source_url": payload.site_url,
        "target_label": f"AGENT {payload.brand} {payload.model}",
        "status": "queued",
        "raw_text_payload": {"request": request, "phase": "queued"}
    }).execute()
    run_id = result.data[0]["id"]
    background_tasks.add_task(collect, run_id, request, reuse_sources)
    return {"run_id": run_id, "status": "queued"}


@router.get("/suggest-url")
def suggest_url(brand: str, model: str):
    """The starting URL the chatbot would use for this vehicle, for prefilling the Start Scrape form."""
    from routers.chat import KNOWN_VEHICLES, resolve_vehicle_url

    known = next((v for v in KNOWN_VEHICLES
                  if v.get("brand", "").upper() == brand.strip().upper()
                  and v.get("model", "").upper() == model.strip().upper()
                  and v.get("url") and not v.get("skip")), None)
    from services.interpretation.locales import market_of_url
    url = known["url"] if known else resolve_vehicle_url(brand, model)
    return {
        "url": url,
        "market": market_of_url(url) or "US",
        "known": known is not None,
        "segment": known.get("class") if known else None,
    }


@router.get("/collections/{run_id}")
def collection_status(run_id: int):
    """Returns the live phase, progress, and captured evidence for a collection run."""
    import json
    rows = supabase.table("staging_scrapes").select("*").eq("id", run_id).execute().data
    if not rows:
        raise HTTPException(404, "Collection not found")
    row = rows[0]
    data = row.get("raw_text_payload") or {}
    if isinstance(data, str):
        data = json.loads(data)
    return {"run_id": run_id, "status": row["status"], **data}

