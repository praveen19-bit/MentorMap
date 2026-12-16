"""FastAPI application entrypoint for Mobile Development Coordination Portal (MDCP)."""
from __future__ import annotations

import json
import logging
import time
import uuid
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from starlette.middleware.base import BaseHTTPMiddleware

from .config import settings
from .monitoring import init_sentry
from .routers import admin, auth, mentors, notifications, problems, public, resources, students, submissions, tasks, teams, tickets
from .security import (
    RATE_LIMIT_BULK_RESET_PASSWORD,
    RATE_LIMIT_CSV_IMPORT_CONFIRM,
    RATE_LIMIT_CSV_IMPORT_PREVIEW,
    RATE_LIMIT_PURGE_DEMO_DATA,
    RATE_LIMIT_UPLOAD,
    check_path_rate_limit,
    get_client_ip,
    get_current_user,
    limiter,
    visible_team_ids,
)
from .store import annotate_teams_at_risk, public_task, public_ticket, store

# ---------------------------------------------------------------------------
# Structured (JSON-ish) logging
# ---------------------------------------------------------------------------


class _JsonFormatter(logging.Formatter):
    """One JSON object per log line: timestamp, level, logger, message,
    plus any extra fields passed via ``extra={}``."""

    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, Any] = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        for key in ("request_id", "method", "path", "status", "duration_ms", "client_ip"):
            if hasattr(record, key):
                entry[key] = getattr(record, key)
        if record.exc_info:
            entry["exc"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


_handler = logging.StreamHandler()
_handler.setFormatter(_JsonFormatter())
_root_logger = logging.getLogger()
_root_logger.handlers = [_handler]
_root_logger.setLevel(logging.INFO)
logger = logging.getLogger("mentormap")

# Optional Sentry error tracking: no-op when SENTRY_DSN is unset
# (see app/monitoring.py). Runs before the app serves traffic.
init_sentry()

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Coordinates 1,000+ college students in teams of 4 with mentors, department heads, and admin.",
    # Interactive docs expose every endpoint/schema; disable them in prod.
    docs_url=None if settings.environment == "production" else "/docs",
    redoc_url=None if settings.environment == "production" else "/redoc",
    openapi_url=None if settings.environment == "production" else "/openapi.json",
)

# slowapi: the shared limiter lives in security.py; auth endpoints carry
# @limiter.limit(...) decorators. Register the middleware + handler here.
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

_allowed_origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    # Credentialed requests with a "*" origin are rejected by browsers
    # anyway; only send credentials for an explicit allow-list.
    allow_credentials="*" not in _allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Security headers (audit 3.14).

    CSP is deliberately not ``default-src 'none'``: the legacy frontend
    is a single HTML file with inline scripts/styles and Google Fonts,
    so ``'unsafe-inline'`` is required until it is rebuilt. The headers
    that do real work here are ``frame-ancestors 'none'`` /
    ``X-Frame-Options: DENY`` (clickjacking), ``nosniff`` (content
    sniffing — matters for user uploads), and HSTS in production only
    (never send HSTS from a local dev server).
    """

    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        csp = (
            "default-src 'self'; "
            "script-src 'self' 'unsafe-inline'; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; "
            "img-src 'self' data:; connect-src 'self'; "
            "frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
        )
        response.headers["Content-Security-Policy"] = csp
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if settings.environment == "production":
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response


class RequestIdMiddleware(BaseHTTPMiddleware):
    """Assign/echo ``X-Request-ID`` and log one JSON line per request."""

    async def dispatch(self, request: Request, call_next):
        request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
        request.state.request_id = request_id
        start = time.monotonic()
        response = await call_next(request)
        duration_ms = round((time.monotonic() - start) * 1000, 1)
        response.headers["X-Request-ID"] = request_id
        logger.info(
            "%s %s -> %s",
            request.method,
            request.url.path,
            response.status_code,
            extra={
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "status": response.status_code,
                "duration_ms": duration_ms,
                "client_ip": get_client_ip(request),
            },
        )
        return response


# Rate limits for the heavy endpoints whose routers this workstream may
# not edit (CSV import in students.py, uploads in admin.py). slowapi
# decorators cannot be added to them from here, so a small sliding-window
# check (security.check_path_rate_limit, same in-memory approach as the
# login lockout) runs in middleware instead. The coordinator may replace
# this with @limiter.limit decorators in those routers — same limits,
# same env vars — and delete this block; do not run both.
_PATH_LIMITS: tuple[tuple[str, str, tuple[int, int]], ...] = (
    ("POST", f"{settings.api_prefix}/students/import/preview", RATE_LIMIT_CSV_IMPORT_PREVIEW),
    ("POST", f"{settings.api_prefix}/students/import/confirm", RATE_LIMIT_CSV_IMPORT_CONFIRM),
    ("POST", f"{settings.api_prefix}/uploads", RATE_LIMIT_UPLOAD),
    ("POST", f"{settings.api_prefix}/admin/purge-demo-data", RATE_LIMIT_PURGE_DEMO_DATA),
    ("POST", f"{settings.api_prefix}/admin/users/bulk-reset-password", RATE_LIMIT_BULK_RESET_PASSWORD),
)


class PathRateLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        for method, path, (max_requests, window_s) in _PATH_LIMITS:
            # startswith match so /students/import/confirm/{batch_id} is covered.
            if request.method == method and (
                request.url.path == path or request.url.path.startswith(path + "/")
            ):
                key = f"{get_client_ip(request)}|{method} {path}"
                if not check_path_rate_limit(key, max_requests, window_s):
                    return JSONResponse(
                        status_code=429,
                        content={"detail": "Too many requests. Try again later."},
                        headers={"Retry-After": str(window_s)},
                    )
                break
        return await call_next(request)


# add_middleware: the LAST added runs FIRST (outermost). Desired order
# (outer -> inner): request-id/logging -> path rate limits -> security
# headers -> gzip -> CORS -> slowapi -> routes.
from slowapi.middleware import SlowAPIMiddleware  # noqa: E402  (after app creation, keeps imports grouped)

app.add_middleware(SlowAPIMiddleware)
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(PathRateLimitMiddleware)
app.add_middleware(RequestIdMiddleware)


@app.middleware("http")
async def persist_mutations(request: Request, call_next):
    response = await call_next(request)
    if (
        request.method in ("POST", "PUT", "PATCH", "DELETE")
        and request.url.path.startswith(settings.api_prefix)
        and response.status_code < 400
    ):
        store.save_to_db()
    return response

for rtr in (
    auth.router,
    public.router,
    notifications.router,
    students.router,
    teams.router,
    mentors.router,
    problems.router,
    tasks.router,
    tasks.milestones_router,
    tickets.router,
    resources.router,
    submissions.router,
    admin.router,
):
    app.include_router(rtr, prefix=settings.api_prefix)


@app.get("/health", tags=["System"])
def health() -> dict[str, str]:
    return {"status": "ok", "app": "MDCP", "version": "1.0.0"}


@app.get(f"{settings.api_prefix}/bootstrap", tags=["System"])
def bootstrap(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Hydrate role-scoped workspace data for the authenticated user."""
    tids = visible_team_ids(current_user)
    role = current_user["role"]
    dept = current_user.get("dept")

    if role == "admin":
        students_list = store.students
        mentors_list = store.mentors
    elif role == "department_head":
        students_list = [s for s in store.students if s["dept"] == dept]
        mentors_list = [m for m in store.mentors if m["dept"] == dept]
    else:
        students_list = [s for s in store.students if s.get("teamId") in tids]
        # Scope leak fix (audit 1.15): students/mentors used to receive
        # every mentor in the portal, with emails. Now only the mentors
        # of the caller's visible teams.
        _mentor_ids = {t.get("mentorId") for t in store.teams if t["id"] in tids}
        mentors_list = [m for m in store.mentors if m["id"] in _mentor_ids]

    return {
        "students": students_list,
        # Teams carry computed atRisk/atRiskReasons (PRD §11.3 — computed
        # on read, never stored); tasks/tickets carry normalised
        # timestamped history/timeline entries.
        "teams": annotate_teams_at_risk(t for t in store.teams if t["id"] in tids),
        "tasks": [public_task(t) for t in store.tasks if t["teamId"] in tids],
        "tickets": [public_ticket(t) for t in store.tickets if t["teamId"] in tids],
        "mentors": mentors_list,
        "departments": store.departments,
        "problems": store.problems,
        "resources": store.resources,
        "announcements": store.announcements,
        "milestones": store.milestones,
        "settings": store.settings,
        "notifications": [n for n in store.notifications if n["userId"] in (current_user["id"], "all")],
        "auditLogs": store.audit_logs if role in ("admin", "department_head") else [],
    }


_frontend_dir = Path(__file__).resolve().parents[2] / "frontend"
# Serve the committed Vite build (frontend/dist) when present; fall back to
# the legacy single-file frontend/ otherwise. /health and /api routes are
# registered above, so this catch-all mount never shadows them.
_dist_dir = _frontend_dir / "dist"
_static_dir = _dist_dir if (_dist_dir / "index.html").is_file() else _frontend_dir
if _static_dir.is_dir():
    app.mount("/", StaticFiles(directory=_static_dir, html=True), name="static")
