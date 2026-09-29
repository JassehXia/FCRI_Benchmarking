"""
Staging Database Utilities for Raw Scrape Payload Persistence.
"""

from db import supabase


def insert_staging_scrape(
    source_url: str,
    raw_text: str,
    raw_html: str,
    target_label: str,
):
    """
    Inserts a newly scraped raw web payload into Supabase staging_scrapes table.
    """
    data = {
        "source_url": source_url,
        "raw_text_payload": raw_text,
        "raw_html_snapshot": raw_html,
        "target_label": target_label,
        "status": "pending",
    }

    return (
        supabase
        .table("staging_scrapes")
        .insert(data)
        .execute()
    )
