import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from routers.features import router as features_router
from routers.vision import router as vision_router
from routers.agent import router as agent_router

app = FastAPI(title="Honda FCRI Benchmarking API")

app.include_router(features_router)
# Data collection (scraping) and vision endpoints are off unless explicitly enabled, so the public site is read-only.
if os.getenv("ENABLE_COLLECTION", "").lower() in ("1", "true", "yes"):
    app.include_router(vision_router)
    app.include_router(agent_router)


@app.get("/health")
def health():
    return {"status": "ok"}


# Serve the built dashboard (Docker image) at "/"; fall back to an API banner in local dev.
STATIC_DIR = Path(__file__).parent / "static"
if STATIC_DIR.is_dir():
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="dashboard")
else:
    @app.get("/")
    def root():
        return {"message": "FCRI Benchmarking API is running", "docs": "/docs"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
