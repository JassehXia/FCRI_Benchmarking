import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from routers.features import router as features_router
from routers.chat import router as chat_router
from routers.agent import router as agent_router
from routers.vision import router as vision_router
from routers.media import router as media_router

app = FastAPI(title="Honda FCRI Benchmarking API")

# Enable CORS for local development and dashboard ports
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Decoupled routers: features, chat copilot, autonomous agent, vision, and on-demand feature pictures
app.include_router(features_router)
app.include_router(chat_router)
app.include_router(agent_router)
app.include_router(vision_router)
app.include_router(media_router)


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
    # With reload on Windows, uvicorn's default loop is SelectorEventLoop, which can't spawn
    # subprocesses (Playwright needs to). "none" keeps asyncio's default ProactorEventLoop.
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True, loop="none")
