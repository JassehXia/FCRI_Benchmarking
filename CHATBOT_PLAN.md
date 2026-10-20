# Autonomous Chatbot Copilot & Informatics Plan

## Executive Summary & Objectives

The goal is to upgrade the FCRI Benchmarking Chatbot (`ChatbotSidebar`) from static regex matching into an intelligent, active copilot that drives the entire benchmarking workspace with real-time streaming responses, persistent session memory, workspace awareness, and window-orchestrated informatics.

The copilot operates strictly against the verified scraped dataset (**`fcri_features`** only, completely bypassing legacy `2025_data`), and has two primary responsibilities:

1. **Capability A — Database Retrieval & Workspace Window Informatics (`fcri_features` only):**
   - Stream responses token-by-token in real time.
   - Retain multi-turn conversation memory backed by a persistent Supabase table (`chat_messages`).
   - Maintain real-time **Workspace Awareness**: implicitly knows what window, vehicle, and filters the user is currently inspecting.
   - Retrieve, filter, and compare verified seating benchmark data from `fcri_features`.
   - Primarily open and pre-configure full analytical workspace windows (`WinLossBenchmark`, `GraphsPage`, `TrimSpecDeepDive`, `PriceTierAnalysis`, `DataTable`) in either Pane 1 or Split Pane 2.
2. **Capability B — Smart Requirements Gathering & Autonomous Scraping:**
   - **First-Check Policy:** When a vehicle is requested, the bot immediately checks `fcri_features` first.
     - **If data is found:** Streams analysis and existing data immediately, providing one-click workspace opening buttons along with a re-scrape action (e.g., *"🔄 Update / Re-scrape vehicle"*).
     - **If data is NOT found:** Enters structured requirements collection mode, asking clarifying questions.
   - **LLM Context Sufficiency Gatekeeper:** The LLM evaluates whether the user has provided enough concrete context (Brand, Model, Year, Powertrain, Scope) to navigate and scrape efficiently without burning calls.
   - **User Permission Guardrail:** Once context is verified, presents an explicit **[Confirm & Start Scrape]** button. Never scrapes without approval.
   - Displays live collection progress in chat and immediately loads the newly scraped vehicle into the workspace.

---

## Workspace Awareness & Context Flow

When a user submits a prompt, `ChatbotSidebar` forwards the current workspace state:

```json
{
  "message": "Compare its driver lumbar to the competitor",
  "sessionId": "sess_abc123",
  "workspaceContext": {
    "activeWindow": "specsheet",
    "splitMode": "none",
    "focusedVehicle": { "maker": "HONDA", "model": "ODYSSEY", "my": "2026" },
    "globalFilters": { "maker": "HONDA", "year": "2026" }
  }
}
```

The LLM instantly understands that *"its driver lumbar"* refers to the 2026 Honda Odyssey without requiring the user to re-type vehicle names.

---

## Supabase Chat Memory & Vector Search Strategy

### 1. Persistent Chat Memory Schema (`chat_messages`)
To maintain conversational history across sessions, a dedicated table in Supabase stores messages and emitted action metadata:

```sql
CREATE TABLE IF NOT EXISTS chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id TEXT NOT NULL,
    sender TEXT NOT NULL CHECK (sender IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    data_highlights JSONB DEFAULT NULL,
    actions JSONB DEFAULT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, created_at ASC);
```

### 2. Tabular vs. Vector Database Strategy (`pgvector`)
**Recommendation:** A **Hybrid Architecture** is best for this domain:
- **Exact Tabular Benchmarking (`fcri_features` via SQL/JSONB):**
  - Automotive seat benchmarking relies on exact values: `8WAY`, `PWR`, `MAN`, `$38,450 MSRP`, `Standard vs Optional`.
  - Structured queries (SQL) are 100% accurate, fast, and prevent semantic hallucination.
- **Vector Database (Supabase `pgvector` periodically updated):**
  - Highly effective for **unstructured qualitative evidence**:
    1. Verbatim customer reviews / forum feedback in `VerbatimsPage`.
    2. Marketing brochure excerpts and footnotes that describe vague seating features (e.g., *"Zero-gravity posture cushion technology"* or *"Active motion massage"*).
    3. Semantic search when users ask conceptual questions (e.g. *"Which models have comfort seats designed for long-distance driving fatigue?"*).
  - **Plan:** Keep `fcri_features` as the structured source of truth, and periodically generate embeddings for verbatim evidence quotes and brochure texts into a vector table (`feature_embeddings`) using OpenAI or Gemini text-embedding models.

---

## Response & UI Design Specification

The chatbot response format matches the proven workspace design pattern with real-time SSE streaming:

```text
┌────────────────────────────────────────────────────────┐
│  Assistant Message (Streaming Token-by-Token)          │
│                                                        │
│  • **Driver Articulation**: CR-V offers 8-way power... │
│  • **Front Passenger Seat**: Honda CR-V features...    │
│  • **Seat Heating & Ventilation**: Both offer...       │
│  • **2nd Row Recline**: CR-V features class-leading... │
│                                                        │
│  ┌──────────────────────────────────────────────────┐  │
│  │ ✨ Head-to-Head Comparison Summary               │  │
│  │  > Honda CR-V: 6 Trims ($30.1k - $41.2k MSRP)    │  │
│  │  > Toyota RAV4: 13 Trims ($29.8k - $40.5k MSRP)  │  │
│  │  > Win for Honda: Passenger power articulation...│  │
│  │  > Win for Toyota: Front seat heating at lower...│  │
│  └──────────────────────────────────────────────────┘  │
│                                                        │
│  [ 🏆 Open Win / Loss Benchmark (CR-V vs RAV4)       ] │
│  [ 📈 Plot in Graph Studio (4-Way Shootout)          ] │
│  [ 📄 Honda CR-V Spec Deep Dive                      ] │
│  [ 🗔 Compare in Split Pane                           ] │
│  [ 🔄 Re-scrape / Check for Online Updates           ] │
└────────────────────────────────────────────────────────┘
```

---

## Technical Architecture & Streaming Protocol

```text
User Natural Language Query + Workspace Context
             │
             ▼
   [ ChatbotSidebar.tsx ]
             │
      POST /api/chat (Accept: text/event-stream)
             │
             ▼
   [ FastAPI: routers/chat.py ]
   • Loads recent conversation from `chat_messages`
   • Injects active workspace context
             │
   LiteLLM Gateway (Gemini 3 Flash, streaming=True)
             │
             ├── [Check fcri_features] ──> SQL Lookup in fcri_features
             │     ├─ FOUND: Stream Specs + Open Studio Actions + [Re-scrape Button]
             │     └─ NOT FOUND:
             │           ├─ Insufficient Context? Ask clarifying questions
             │           └─ Sufficient Context? Emit [Confirm & Start Scrape] card
             │
             ├── SSE Event: "delta" ──────────> Word-by-word streaming text
             ├── SSE Event: "highlights" ─────> JSON dataHighlights payload
             ├── SSE Event: "actions" ────────> JSON workspace window actions
             └── SSE Event: "scrape_confirm" ─> Scrape confirmation card
             │
             ▼
   [ Save assistant message & actions into chat_messages ]
```

---

## Capability Specifications

### Capability A: Database Retrieval & Workspace Window Informatics (`fcri_features` Only)

1. **Strict Data Source Boundary:**
   - The chatbot **only queries `fcri_features`**. Legacy `2025_data` is excluded.
2. **Context-Aware Reasoning:**
   - Evaluates active window, open vehicle, and active filters.
   - Example: User is viewing Odyssey in `specsheet` and types *"Show competitor pricing"* -> Chatbot plots Pacifica, Sienna, and Carnival in `GraphsPage`.
3. **Primary Window Orchestration (Pane 1 vs Split Pane 2):**
   - **Win/Loss Benchmark:** When user asks to compare 2 vehicles head-to-head.
   - **Graph Studio (Builder):** When user asks about trends, correlations (e.g. MSRP vs Power seats), or multi-car comparisons.
   - **Price Tier Analysis:** When user asks about feature availability by budget ($30k, $40k, $50k+).
   - **Trim Spec Deep Dive:** When user focuses on a single vehicle's trim ladder.
   - **Data Table:** When user wants an exhaustive tabular audit or filtered export.
   - **Split Pane Action:** Provides dedicated action pills to open directly in Split Pane 2 (`split: true`) so the user never loses their primary view.

---

### Capability B: Smart Requirements Gathering & Autonomous Scraping

1. **First-Check Policy (Database Lookup First):**
   - Check `fcri_features` for the requested vehicle (`maker`, `model`, `my`).
   - If found: Stream existing data, display highlights, informatics buttons, and a **`[🔄 Re-scrape / Check for Updates]`** button.
   - If not found: Proceed to Context Sufficiency Evaluation.

2. **LLM Context Sufficiency Gatekeeper:**
   - The LLM assesses whether it has enough specific information to run an efficient scrape:
     - Missing Model Year? Ask: *"Which model year should I benchmark (e.g. 2025 or 2026)?"*
     - Ambiguous Powertrain? Ask: *"Should I target the standard gas trims, hybrid trims, or both?"*
     - Ambiguous Brand/Model? Ask for clarification.
   - The bot continues conversational dialog until context is unambiguous.

3. **Explicit User Confirmation Card:**
   - Once the LLM determines context is sufficient, it generates a structured confirmation card:
     > *"I have the required details to benchmark the **2025 Nissan Altima** (All Trims, US Market, nissanusa.com). Estimated call budget: 12-16 model calls.*
     > 
     > *Would you like to initiate the autonomous collection run?"*
     >
     > **[Confirm & Start Scrape]**   **[Cancel]**

4. **Live Execution & Handoff:**
   - On click, calls `POST /api/agent/collect`.
   - Embeds the live progress polling card (`discovering` → `reading tables` → `settling facts`).
   - On completion, triggers workspace data refresh (`setRefreshCount(c => c + 1)`) and displays **[Open in Spec Deep Dive]** and **[View in Data Table]**.

---

## Implementation Roadmap

### Phase 1: Database Migration & Backend Chat API (`routers/chat.py`)
- [ ] Create Supabase migration for `chat_messages` table.
- [ ] Implement `routers/chat.py` with SSE streaming endpoint `POST /api/chat`.
- [ ] Load and persist conversation history per session.
- [ ] Implement database lookup restricted exclusively to `fcri_features`.
- [ ] Implement workspace awareness ingestion (active window, focused car, filters).
- [ ] Implement LLM context sufficiency gatekeeper and scrape confirmation generation.
- [ ] Wire `/api/chat` into `main.py`.

### Phase 2: Frontend Chatbot UI Enhancement (`ChatbotSidebar.tsx`)
- [ ] Connect `ChatbotSidebar.tsx` to SSE stream reader.
- [ ] Pass `sessionId` and `workspaceContext` with every request.
- [ ] Render real-time word-by-word streaming text.
- [ ] Render amber `dataHighlights` card upon stream completion.
- [ ] Render action pills (Pane 1 vs Split Pane 2) with Lucide icons.
- [ ] Render the interactive **[Confirm & Start Scrape]** card.
- [ ] Render live `ScrapeJobProgress` widget polling `/api/agent/collections/{id}`.

### Phase 3: Workspace Integration (`VSCodeWorkspace.tsx`)
- [ ] Feed active editor state, focused vehicle, and global filters into `ChatbotSidebar`.
- [ ] Connect action buttons to `onOpenWindow(windowId, split, config)`.
- [ ] Connect collection completion to `setRefreshCount(c => c + 1)`.

### Phase 4: Vector DB Hybrid Search (Follow-Up Extension)
- [ ] Set up `pgvector` on Supabase.
- [ ] Embed unstructured brochure citations and customer verbatims for qualitative semantic search.
- [ ] Connect hybrid search to `/api/chat`.

### Phase 5: Verification & End-to-End Testing
- [ ] Test context awareness: open vehicle in workspace and ask relative questions without typing car name.
- [ ] Test multi-turn memory: ask follow-up questions referencing previous answers.
- [ ] Test missing vehicle scrape flow: clarify missing year/powertrain -> confirm button -> live collection -> handoff into workspace.

### Phase 5: Verification & End-to-End Testing
- [ ] Test context awareness: open vehicle in workspace and ask relative questions without typing car name.
- [ ] Test multi-turn memory: ask follow-up questions referencing previous answers.
- [ ] Test missing vehicle scrape flow: clarify missing year/powertrain -> confirm button -> live collection -> handoff into workspace.

