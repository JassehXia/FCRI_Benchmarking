import re
import time
from typing import Optional, Any
from fastapi import APIRouter, HTTPException, BackgroundTasks

from db import supabase
from schemas.agent import (
    ScrapeAgentRequest,
    DiscoverRosterRequest,
    DiscoverRosterResponse,
    DiscoveredVehicleItem,
    CollectionRequest,
)
from services.agent import (
    discover_manufacturer_roster,
    run_autonomous_pipeline,
    scrape_vehicle_autonomous,
    parse_target_intent,
)



router = APIRouter(
    prefix="/api/agent",
    tags=["Autonomous Agent"],
)


@router.post("/discover", response_model=DiscoverRosterResponse)
async def discover_lineup(payload: DiscoverRosterRequest):
    """
    Tier 1 'Site Net' Discovery:
    Scrapes the brand's all-vehicles or lineup page to return all active models and their landing URLs.
    Allows user to provide custom site_url and allowed_domains directly via API call.
    Scope is focused strictly on scraping and staging into staging_scrapes; interpretation is deferred.
    """
    brand_name = payload.brand or "Toyota"
    try:
        roster_data = await discover_manufacturer_roster(
            brand=brand_name,
            site_url=payload.site_url,
            allowed_domains=payload.allowed_domains,
        )
        roster_items = [
            DiscoveredVehicleItem(maker=r["maker"], model=r["model"], url=r["url"])
            for r in roster_data
        ]

        staging_id = None
        if payload.stage_roster:
            source_url = payload.site_url or f"https://www.{brand_name.lower()}.com/all-vehicles/"
            staging_payload = {
                "source_url": source_url,
                "target_label": f"{brand_name.upper()} LINEUP ROSTER",
                "raw_text_payload": {
                    "maker": brand_name,
                    "site_url": payload.site_url,
                    "models_discovered": [r.model_dump() for r in roster_items],
                    "count": len(roster_items),
                    "scraped_at": time.strftime("%Y-%m-%dT%H:%M:%SZ"),
                },
                "status": "pending",
            }
            staged_record = supabase.table("staging_scrapes").insert(staging_payload).execute()
            if staged_record.data:
                staging_id = staged_record.data[0]["id"]

        return DiscoverRosterResponse(
            status="success",
            brand=brand_name,
            models_found=len(roster_items),
            roster=roster_items,
            staging_id=staging_id,
            interpretation="deferred",
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Tier 1 Lineup Discovery failed: {str(e)}")



@router.post("/scrape")
async def trigger_agent_scrape(payload: ScrapeAgentRequest):
    """
    Autonomous Vehicle Scrape:
    If a single vehicle model is targeted, runs the Tier 2 browser-use worker (max 5 steps),
    stages raw payload to Supabase, streams gallery photos to S3, and optionally runs
    semantic interpretation into fcri_features.
    Allows user to pass custom site_url and allowed_domains directly via API call.
    """
    model = payload.model
    brand = payload.brand
    year = payload.year
    site_url = payload.site_url
    allowed_domains = payload.allowed_domains

    # If natural language target is provided, dynamically interpret intent using Gemini
    if payload.target and (not model or not brand):
        parsed = parse_target_intent(payload.target)
        brand = brand or parsed.brand
        year = year or parsed.year
        site_url = site_url or parsed.site_url

        # If user asked for a lineup or entire brand roster without targeting a specific model
        if parsed.intent == "discover_roster" and not model and not parsed.model:
            return await discover_lineup(DiscoverRosterRequest(
                brand=brand or "Toyota",
                site_url=site_url,
                allowed_domains=allowed_domains,
            ))

        model = model or parsed.model

    brand = brand or "Toyota"
    year = year or 2026

    if not model and not site_url:
        raise HTTPException(
            status_code=400,
            detail="Could not determine vehicle model from request. Please specify a model (e.g. 'Camry', 'EV9', 'Air') or provide a direct site_url."
        )

    # If site_url is provided but model is empty, default model name
    if not model and site_url:
        model = "Custom"

    try:
        pipeline_res = await run_autonomous_pipeline(
            model=model,
            brand=brand,
            year=year,
            site_url=site_url,
            allowed_domains=allowed_domains,
            auto_interpret=payload.auto_interpret,
        )
        return pipeline_res
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Autonomous scraping failed: {str(e)}")


@router.get("/jobs/{staging_id}")
def get_job_status(staging_id: int):
    """
    Returns the execution status, metadata, and results for a staged scraping job.
    """
    try:
        res = (
            supabase.table("staging_scrapes")
            .select("id,target_label,source_url,status,created_at,raw_text_payload")
            .eq("id", staging_id)
            .execute()
        )
        if not res.data:
            raise HTTPException(status_code=404, detail=f"Job #{staging_id} not found.")

        job = res.data[0]
        # Query interpreted features if available
        features_res = (
            supabase.table("fcri_features")
            .select("maker,model,my,trim,pt,dr_recline,dr_lumbar,fr_heat,provenance")
            .eq("staging_id", staging_id)
            .execute()
        )

        return {
            "job_id": job["id"],
            "target_label": job["target_label"],
            "source_url": job["source_url"],
            "status": job["status"],
            "created_at": job["created_at"],
            "payload_summary": {
                "gallery_images": job.get("raw_text_payload", {}).get("gallery_images", []) if isinstance(job.get("raw_text_payload"), dict) else [],
                "scraped_at": job.get("raw_text_payload", {}).get("scraped_at") if isinstance(job.get("raw_text_payload"), dict) else None,
            },
            "features_upserted_count": len(features_res.data),
            "features": features_res.data,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch job status: {str(e)}")


@router.get("/feature-definitions")
def feature_definitions():
    """Returns the comprehensive 72-feature seating taxonomy dictionary."""
    from services.interpretation.seat_fields import DICTIONARY
    return DICTIONARY


@router.post("/collect", status_code=202)
async def start_collection(payload: CollectionRequest, background_tasks: BackgroundTasks):
    """Start a seat collection run for one vehicle and model year. Poll /collections/{run_id} for progress."""
    from urllib.parse import urlparse
    from services.llm.client import settings
    from services.agent.seat_pipeline import collect
    from services.validation.validator import public_url

    if not public_url(payload.site_url):
        raise HTTPException(422, "Provide a public HTTP(S) starting URL")
    if any(y < 1900 or y > 2100 for y in payload.years):
        raise HTTPException(422, "Invalid model year")
    request = payload.model_dump()
    if not request["official_domains"]:
        host = urlparse(payload.site_url).hostname or ""
        request["official_domains"] = [".".join(host.split(".")[-2:])]
    if any("/" in d or "." not in d or d.startswith(".") for d in request["official_domains"]):
        raise HTTPException(422, "Provide official manufacturer hostnames, e.g. toyota.com")
    try:
        settings()
    except ValueError as exc:
        raise HTTPException(503, str(exc))
    reuse_sources = None
    if payload.reuse_run_id:
        previous = collection_status(payload.reuse_run_id)
        old = previous.get("request", {})
        if any(old.get(k) != request[k] for k in ("brand", "model", "market", "years")):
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

