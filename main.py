from fastapi import FastAPI
from routers.features import router as features_router
from routers.scrapes import router as scrapes_router
from routers.toyota import router as toyota_router
from routers.interpretation import router as interpretation_router
from routers.vision import router as vision_router
from routers.agent import router as agent_router

app = FastAPI(title="Honda FCRI Benchmarking API")

# Include routers
app.include_router(features_router)
app.include_router(scrapes_router)
app.include_router(toyota_router)
app.include_router(interpretation_router)
app.include_router(vision_router)
app.include_router(agent_router)


@app.get("/")
def root():
    return {"message": "FCRI Benchmarking API is running", "docs": "/docs"}


@app.get("/health")
def health():
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
