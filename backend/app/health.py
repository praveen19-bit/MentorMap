"""Standalone database-free health endpoint for MDCP startup checks."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware


app = FastAPI(title="MDCP", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET"],
    allow_headers=["*"],
)


@app.get("/health", tags=["System"])
async def health() -> dict[str, str]:
    """Report process health without importing application or database modules."""
    return {"status": "ok", "app": "MDCP", "version": "1.0.0"}
