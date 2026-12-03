"""Chat router for FCRI Benchmarking Copilot.

Provides:
- POST /api/chat: SSE streaming endpoint for conversational queries, workspace window informatics,
  and autonomous scraping triggers against `fcri_features`.
- GET /api/chat/history: Retrieve recent chat messages for a session.
- GET /api/chat/sessions: Retrieve saved chat sessions (everyone's, or one account's with ?owner_id=).
- DELETE /api/chat/sessions/{session_id}: Delete a chat session and its history.
"""
import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from db import supabase
from services.interpretation.locales import market_of_url
from services.interpretation.seat_fields import ERR, FIELDS

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/chat", tags=["Chat Copilot"])

# Load known brand domains and vehicles for lookup
CONFIG_DIR = Path(__file__).resolve().parents[1] / "config"
BRAND_DOMAINS_FILE = CONFIG_DIR / "brand_domains.json"
VEHICLES_FILE = CONFIG_DIR / "vehicles.json"

BRAND_DOMAINS: Dict[str, str] = {}
if BRAND_DOMAINS_FILE.exists():
    try:
        BRAND_DOMAINS = json.loads(BRAND_DOMAINS_FILE.read_text(encoding="utf-8"))
    except Exception as exc:
        logger.warning("Could not load brand_domains.json: %s", exc)

KNOWN_VEHICLES: List[Dict[str, Any]] = []
if VEHICLES_FILE.exists():
    try:
        KNOWN_VEHICLES = json.loads(VEHICLES_FILE.read_text(encoding="utf-8"))
    except Exception as exc:
        logger.warning("Could not load vehicles.json: %s", exc)


class WorkspaceContext(BaseModel):
    active_window: Optional[str] = None
    split_mode: Optional[str] = None
    focused_vehicle: Optional[Dict[str, Any]] = None
    global_filters: Optional[Dict[str, Any]] = None


class ChatOwner(BaseModel):
    """The dashboard account a chat belongs to (accounts live in the browser, so this is just a label)."""
    id: str = Field(..., max_length=100)
    name: str = Field("", max_length=200)
    color: str = Field("", max_length=20)


def owner_tags(owner: Optional[ChatOwner]) -> Dict[str, str]:
    """Saved in each message's metadata so History can show one person's chats, or everyone's with their names."""
    if not owner:
        return {}
    return {"owner_id": owner.id, "owner_name": owner.name, "owner_color": owner.color}


class ChatRequest(BaseModel):
    message: str = Field(..., max_length=4000)
    session_id: str = Field(..., description="Unique persistent session ID")
    workspace_context: Optional[WorkspaceContext] = None
    recent_history: Optional[List[Dict[str, str]]] = Field(
        default=None,
        description="Recent conversational turns sent directly from frontend for rock-solid multi-turn context"
    )
    owner: Optional[ChatOwner] = Field(default=None, description="The signed-in account that sent the message")


def resolve_vehicle_url(brand: str, model: str) -> str:
    """Find known starting URL from vehicles.json or build from brand_domains.json."""
    brand_clean = brand.strip().upper()
    model_clean = model.strip().upper()

    for entry in KNOWN_VEHICLES:
        if (
            entry.get("brand", "").upper() == brand_clean
            and entry.get("model", "").upper() == model_clean
            and entry.get("url")
        ):
            return entry["url"]

    domain = BRAND_DOMAINS.get(brand_clean)
    model_slug = re.sub(r"[^a-z0-9]+", "-", model.strip().lower()).strip("-")
    if domain:
        prefix = "" if domain.count(".") > 1 else "www."
        return f"https://{prefix}{domain}/{model_slug}"
    return f"https://www.{brand.strip().lower()}.com/{model_slug}"


def spaced(text: str) -> str:
    return " " + " ".join(re.sub(r"[^a-z0-9]+", " ", text.casefold()).split()) + " "


def model_named(text: str, pairs: List[Dict[str, Any]]):
    """(maker, model) of the longest model name in the text ("Grand Highlander" over "Highlander"; "cx-90" is CX-90),
    or None."""
    found = [(p["maker"], p["model"]) for p in pairs if p.get("model") and spaced(p["model"]) in spaced(text)]
    return max(found, key=lambda mm: len(mm[1]), default=None)


def fetch_fcri_data(
    query_text: str,
    context: Optional[WorkspaceContext],
    history: Optional[List[Dict[str, str]]] = None,
) -> List[Dict[str, Any]]:
    """Query fcri_features exclusively. Never read 2025_data."""
    try:
        # A model named in this message, else in the last few turns ("and its trims?"), narrows to that vehicle.
        pairs = supabase.table("fcri_features").select("maker,model").execute().data or []
        for text in [query_text] + [m.get("content", "") for m in reversed((history or [])[-4:])]:
            named = model_named(text, pairs)
            if named:
                maker, model = named
                return (supabase.table("fcri_features").select("*").ilike("maker", maker)
                        .ilike("model", model).limit(60).execute().data or [])
        words = re.findall(r"[A-Za-z0-9]+", query_text)
        maker_candidates = [
            b for b in BRAND_DOMAINS.keys() if any(w.upper() == b for w in words)
        ]

        # If current turn has no brand, inspect recent history to retain conversational context
        if not maker_candidates and history:
            for prev in reversed(history[-4:]):
                prev_words = re.findall(r"[A-Za-z0-9]+", prev.get("content", ""))
                cand = [b for b in BRAND_DOMAINS.keys() if any(w.upper() == b for w in prev_words)]
                if cand:
                    maker_candidates = cand
                    break

        maker = maker_candidates[0] if maker_candidates else None
        if not maker and context and context.focused_vehicle:
            maker = context.focused_vehicle.get("maker")
        if not maker and context and context.global_filters:
            maker = context.global_filters.get("maker")

        db_query = supabase.table("fcri_features").select("*")
        if maker:
            db_query = db_query.ilike("maker", f"%{maker}%")

        rows = db_query.limit(60).execute().data or []
        return rows
    except Exception as exc:
        logger.warning("Error querying fcri_features: %s", exc)
        return []


def load_session_history(session_id: str, limit: int = 10) -> List[Dict[str, str]]:
    """Load recent messages from chat_messages table; fail gracefully if table absent."""
    try:
        res = (
            supabase.table("chat_messages")
            .select("sender,content")
            .eq("session_id", session_id)
            .order("created_at", desc=False)
            .limit(limit)
            .execute()
        )
        history = []
        for row in res.data or []:
            role = "user" if row["sender"] == "user" else "assistant"
            history.append({"role": role, "content": row["content"]})
        return history
    except Exception as exc:
        if "PGRST205" not in str(exc):
            logger.warning("chat_messages table lookup note: %s", exc)
        return []


def persist_message(
    session_id: str,
    sender: str,
    content: str,
    data_highlights: Optional[Dict] = None,
    actions: Optional[List] = None,
    metadata: Optional[Dict] = None,
):
    """Save message to Supabase chat_messages; fail silently if not yet migrated."""
    try:
        supabase.table("chat_messages").insert({
            "session_id": session_id,
            "sender": sender,
            "content": content,
            "data_highlights": data_highlights,
            "actions": actions,
            "metadata": metadata or {},
        }).execute()
    except Exception as exc:
        if "PGRST205" not in str(exc):
            logger.warning("Could not persist chat message: %s", exc)


SYSTEM_PROMPT = """You are Adam, the FCRI Automotive Seat Benchmarking assistant. If asked who you are, introduce yourself as Adam.
You assist automotive engineers and benchmarking researchers with seat specification queries.

RULES:
1. ONLY reference data from `fcri_features` (scraped verified benchmark data). DO NOT cite legacy unverified data.
2. NEVER suggest split view or split pane actions. Never set "split": true. All actions must open in standard full window view with "split": false.
2. If data for a requested vehicle IS found in `fcri_features`:
   - Summarize the seating specs, key trim differences, and articulative features concisely.
   - Use bold category headings (e.g. **Driver Articulation**:, **Front Passenger Seat**:, **Seat Heating & Ventilation**:, **2nd Row Recline**:).
   - In your json payload, recommend relevant workspace window actions (e.g. `winloss` for comparisons, `builder` for graph studio, `raw` for the raw data explorer).
   - Include an action button to re-scrape/update the vehicle if the user desires fresh information.
3. If data for a requested vehicle is NOT found in `fcri_features`:
   - DO NOT hallucinate features.
   - ALWAYS respect multi-turn context: If the user previously mentioned a vehicle (e.g., Honda Accord) and then provides the year or powertrain (e.g., "year 2025, capture all trims"), REMEMBER that the conversation is about that vehicle!
   - NEVER trigger or simulate a scrape automatically.
   - If critical details are missing or ambiguous (e.g., missing model year or unclear powertrain):
     Ask clarifying questions first and set "clarification" in the json payload.
   - If context is sufficient (Brand, Model, Year):
     Explain that the vehicle is not yet in the database, formulate the scrape request parameters, and ALWAYS provide the confirmation payload via "scrape_confirm". The human user MUST click the confirmation button to start the scrape.

OUTPUT FORMAT:
Provide your markdown prose first. At the very end of your response, emit a JSON block strictly wrapped between ```json_payload and ``` with the following structure:
```json_payload
{
  "highlights": {
    "title": "✨ Head-to-Head Comparison Summary",
    "items": [
      "Target Model: 6 Trims ($30.1k - $41.2k MSRP)",
      "Competitor: 13 Trims ($29.8k - $40.5k MSRP)",
      "Win for Model A: Key ergonomic or feature advantage",
      "Win for Model B: Value or standard feature advantage"
    ]
  },
  "actions": [
    {
      "label": "Open Win / Loss Benchmark (Target vs Comp)",
      "icon": "trophy",
      "windowId": "winloss",
      "split": false,
      "config": { "targetModelPattern": "...", "compModelPattern": "..." }
    },
    {
      "label": "Plot in Graph Studio (Shootout)",
      "icon": "chart",
      "windowId": "builder",
      "split": false,
      "config": { "graphX": "model", "graphY": "msrp", "graphKind": "bar", "graphCars": ["..."] }
    },
    {
      "label": "🔄 Re-scrape / Check for Online Updates",
      "icon": "rescrape",
      "windowId": "raw",
      "split": false,
      "config": {}
    }
  ],
  "clarification": null,
  "scrape_confirm": null
}
```
If asking clarifying questions, set "clarification": {"needs_input": true, "question": "..."} and "scrape_confirm": null.
If ready to scrape, set "scrape_confirm": {"brand": "Honda", "model": "Accord", "year": 2025, "url": "https://automobiles.honda.com/accord-sedan", "market": "US", "call_budget": 40, "message": "Ready to collect..."} and "clarification": null.
If no highlights or actions are relevant, provide an empty array `[]` or null.
"""


PAYLOAD_MARKER = "```json_payload"


def visible_length(text):
    """How much of the reply so far the user may see: the prose before the hidden payload block, holding back a
    trailing piece that may be the start of the marker (it can arrive split across stream chunks)."""
    if PAYLOAD_MARKER in text:
        return text.index(PAYLOAD_MARKER)
    for k in range(len(PAYLOAD_MARKER) - 1, 0, -1):
        if text.endswith(PAYLOAD_MARKER[:k]):
            return len(text) - k
    return len(text)


def converse_turns(turns):
    """Converse-shaped chat needs alternating turns that start with the user: repeats are merged, a leading
    assistant turn and empty turns are dropped."""
    messages = []
    for t in turns:
        if not t["content"]:
            continue
        if messages and messages[-1]["role"] == t["role"]:
            messages[-1]["content"][0]["text"] += "\n\n" + t["content"]
        elif messages or t["role"] == "user":
            messages.append({"role": t["role"], "content": [{"text": t["content"]}]})
    return messages


@router.post("")
def chat_stream(request: ChatRequest):
    """SSE streaming endpoint for FCRI Copilot."""
    from services.llm.client import EXTRACTION_MODEL, llm_client

    # Persist the incoming user message
    persist_message(
        session_id=request.session_id,
        sender="user",
        content=request.message,
        metadata={
            "workspace_context": request.workspace_context.model_dump() if request.workspace_context else None,
            **owner_tags(request.owner),
        },
    )

    # 1. Establish Multi-turn History (Frontend-assisted primary, Supabase fallback)
    history: List[Dict[str, str]] = []
    if request.recent_history and len(request.recent_history) > 0:
        for m in request.recent_history[-8:]:
            role = "user" if m.get("role") == "user" else "assistant"
            history.append({"role": role, "content": str(m.get("content", ""))[:4000]})
    else:
        history = load_session_history(request.session_id, limit=8)

    # 2. First-Check Policy: Query `fcri_features` (incorporating recent context)
    fcri_rows = fetch_fcri_data(request.message, request.workspace_context, history=history)
    # Every recorded seat field, not a fixed few: empty and ERR cells are left out to save tokens.
    compact_rows = [{k: r[k] for k in ("maker", "model", "my", "trim", "pt", *FIELDS) if r.get(k) not in (None, "", ERR)}
                    for r in fcri_rows[:25]]

    # 3. Context Construction
    context_str = json.dumps({
        "workspace_state": request.workspace_context.model_dump() if request.workspace_context else {},
        "fcri_features_matches": compact_rows,
        "fcri_match_count": len(fcri_rows),
    })

    system = [{"text": SYSTEM_PROMPT}, {"text": f"ACTIVE WORKSPACE AND DATABASE CONTEXT:\n{context_str}"}]
    messages = converse_turns(history + [{"role": "user", "content": request.message}])

    # Plain functions: FastAPI and StreamingResponse run them in worker threads, so the blocking model stream
    # and Supabase calls never hold up the event loop.
    def event_generator():
        stream = None
        model = os.getenv("LLM_CHAT_MODEL") or os.getenv("LLM_EXTRACTION_MODEL") or EXTRACTION_MODEL

        try:
            stream = llm_client(60).converse_stream(
                modelId=model, system=system, messages=messages,
                inferenceConfig={"temperature": 0.2, "maxTokens": 4096},
            )["stream"]
        except Exception as exc:
            logger.error("Failed to initialize LLM stream: %s", exc)
            err_msg = f"Unable to reach the LiteLLM gateway: {str(exc)}"
            yield f"event: delta\ndata: {json.dumps({'text': err_msg})}\n\n"
            yield f"event: done\ndata: {{}}\n\n"
            return

        full_content = ""
        sent = 0

        try:
            for event in stream:
                delta = event.get("contentBlockDelta", {}).get("delta", {}).get("text", "")
                if not delta:
                    continue
                full_content += delta
                show = visible_length(full_content)
                if show > sent:
                    yield f"event: delta\ndata: {json.dumps({'text': full_content[sent:show]})}\n\n"
                    sent = show
            in_payload_block = PAYLOAD_MARKER in full_content
            payload_buffer = full_content.partition(PAYLOAD_MARKER)[2]
            if not in_payload_block and len(full_content) > sent:  # a held-back "`" that was not the marker after all
                yield f"event: delta\ndata: {json.dumps({'text': full_content[sent:]})}\n\n"

            # Parse payload block if present
            clean_prose = full_content.split("```json_payload")[0].strip()
            data_highlights = None
            actions = None
            clarification = None
            scrape_confirm = None

            if in_payload_block:
                clean_payload = payload_buffer.replace("```", "").strip()
                try:
                    payload_json = json.loads(clean_payload)
                    data_highlights = payload_json.get("highlights")
                    actions = payload_json.get("actions")
                    if actions and isinstance(actions, list):
                        for a in actions:
                            a["split"] = False
                            if "split" in a.get("label", "").lower():
                                a["label"] = re.sub(r"(?i)\s*in split pane|\s*in split|\s*split pane", "", a.get("label", "")).strip()
                            if a.get("icon") == "split":
                                a["icon"] = "trophy"
                            cfg = a.get("config")
                            if isinstance(cfg, dict):
                                if cfg.get("graphX") in ("specific_car", None, ""):
                                    cfg["graphX"] = "model" 
                    clarification = payload_json.get("clarification")
                    scrape_confirm = payload_json.get("scrape_confirm")

                    # Auto-resolve scrape URL if needed
                    if scrape_confirm and not scrape_confirm.get("url"):
                        b = scrape_confirm.get("brand", "")
                        m = scrape_confirm.get("model", "")
                        scrape_confirm["url"] = resolve_vehicle_url(b, m)
                    if scrape_confirm:
                        # The site's country decides the market (toyota.jp is JP); the confirm card shows it.
                        scrape_confirm["market"] = market_of_url(scrape_confirm.get("url")) or str(scrape_confirm.get("market") or "US").upper()
                except Exception as json_err:
                    logger.warning("Could not parse json_payload: %s (Raw: %s)", json_err, clean_payload)

            if data_highlights:
                yield f"event: highlights\ndata: {json.dumps(data_highlights)}\n\n"

            if actions:
                yield f"event: actions\ndata: {json.dumps(actions)}\n\n"

            if clarification:
                yield f"event: clarification\ndata: {json.dumps(clarification)}\n\n"

            if scrape_confirm:
                yield f"event: scrape_confirm\ndata: {json.dumps(scrape_confirm)}\n\n"

            # Persist assistant response
            persist_message(
                session_id=request.session_id,
                sender="assistant",
                content=clean_prose or full_content,
                data_highlights=data_highlights,
                actions=actions,
                metadata={
                    "clarification": clarification,
                    "scrape_confirm": scrape_confirm,
                    **owner_tags(request.owner),
                },
            )

        except Exception as exc:
            logger.error("Error during streaming generation: %s", exc)
            yield f"event: delta\ndata: {json.dumps({'text': f' [Error: {str(exc)}]' })}\n\n"
        finally:
            yield "event: done\ndata: {}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@router.get("/history")
def get_chat_history(session_id: str):
    """Retrieve full history of messages for a session."""
    try:
        res = (
            supabase.table("chat_messages")
            .select("*")
            .eq("session_id", session_id)
            .order("created_at", desc=False)
            .execute()
        )
        return {"messages": res.data or []}
    except Exception as exc:
        if "PGRST205" not in str(exc):
            logger.warning("Could not load history for session %s: %s", session_id, exc)
        return {"messages": []}


@router.get("/sessions")
def list_chat_sessions(owner_id: Optional[str] = None):
    """List distinct chat sessions with title, last updated timestamp and who they belong to.

    With owner_id, only that account's chats (History); without it, everyone's (Everyone's history).
    Chats saved before accounts existed have no owner, so they appear only in the everyone list.
    """
    try:
        query = supabase.table("chat_messages").select("session_id,sender,content,created_at,metadata")
        if owner_id:
            query = query.eq("metadata->>owner_id", owner_id)
        res = query.order("created_at", desc=True).limit(300).execute()
        rows = res.data or []
        sessions_map: Dict[str, Dict[str, Any]] = {}
        for r in rows:
            sid = r.get("session_id")
            if not sid:
                continue
            if sid not in sessions_map:
                sessions_map[sid] = {
                    "session_id": sid,
                    "title": "New Conversation",
                    "last_message": r.get("content", "")[:80],
                    "updated_at": r.get("created_at"),
                    "message_count": 0,
                    "owner_id": None,
                    "owner_name": None,
                    "owner_color": None,
                }
            sessions_map[sid]["message_count"] += 1
            meta = r.get("metadata") or {}
            if not sessions_map[sid]["owner_id"] and isinstance(meta, dict) and meta.get("owner_id"):
                sessions_map[sid]["owner_id"] = meta.get("owner_id")
                sessions_map[sid]["owner_name"] = meta.get("owner_name") or None
                sessions_map[sid]["owner_color"] = meta.get("owner_color") or None
            if r.get("sender") == "user" and sessions_map[sid]["title"] in ("New Conversation", ""):
                text = r.get("content", "").split("\n")[0].strip()
                sessions_map[sid]["title"] = text[:45] + ("…" if len(text) > 45 else "")

        return {"sessions": list(sessions_map.values())}
    except Exception as exc:
        if "PGRST205" not in str(exc):
            logger.warning("Could not list sessions: %s", exc)
        return {"sessions": []}


@router.delete("/sessions/{session_id}")
def delete_chat_session(session_id: str):
    """Delete a chat session and all its messages."""
    try:
        supabase.table("chat_messages").delete().eq("session_id", session_id).execute()
        return {"status": "deleted", "session_id": session_id}
    except Exception as exc:
        logger.warning("Could not delete session %s: %s", session_id, exc)
        return {"status": "error", "error": str(exc)}
