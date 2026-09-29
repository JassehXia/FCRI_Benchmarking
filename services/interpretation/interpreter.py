"""
Interpretation Service: LLM Semantic Normalization & Feature Extraction into fcri_features.

Uses Gemini with multi-model fallback to transform scraped text tables into structured
vehicle trim specifications and inserts them into Supabase `fcri_features`.
"""

import os
import re
import json
import time
import logging
from typing import Any
from dotenv import load_dotenv
from google import genai

from db import supabase
from schemas.fcri_schema import PageExtractionResponse

load_dotenv()
logger = logging.getLogger(__name__)


def get_gemini_client() -> genai.Client:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise ValueError("GEMINI_API_KEY is not configured in .env")
    return genai.Client(api_key=api_key)


UUID_REGEX = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
ISO_TS_REGEX = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}")
METADATA_KEYS = {"source_url", "url", "href", "scraped_at", "timestamp", "feature_code", "product_id", "uuid", "note", "section_code"}

GRADE_KEYS = {"grade", "trim", "trim_name", "model_trim", "series", "level"}
CONFIG_KEYS = {"configuration", "variant", "body_style", "drivetrain", "sub_trim", "style", "cab", "bed"}
FEATURE_KEYS = {"feature", "feature_name", "spec", "spec_name", "name", "description", "item", "equipment"}
STATUS_KEYS = {"status", "availability", "val", "value", "type", "standard_optional"}


def is_noise_val(val: Any) -> bool:
    if val is None or val == "" or val == [] or val == {}:
        return True
    if isinstance(val, str):
        v = val.strip()
        if v.startswith(("http://", "https://", "data:image")):
            return True
        if UUID_REGEX.match(v):
            return True
        if ISO_TS_REGEX.match(v):
            return True
    return False


def prune_noise(obj: Any) -> Any:
    if isinstance(obj, dict):
        cleaned = {}
        for k, v in obj.items():
            k_lower = k.lower().strip()
            if k_lower in METADATA_KEYS or any(k_lower.endswith(s) for s in ["_id", "_url", "_at"]):
                continue
            if is_noise_val(v):
                continue
            pruned_v = prune_noise(v)
            if not is_noise_val(pruned_v):
                cleaned[k] = pruned_v
        return cleaned
    elif isinstance(obj, list):
        pruned = [prune_noise(x) for x in obj if not is_noise_val(x)]
        seen = []
        for item in pruned:
            if item not in seen:
                seen.append(item)
        return seen
    return obj


def cluster_records(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not records or not isinstance(records[0], dict):
        return records
    g_key = next((k for k in records[0].keys() if k.lower() in GRADE_KEYS), None)
    c_key = next((k for k in records[0].keys() if k.lower() in CONFIG_KEYS), None)
    f_key = next((k for k in records[0].keys() if k.lower() in FEATURE_KEYS), None)
    s_key = next((k for k in records[0].keys() if k.lower() in STATUS_KEYS), None)

    if not g_key or not f_key:
        return records

    by_grade_conf = {}
    for r in records:
        g = str(r.get(g_key, "Standard")).strip()
        c = str(r.get(c_key, "Standard")).strip() if c_key else "Standard"
        f = str(r.get(f_key, "")).strip()
        if not f:
            continue
        s = str(r.get(s_key, "")).strip() if s_key else ""
        by_grade_conf.setdefault(g, {}).setdefault(c, []).append((f, s))

    clustered = []
    for g, confs in by_grade_conf.items():
        clusters = {}
        for c, f_list in confs.items():
            key = tuple(f_list)
            clusters.setdefault(key, []).append(c)
        for f_tuple, c_list in clusters.items():
            entry = {g_key: g}
            if c_key and any(c != "Standard" for c in c_list):
                entry[c_key if len(c_list) == 1 else c_key + "s"] = c_list if len(c_list) > 1 else c_list[0]
            entry["features"] = [
                {f_key: feat, s_key: stat} if s_key and stat else {f_key: feat} for feat, stat in f_tuple
            ]
            clustered.append(entry)
    return clustered


def clean_payload_agnostic_json(raw_text: Any) -> str:
    """
    Brand-agnostic payload cleaner that:
    1. Removes URLs, UUIDs, timestamps, and empty/null values.
    2. Clusters redundant configurations sharing identical feature sets into JSON.
    3. Retains all genuine feature descriptions, statuses, and trim names intact.
    """
    try:
        if isinstance(raw_text, (dict, list)):
            data = raw_text
        elif isinstance(raw_text, str):
            data = json.loads(raw_text)
        else:
            return str(raw_text)

        pruned = prune_noise(data)
        if isinstance(pruned, dict):
            for k, v in list(pruned.items()):
                if isinstance(v, list) and v and isinstance(v[0], dict):
                    pruned[k] = cluster_records(v)
            return json.dumps(pruned, indent=2, ensure_ascii=False)
        elif isinstance(pruned, list) and pruned and isinstance(pruned[0], dict):
            return json.dumps(cluster_records(pruned), indent=2, ensure_ascii=False)
        return json.dumps(pruned, indent=2, ensure_ascii=False)
    except Exception:
        return str(raw_text).strip() if raw_text is not None else ""


def extract_with_ollama(
    prompt_content: str,
    system_instruction: str,
) -> PageExtractionResponse:
    """
    Extracts structured vehicle seating data using a local Ollama model (e.g. Qwen 2.5).
    Enforces PageExtractionResponse JSON schema natively via llama.cpp grammar sampling.
    """
    import ollama
    base_url = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
    model = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
    logger.info(f"[Ollama] Extracting vehicle specifications with model={model} at {base_url}...")

    client = ollama.Client(host=base_url)
    schema = PageExtractionResponse.model_json_schema()

    response = client.chat(
        model=model,
        messages=[
            {"role": "system", "content": system_instruction},
            {"role": "user", "content": prompt_content},
        ],
        format=schema,
        options={"temperature": 0.0},
    )
    raw_content = response["message"]["content"]
    return PageExtractionResponse.model_validate_json(raw_content)


def interpret_staging_entry(job: dict[str, Any]) -> dict[str, Any]:
    """
    Takes a single staging_scrapes record, extracts features via LLM,
    and inserts the normalized vehicle trim rows into fcri_features.
    Supports local Ollama (Qwen) as well as Gemini with automatic quota fallback.
    """
    job_id = job["id"]
    source_url = job.get("source_url", "")
    target_label = job.get("target_label", "")
    raw_payload_text = job.get("raw_text_payload", "")

    # Mark as processing
    supabase.table("staging_scrapes").update({"status": "processing"}).eq("id", job_id).execute()

    try:
        cleaned_json_payload = clean_payload_agnostic_json(raw_payload_text)
        prompt_content = f"""Please extract the vehicle seating configurations from the following scraped data into the provided schema:

{cleaned_json_payload}
"""

        system_instruction = (
            "You are an expert automotive interior seating benchmarking engineer for Honda FCRI. "
            "Extract the vehicle trim seating configurations into the provided schema. "
            "Rules:\n"
            "1. If a feature is not applicable or not available (such as 2nd/3rd row on a 2-seater/sedan or unmentioned luxury features like massage), set value to 'NA'.\n"
            "2. For every present feature, copy the exact verbatim sentence from the source feature as the quote.\n"
            "3. Identify all distinct trims and grades. Inspect the comparison vehicle headers and column headers for exact trim/series names (e.g. 'LE', 'SE', 'XLE', 'XSE', 'Nightshade', 'Limited', 'Touring', etc.). NEVER output generic placeholder names like 'Trim 1' or 'Trim 2' when real trim names appear in the headers or pricing blocks.\n"
            "4. Set pt to 'ICE', 'FHEV', 'PHEV', or 'BEV'. Set my to the model year (e.g. '2026'). Set class_code to the automotive body/market segment (e.g. 'Midsize Sedan', 'Compact SUV', 'Full-size Truck', 'Minivan').\n"
            "5. Apply standard automotive seating degrees-of-freedom decomposition:\n"
            "   - '4-way manual': fore/aft slide (MAN) and recline (MAN).\n"
            "   - '6-way manual': fore/aft slide (MAN), recline (MAN), and height adjustment (MAN).\n"
            "   - '6-way power': fore/aft slide (PWR), recline (PWR), and height adjustment (PWR).\n"
            "   - '8-way power': fore/aft slide (PWR), recline (PWR), height adjustment (PWR), and cushion tilt (PWR).\n"
            "   - '10-way power': 8-way power plus power lumbar (PWR).\n"
        )

        provider = os.getenv("LLM_PROVIDER", "gemini").lower().strip()
        extraction: Optional[PageExtractionResponse] = None

        if provider == "ollama":
            extraction = extract_with_ollama(prompt_content, system_instruction)
        else:
            # Multi-model fallback and backoff for rate limits and daily quota caps
            primary_model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
            candidate_models = [primary_model, "gemini-3.6-flash", "gemini-3.5-flash-lite"]
            candidate_models = list(dict.fromkeys(candidate_models))

            response = None
            last_exc = None
            try:
                client = get_gemini_client()
                for model_candidate in candidate_models:
                    for attempt in range(3):
                        try:
                            response = client.models.generate_content(
                                model=model_candidate,
                                contents=[prompt_content],
                                config={
                                    "response_mime_type": "application/json",
                                    "response_schema": PageExtractionResponse,
                                    "system_instruction": system_instruction,
                                    "temperature": 0.0,
                                },
                            )
                            break
                        except Exception as exc:
                            last_exc = exc
                            exc_str = str(exc)
                            if "RESOURCE_EXHAUSTED" in exc_str and "GenerateRequestsPerDay" in exc_str:
                                break
                            if attempt < 2:
                                sleep_s = 15 if "429" in exc_str else (2 ** attempt + 2)
                                time.sleep(sleep_s)
                            else:
                                break
                    if response is not None:
                        break

                if response is not None and response.parsed:
                    extraction = response.parsed
                elif last_exc is not None:
                    raise last_exc
            except Exception as gemini_err:
                logger.warning(f"Gemini API unavailable or exhausted ({gemini_err}). Falling back to local Ollama...")
                extraction = extract_with_ollama(prompt_content, system_instruction)
        db_rows = extraction.to_supabase_rows(staging_id=job_id, source_url=source_url)

        if not db_rows:
            logger.warning(f"No trims or features extracted for staged job {job_id}")
            supabase.table("staging_scrapes").update({
                "status": "interpreted_empty"
            }).eq("id", job_id).execute()
            return {
                "staging_id": job_id,
                "target_label": target_label,
                "maker": extraction.maker,
                "model": extraction.model,
                "my": extraction.my,
                "pt": extraction.pt,
                "trims_extracted": [],
                "rows_upserted": 0,
                "status": "interpreted_empty",
            }

        # Upsert into fcri_features
        insert_res = supabase.table("fcri_features").upsert(
            db_rows,
            on_conflict="maker,model,my,trim,pt"
        ).execute()

        # Mark staging job as successfully interpreted
        supabase.table("staging_scrapes").update({
            "status": "success"
        }).eq("id", job_id).execute()

        return {
            "staging_id": job_id,
            "target_label": target_label,
            "maker": extraction.maker,
            "model": extraction.model,
            "my": extraction.my,
            "pt": extraction.pt,
            "trims_extracted": [t.trim for t in extraction.trims],
            "rows_upserted": len(insert_res.data) if insert_res.data else len(db_rows),
            "status": "success"
        }

    except Exception as e:
        # Mark staging job as failed
        try:
            supabase.table("staging_scrapes").update({
                "status": "failed"
            }).eq("id", job_id).execute()
        except Exception:
            pass
        raise e


def interpret_staged_scrape(job_id: int) -> dict[str, Any]:
    """
    Fetches a staged scrape record by ID and runs interpretation into fcri_features.
    """
    res = supabase.table("staging_scrapes").select("*").eq("id", job_id).execute()
    if not res.data:
        raise ValueError(f"Staged scrape with ID {job_id} not found.")
    return interpret_staging_entry(res.data[0])
