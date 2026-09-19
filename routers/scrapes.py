from fastapi import APIRouter, HTTPException
from db import supabase
from schemas import ScrapePayload

router = APIRouter(prefix="/api/scrapes", tags=["Scrapes"])


@router.post("", status_code=201)
def push_scraped_data(payload: ScrapePayload):
    """Pushes raw scraped data directly into Supabase staging_scrapes."""
    try:
        data = {
            "source_url": payload.source_url,
            "raw_text_payload": payload.raw_text_payload,
            "raw_html_snapshot": payload.raw_html_snapshot,
            "target_label": payload.target_label,
            "status": "pending",
        }
        res = supabase.table("staging_scrapes").insert(data).execute()
        return {
            "message": "Scraped data pushed to Supabase successfully",
            "data": res.data[0] if res.data else data,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
