"""FastAPI application entrypoint for MentorMap."""
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .api import auth
from .config import settings
from .database import init_db

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.environment != "production":
        await init_db()
        logger.info("Database initialized (non-production mode)")
    logger.info("%s started in %s environment", settings.app_name, settings.environment)
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Mobile Development Coordination Portal - web app for students, mentors, department heads and admin",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------- API routers
app.include_router(auth.router, prefix=settings.api_prefix)


# ---------------------------------------------------------------- health
@app.get("/health", tags=["System"])
async def health() -> dict:
    return {"status": "ok", "app": settings.app_name, "version": "1.0.0"}


# ---------------------------------------------------------------- static frontend
# Serve the single-page app from the same origin so the deployed frontend and
# API share one HTTPS URL (used for Render / single-service hosting).
_frontend_dir = Path(__file__).resolve().parents[2] / "frontend"
if _frontend_dir.is_dir():
    app.mount("/", StaticFiles(directory=_frontend_dir, html=True), name="static")