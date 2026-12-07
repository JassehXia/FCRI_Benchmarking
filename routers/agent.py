import asyncio
import logging

from fastapi import APIRouter, HTTPException, BackgroundTasks

from db import execute_retry, supabase
from schemas.agent import CollectionRequest

router = APIRouter(
    prefix="/api/agent",
    tags=["Autonomous Agent"],
)
logger = logging.getLogger(__name__)


def run_collection(run_id, request, reuse_sources):
    """One scrape on its own thread and event loop: the browser agent's model calls block, and on the API's
    loop they froze every other request (chat, progress, health) for the length of each model call."""
    from services.agent.seat_pipeline import collect
    asyncio.run(collect(run_id, request, reuse_sources))


def fail_interrupted_runs():
    """At startup: a run still queued or processing was killed with the previous server process."""
    try:
        stuck = (supabase.table("staging_scrapes").update({"status": "failed"})
                 .in_("status", ["queued", "processing"]).execute().data)
        if stuck:
            logger.warning("Marked %d interrupted run(s) failed: %s", len(stuck), [r["id"] for r in stuck])
    except Exception:
        logger.exception("Could not mark interrupted runs failed")


@router.post("/collect", status_code=202)
def start_collection(payload: CollectionRequest, background_tasks: BackgroundTasks):
    """Start a seat collection run for one vehicle and model year. Poll /collections/{run_id} for progress."""
    from urllib.parse import urlparse
    from services.llm.client import credentials_available
    from services.validation.validator import resolves_public

    if payload.gap_fill and not payload.reuse_run_id:
        raise HTTPException(422, "gap_fill needs reuse_run_id: the run whose saved pages to search from")
    if not resolves_public(payload.site_url):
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
        raise HTTPException(503, "No model access: LLM_PROVIDER=bedrock needs AWS credentials (task role or saml2aws login); otherwise set LITELLM_API_KEY in the backend .env")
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
    background_tasks.add_task(run_collection, run_id, request, reuse_sources)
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
def collection_status(run_id: int, summary: bool = False):
    """Returns the live phase, progress, and captured evidence for a collection run.
    summary: only what a progress display needs (the full record is hundreds of KB)."""
    import json
    rows = execute_retry(supabase.table("staging_scrapes").select("*").eq("id", run_id)).data
    if not rows:
        raise HTTPException(404, "Collection not found")
    row = rows[0]
    data = row.get("raw_text_payload") or {}
    if isinstance(data, str):
        data = json.loads(data)
    if summary:
        data = {k: data[k] for k in ("phase", "steps", "error", "elapsed_seconds", "token_usage", "verbatims") if k in data}
    return {"run_id": run_id, "status": row["status"], **data}

