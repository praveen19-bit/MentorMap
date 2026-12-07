"""MDCP configuration from environment variables using pydantic-settings."""
from pydantic import Field, validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    app_name: str = Field(default="MentorMap", description="Application name")
    api_prefix: str = Field(default="/api/v1", description="API route prefix")
    environment: str = Field(default="development", description="Environment: development, staging, production")
    database_url: str = Field(default="sqlite+aiosqlite:///./mdcp.db", description="PostgreSQL connection URL")
    secret_key: str = Field(default="change-me-in-production", description="Secret key for JWT signing")
    algorithm: str = Field(default="HS256", description="JWT algorithm")
    access_token_expire_minutes: int = Field(default=15, description="Access token expiry in minutes")
    refresh_token_expire_days: int = Field(default=7, description="Refresh token expiry in days")
    allow_self_registration: bool = Field(default=False, description="Allow self-registration")
    team_size: int = Field(default=4, ge=1, le=10, description="Default team size")
    max_upload_mb: int = Field(default=2, ge=1, le=10, description="Max upload size in MB")
    allowed_file_types: str = Field(
        default="jpg,jpeg,png,pdf,xlsx,csv",
        description="Comma-separated list of allowed file types",
    )
    cors_origins: str = Field(
        default="http://localhost:3000,http://127.0.0.1:3000",
        description="Comma-separated list of CORS origins",
    )

    @validator("allowed_file_types")
    def validate_file_types(cls, v):
        types = [t.strip().lower() for t in v.split(",")]
        return ",".join(types)

    @validator("cors_origins")
    def validate_cors_origins(cls, v):
        return [o.strip() for o in v.split(",") if o.strip()]

    @property
    def cors_origin_list(self):
        return self.cors_origins


# Singleton instance
settings = Settings()