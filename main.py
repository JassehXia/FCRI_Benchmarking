from typing import Optional
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="Honda FCRI Benchmarking API")


# --- Health & Root ---
@app.get("/")
def root():
    return {"message": "FCRI Benchmarking API is running", "docs": "/docs"}

@app.get("/health")
def health():
    return {"status": "ok"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
