import json

from fastapi import APIRouter, HTTPException

from db import supabase
from services.toyota_scraper import scrape_all_toyota_models


router = APIRouter(
    prefix="/api/toyota",
    tags=["Toyota"],
)


@router.post("/scrape-all")
def scrape_and_store_toyota():
    """Scrape Toyota seat data and insert one staging row per model."""
    try:
        models_data = scrape_all_toyota_models(headless=True)

        if not models_data:
            raise HTTPException(
                status_code=500,
                detail="No data returned from the Toyota scraper.",
            )

        inserted_rows = []

        for model_info in models_data:
            raw_payload = {
                "manufacturer": "Toyota",
                "model": model_info["model"],
                "starting_price": model_info["starting_price"],
                "seat_features": model_info["seat_features"],
            }

            payload = {
                "source_url": model_info["url"],
                "raw_text_payload": json.dumps(
                    raw_payload,
                    ensure_ascii=False,
                ),
                "raw_html_snapshot": "",
                "target_label": (
                    "TOYOTA_"
                    + model_info["model"].upper().replace(" ", "_")
                ),
                "status": "success",
            }

            response = (
                supabase.table("staging_scrapes")
                .insert(payload)
                .execute()
            )

            if response.data:
                inserted_rows.extend(response.data)

        return {
            "message": "Toyota seat data scraped and stored successfully.",
            "total_models_scraped": len(models_data),
            "rows_inserted": len(inserted_rows),
        }

    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=str(error),
        ) from error
