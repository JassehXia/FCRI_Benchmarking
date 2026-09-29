"""
Agent Intent Service: Natural Language Automotive Target & Query Parsing.

Uses Gemini LLM with structured output to recognize user intent,
extracting manufacturer brand, vehicle model, year, and target mode (discovery vs vehicle scrape).
Zero hardcoded brand or model dictionaries.
"""

import os
import re
import logging
from typing import Any, Optional
from dotenv import load_dotenv

from schemas.agent import ParsedTargetIntent

load_dotenv()
logger = logging.getLogger(__name__)


def parse_intent_with_litellm(target_clean: str, system_instruction: str) -> Optional[ParsedTargetIntent]:
    """
    Parses user natural language query into ParsedTargetIntent using LiteLLM (GPT-4.1-mini).
    """
    try:
        from openai import OpenAI
        base_url = os.getenv("LITELLM_BASE_URL", "https://litellm.cloud.osu.edu/v1")
        api_key = os.getenv("LITE_LLM_API_KEY", "").strip()
        model = os.getenv("LITELLM_NAV_MODEL", os.getenv("LITELLM_MODEL", "gpt-4.1-mini-2025-04-14"))
        client = OpenAI(base_url=base_url, api_key=api_key)
        res = client.beta.chat.completions.parse(
            model=model,
            messages=[
                {"role": "system", "content": system_instruction},
                {"role": "user", "content": target_clean},
            ],
            response_format=ParsedTargetIntent,
            temperature=0.0,
        )
        return res.choices[0].message.parsed
    except Exception as e:
        logger.warning(f"LiteLLM intent parser notice: {e}")
        return None


def parse_target_intent(target: str) -> ParsedTargetIntent:
    """
    Uses LLM (LiteLLM or Gemini) with structured output to recognize natural language intent,
    extracting manufacturer brand, vehicle model, year, and target mode (discovery vs single vehicle).
    Zero hardcoded brand or model lists.
    """
    target_clean = (target or "").strip()
    if not target_clean:
        return ParsedTargetIntent(intent="discover_roster", brand="Toyota")

    if target_clean.startswith(("http://", "https://")):
        return ParsedTargetIntent(intent="scrape_vehicle", site_url=target_clean)

    system_instruction = (
        "You are an automotive intelligence query parser for a benchmarking system. "
        "Analyze the user's natural language request. "
        "1. If the user wants to see, discover, or scrape a brand's lineup/models/roster/all vehicles (e.g. 'Toyota', 'Show all Kia SUVs', 'Genesis roster'), set intent='discover_roster'. "
        "2. If the user targets a specific vehicle model (e.g. 'Camry', '2026 Kia EV9', 'Lucid Air', 'Outback'), set intent='scrape_vehicle'. "
        "Extract: "
        "- brand: manufacturer name (e.g. 'Toyota', 'Kia', 'Subaru', 'Lucid', 'Genesis', etc.) "
        "- model: specific model name (e.g. 'EV9', 'Air', 'Camry', 'Outback', etc.), or None if discovering roster "
        "- year: integer year if mentioned (e.g. 2025, 2026) "
        "- site_url: URL if present"
    )

    provider = os.getenv("LLM_PROVIDER", "litellm").lower().strip()
    if provider == "litellm":
        parsed = parse_intent_with_litellm(target_clean, system_instruction)
        if parsed:
            return parsed

    api_key = os.getenv("GEMINI_API_KEY")
    if api_key:
        try:
            from services.interpretation import get_gemini_client
            client = get_gemini_client()
            candidate_models = ["gemini-3.5-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite"]
            for m in candidate_models:
                try:
                    response = client.models.generate_content(
                        model=m,
                        contents=[target_clean],
                        config={
                            "response_mime_type": "application/json",
                            "response_schema": ParsedTargetIntent,
                            "system_instruction": system_instruction,
                            "temperature": 0.0,
                        },
                    )
                    if response.parsed:
                        return response.parsed
                except Exception as exc:
                    exc_str = str(exc)
                    if any(term in exc_str for term in ["404", "NOT_FOUND", "429", "RESOURCE_EXHAUSTED", "503"]):
                        continue
                    break
        except Exception as e:
            logger.warning(f"Gemini natural language parsing failed: {e}")

    # Fallback heuristic if LLM is temporarily unavailable
    year = None
    year_match = re.search(r"\b(202[0-9])\b", target_clean)
    if year_match:
        year = int(year_match.group(1))

    cleaned_tokens = [
        w for w in re.split(r"\s+", target_clean)
        if not re.match(r"^(scrape|get|find|data|for|the|in|at|all|lineup|roster|models|vehicles|specs|features|\d{4})$", w, re.IGNORECASE)
    ]

    is_discovery = any(term in target_clean.lower() for term in ["lineup", "roster", "all vehicles", "all models", "catalog"])
    if is_discovery or len(cleaned_tokens) <= 1:
        brand_guess = cleaned_tokens[0].capitalize() if cleaned_tokens else "Toyota"
        return ParsedTargetIntent(
            intent="discover_roster",
            brand=brand_guess,
            year=year,
        )

    brand_guess = cleaned_tokens[0].capitalize()
    model_guess = " ".join(cleaned_tokens[1:]).capitalize()
    return ParsedTargetIntent(
        intent="scrape_vehicle",
        brand=brand_guess,
        model=model_guess,
        year=year,
    )
