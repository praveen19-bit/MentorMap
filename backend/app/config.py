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
                if k == "DATABASE_URL" and v:
                    os.environ[k] = v
            break


_apply_local_neon_env()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local", "../.env", "../.env.local"),
        env_file_encoding="utf-8",
        extra="ignore",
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


settings = Settings()


