# Implementation TODOs: Autonomous FCRI Benchmarking

---

### 1. Database & Schema
- [x] **Supabase JSONB Column:** Added `provenance JSONB DEFAULT '{}'::jsonb` to `fcri_features`.
- [x] **Composite Key Constraint:** Confirmed unique constraint on `fcri_features(maker, model, my, trim, pt)`.
- [x] **Schema Semantics:** Updated [`schemas/fcri_schema.py`](file:///c:/Desktop/Coding%20Projects/FCRI_Benchmarking/schemas/fcri_schema.py) with `provenance` JSONB mapping, source URLs, official source types, and verbatim citations.

---

### 2. Autonomous Navigation (`browser-use`)
- [x] **Dependencies:** Installed and configured `browser-use` and native `ChatGoogle` (`gemini-2.5-flash`).
- [x] **Navigation Service:** Implemented [`services/agent_scraper_service.py`](file:///c:/Desktop/Coding%20Projects/FCRI_Benchmarking/services/agent_scraper_service.py) with 5-step failsafe, domain whitelist lock, and auto-dismissal of cookie banners.
- [x] **Hybrid Handoff:** Live page handoff (`await browser_session.get_current_page()`) with `keep_alive=True` and deterministic DOM extraction.

---

### 3. Data Extraction & Media Storage
- [x] **Deterministic Scraper:** Implemented DOM table extraction & seating feature parsing with zero OCR hallucination.
- [x] **Raw Gallery Ingestion:** Stream full-resolution cabin photos directly to Supabase S3 (`vehicle-media/raw/{maker}/{model}/{my}/...`) via [`services/storage_service.py`](file:///c:/Desktop/Coding%20Projects/FCRI_Benchmarking/services/storage_service.py).
- [x] **Vision Verification Hook:** Integrated [`services/vision_service.py`](file:///c:/Desktop/Coding%20Projects/FCRI_Benchmarking/services/vision_service.py) (YOLO-World + Gemini micro-prompts) for switchpack detection (`dr_lumbar`, `dr_recline`) and attached visual proof into `fcri_features.provenance`.

---

### 4. API & Integration
- [x] **Agent Router:** Created [`routers/agent.py`](file:///c:/Desktop/Coding%20Projects/FCRI_Benchmarking/routers/agent.py) with:
  - `POST /api/agent/discover` (Tier 1 Lineup Discovery)
  - `POST /api/agent/scrape` (Tier 2 Autonomous Vehicle Worker)
- [x] **Register Router:** Included `agent_router` in [`main.py`](file:///c:/Desktop/Coding%20Projects/FCRI_Benchmarking/main.py). Verified HTTP 200 on all endpoints.

---

### 5. Frontend Evidence Display (Untouched per User Instruction)
- [ ] *(Preserved)* Frontend remains completely untouched per user directive ("dont edit the frontend at all in our plan"). Standard `/api/features` continues to serve dashboard.

---

### 6. Verification Status
- [x] **End-to-End Pipeline Verified:** Tested 2026 Camry end-to-end (4 steps, 1.63 MB DOM snapshot, S3 cabin photo uploaded, 5 trims extracted and upserted into `fcri_features` with `provenance`).


