from fastapi import APIRouter, HTTPException
from db import supabase
from services.interpretation_service import interpret_staging_entry

router = APIRouter(
    prefix="/api/interpretation",
    tags=["Interpretation"],
)


@router.post("/ingest-pending")
def ingest_one_pending():
    """
    Finds one pending scrape in staging_scrapes, runs LLM interpretation,
    and inserts the normalized vehicle features into fcri_features.
    """
    try:
        # Fetch the oldest pending scrape entry
        res = (
            supabase.table("staging_scrapes")
            .select("*")
            .eq("status", "pending")
            .order("id", desc=False)
            .limit(1)
            .execute()
        )

        if not res.data:
            return {
                "message": "No pending scrapes found in staging queue.",
                "pending_count": 0,
            }

        job = res.data[0]
        result = interpret_staging_entry(job)

        return {
            "message": "Successfully ingested and interpreted pending scrape.",
            "result": result,
        }

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Interpretation error: {str(e)}",
        ) from e


@router.post("/ingest/{staging_id}")
def ingest_by_id(staging_id: int):
    """
    Runs LLM interpretation on a specific staging_id and inserts into fcri_features.
    """
    try:
        res = (
            supabase.table("staging_scrapes")
            .select("*")
            .eq("id", staging_id)
            .execute()
        )

        if not res.data:
            raise HTTPException(
                status_code=404,
                detail=f"Staging record with ID {staging_id} not found.",
            )

        job = res.data[0]
        result = interpret_staging_entry(job)

        return {
            "message": f"Successfully ingested staging record #{staging_id}.",
            "result": result,
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Interpretation error: {str(e)}",
        ) from e


@router.post("/ingest-all-pending")
def ingest_all_pending(limit: int = 50):
    """
    Sequentially ingests and interprets all pending staging scrapes up to limit.
    """
    processed = []
    errors = []

    res = (
        supabase.table("staging_scrapes")
        .select("*")
        .eq("status", "pending")
        .order("id", desc=False)
        .limit(limit)
        .execute()
    )

    for job in res.data:
        try:
            result = interpret_staging_entry(job)
            processed.append(result)
        except Exception as e:
            errors.append({
                "staging_id": job["id"],
                "target_label": job.get("target_label"),
                "error": str(e),
            })

    return {
        "message": f"Completed batch ingestion. Processed {len(processed)} jobs with {len(errors)} errors.",
        "processed_count": len(processed),
        "error_count": len(errors),
        "processed": processed,
        "errors": errors,
    }

