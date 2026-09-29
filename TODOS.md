# Implementation TODOs: Autonomous FCRI Benchmarking

### Done
- [x] `fcri_features.provenance` JSONB and unique key `(maker, model, my, trim, pt)`.
- [x] Seat collection pipeline (`services/seat_pipeline.py`): browser agent finds the official comparison,
      code reads every trim's cells, the LLM explains rows once, grounded web search fills gaps.
- [x] Missing-data semantics: `NA` = the car doesn't have it / can't apply, `ERR` = no source found.
- [x] Saved page routes: repeat runs re-open the pages instead of navigating again.
- [x] Dashboard: collection form for any brand/model/year/start page; evidence filters for NA and ERR.
- [x] Verified end to end on the 2026 Toyota Camry (all trims, MSRP, seating, curb weight, hybrid powertrain).

### Next
- [ ] Try a second manufacturer whose site allows automated browsers (automobiles.honda.com returned "Access Denied").
- [ ] Confirm with the benchmark owners: back seat of a 2-row car in `mid_*` (current) or `rr_*`?
- [ ] Decide whether "N-way" seats may imply height/tilt adjustment (currently they don't, so those fields are often `ERR`).
- [ ] Manually check a reference set of values against sources and track accuracy.
- [ ] Move collection into a durable worker so a backend restart doesn't stop a run.
