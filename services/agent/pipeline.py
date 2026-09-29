"""
Agent Pipeline Service: Autonomous Vehicle Scraping, Staging, and Interpretation Orchestration.

Coordinates:
1. Autonomous Tier 2 Navigation & Harvester extraction (`scrape_vehicle_autonomous`).
2. Staging raw payloads & HTML snapshots into Supabase `staging_scrapes`.
3. Invoking LLM semantic normalization into `fcri_features`.
4. Orchestrating two-stage YOLO-World + Gemini vision verification and attaching proof.
"""

import time
import logging
from typing import Optional, Any

from db import supabase
from services.agent.worker import scrape_vehicle_autonomous

logger = logging.getLogger(__name__)


def _attach_vision_proof_to_features(
    maker: str,
    model: str,
    my: str,
    vision_data: dict[str, Any],
) -> None:
    """
    Merges visual proof (crop URL, bounding box, confidence, and reasoning)
    into the provenance JSONB field of existing fcri_features rows.
    """
    try:
        rows = (
            supabase.table("fcri_features")
            .select("id,provenance")
            .ilike("maker", maker)
            .ilike("model", f"%{model}%")
            .eq("my", my)
            .execute()
        )
        if not rows.data:
            return

        for r in rows.data:
            prov = r.get("provenance") or {}
            inspections = vision_data.get("inspections", {})

            for feature_key in ["dr_lumbar", "dr_recline"]:
                if feature_key in inspections:
                    feat_info = inspections[feature_key]
                    if feat_info.get("detected_value") and feat_info.get("detected_value") != "NA":
                        current_feat_prov = prov.get(feature_key) or {}
                        current_feat_prov.update({
                            "vision_verified": True,
                            "crop_url": vision_data.get("crop_url"),
                            "detected_value": feat_info.get("detected_value"),
                            "confidence": feat_info.get("confidence"),
                            "reasoning": feat_info.get("reasoning"),
                            "status": "verified",
                        })
                        prov[feature_key] = current_feat_prov

            supabase.table("fcri_features").update({"provenance": prov}).eq("id", r["id"]).execute()
        logger.info(f"[Vision Verification] Attached visual proof to {len(rows.data)} rows for {maker} {model} ({my})")
    except Exception as e:
        logger.warning(f"Could not attach visual proof to fcri_features: {e}")


async def run_autonomous_pipeline(
    model: str,
    brand: str = "Toyota",
    year: Optional[int] = 2026,
    site_url: Optional[str] = None,
    allowed_domains: Optional[list[str]] = None,
    auto_interpret: bool = True,
) -> dict[str, Any]:
    """
    Executes the full pipeline:
    1. Autonomous Tier 2 Navigation & Extraction.
    2. Commits raw payload to Supabase staging_scrapes.
    3. Runs semantic normalization & vision verification into fcri_features (if auto_interpret=True).
    """
    from services.interpretation import interpret_staged_scrape

    # 1. Scrape
    scrape_res = await scrape_vehicle_autonomous(
        model=model,
        year=year,
        brand=brand,
        root_url=site_url,
        allowed_domains=allowed_domains,
    )
    if not scrape_res.get("raw_html") and scrape_res.get("status") == "failed":
        return {"status": "failed", "detail": "Could not locate vehicle specification table within 5 steps."}

    # 2. Stage into staging_scrapes
    staging_payload = {
        "source_url": scrape_res["source_url"],
        "target_label": f"{brand.upper()} {model.upper()} ({year})",
        "raw_html_snapshot": scrape_res["raw_html"][:50000],  # store snapshot
        "raw_text_payload": {
            "maker": brand,
            "model": model,
            "year": year,
            "source_url": scrape_res["source_url"],
            "features_text": scrape_res.get("raw_text_payload", {}),
            "gallery_images": scrape_res.get("gallery_images", []),
            "scraped_at": time.strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
        "status": "pending",
    }

    staged_record = supabase.table("staging_scrapes").insert(staging_payload).execute()
    job_id = staged_record.data[0]["id"] if staged_record.data else None

    result = {
        "status": "staged",
        "staging_id": job_id,
        "maker": brand,
        "model": model,
        "year": year,
        "source_url": scrape_res["source_url"],
        "gallery_images_saved": len(scrape_res.get("gallery_images", [])),
        "steps_taken": scrape_res["steps_taken"],
    }

    # 3. Interpret directly into fcri_features if requested
    if auto_interpret and job_id:
        try:
            interp_res = interpret_staged_scrape(job_id=job_id)
            result["status"] = "success"
            result["trims_extracted"] = interp_res.get("trims_extracted", [])
            result["rows_upserted"] = interp_res.get("rows_upserted", 0)

            # 4. Two-Stage Vision Verification on harvested cabin images
            gallery_imgs = scrape_res.get("gallery_images", [])
            if gallery_imgs:
                from services.vision import verify_cabin_seating_controls
                for img_rec in gallery_imgs:
                    pub_url = img_rec.get("public_url")
                    if not pub_url:
                        continue
                    v_res = verify_cabin_seating_controls(
                        image_source=pub_url,
                        maker=brand,
                        model=model,
                        year=year or 2026,
                    )
                    if v_res.get("status") == "success" and v_res.get("crop_url"):
                        result["vision_verification"] = v_res
                        _attach_vision_proof_to_features(
                            maker=brand.upper(),
                            model=model.upper(),
                            my=str(year or 2026),
                            vision_data=v_res,
                        )
                        break
                    elif v_res.get("status") == "error":
                        logger.warning(f"Vision verification reported: {v_res.get('error')}")

        except Exception as e:
            logger.error(f"Interpretation failed for staged job {job_id}: {e}")
            result["status"] = "partial_staged_only"
            result["interpretation_error"] = str(e)

    return result
