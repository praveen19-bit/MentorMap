"""Application configuration for MDCP backend."""
from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Mobile Development Coordination Portal (MDCP)"
    api_prefix: str = "/api/v1"
    environment: str = "development"
    secret_key: str = "mdcp-dev-secret-key-change-in-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 480
    refresh_token_expire_days: int = 7
    cors_origins: str = "*"


settings = Settings()
