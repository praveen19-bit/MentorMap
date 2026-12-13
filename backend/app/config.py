"""Application configuration for MDCP backend."""
from __future__ import annotations

import os
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


def _apply_local_neon_env() -> None:
    for candidate in (Path(".env.local"), Path(__file__).resolve().parents[2] / ".env.local"):
        if candidate.is_file():
            for line in candidate.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k == "DATABASE_URL" and v and not os.environ.get(k):
                    os.environ[k] = v
            break


_apply_local_neon_env()


_DEFAULT_SECRET = "mdcp-dev-secret-key-change-in-production"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local", "../.env", "../.env.local"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Fail closed in production: the literal default below must never be
    # the secret a deployed service actually signs tokens with. Render
    # must provide SECRET_KEY as an env var (see render.yaml).
    def model_post_init(self, __context) -> None:
        if self.environment == "production":
            if not self.secret_key or self.secret_key == _DEFAULT_SECRET:
                raise ValueError(
                    "SECRET_KEY must be set to a long random value in production "
                    "(Render env var); refusing to start with the default secret."
                )
            if len(self.secret_key) < 32:
                raise ValueError("SECRET_KEY must be at least 32 characters in production.")
            if self.cors_origins.strip() == "*":
                raise ValueError(
                    "CORS_ORIGINS must be an explicit origin list in production "
                    "(e.g. https://your-frontend.onrender.com); '*' with "
                    "credentials is not allowed."
                )

    app_name: str = "Mobile Development Coordination Portal (MDCP)"
    api_prefix: str = "/api/v1"
    environment: str = "development"
    secret_key: str = "mdcp-dev-secret-key-change-in-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 480
    refresh_token_expire_days: int = 7
    cors_origins: str = "*"
    database_url: str = "sqlite:///./mentormap.db"
    upload_dir: str = "uploads"
    s3_endpoint_url: str = ""
    s3_bucket: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_region: str = "auto"
    # First admin for a fresh production database (see store.load_from_db).
    # Set both in Render as secrets; the admin is created with
    # must_change_password=True and must change the password on first login.
    # If unset, a fresh production DB starts with NO users at all.
    admin_email: str = ""
    admin_initial_password: str = ""
    # At-risk thresholds (PRD §11.3; read by the core worker via
    # getattr(settings, ...) with the same defaults).
    at_risk_no_update_days: int = 7
    at_risk_submission_deadline_days: int = 7
    # Optional ClamAV virus scanning for uploads (PRD §9 file safety).
    # Disabled by default; see services.storage.scan_upload().
    virus_scan_enabled: bool = False
    # ClamAV daemon over TCP (INSTREAM). When set, uploads are scanned
    # against clamd at this host:port and the scan FAILS CLOSED (see
    # services.storage.scan_upload). Takes precedence over the legacy
    # VIRUS_SCAN_ENABLED / clamdscan path when both are set.
    clamav_host: str = ""
    clamav_port: int = 3310
    clamav_timeout_seconds: int = 30
    # Outbound email (SMTP) for password-reset links and reminder
    # digests. When SMTP_HOST is empty no email is ever sent: the
    # forgot-password flow stays honest (see routers/auth.py) and
    # reminders are in-app only. See services/email.py.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_pass: str = ""
    smtp_from: str = ""
    # Public base URL of the frontend, used to build the password-reset
    # link emailed to users (``{APP_URL}/reset-password?token=...``).
    app_url: str = "http://localhost:3000"
    # Single-use password-reset tokens live this long (minutes).
    password_reset_token_expire_minutes: int = 60
    # Ticket SLA targets (hours) for GET /admin/analytics/sla.
    sla_first_response_hours: int = 24
    sla_resolution_hours: int = 72
    # Optional Sentry error tracking (see app/monitoring.py). No-op
    # when empty; sentry-sdk is an optional dependency.
    sentry_dsn: str = ""


settings = Settings()


