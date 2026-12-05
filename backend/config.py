from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent
ENV_FILE = BACKEND_DIR / ".env"

load_dotenv(dotenv_path=ENV_FILE, override=False)

DEFAULT_DEV_DATABASE_URL = f"sqlite:///{(BACKEND_DIR / 'text_analyzer.db').as_posix()}"
DEFAULT_DEV_JWT_SECRET = "dev-only-insecure-jwt-secret-change-in-production-32b"


def normalize_database_url(url: str | None) -> str:
    # Normalize postgres:// / postgresql:// URLs to SQLAlchemy's psycopg3 dialect
    if not url or not url.strip():
        return DEFAULT_DEV_DATABASE_URL
    cleaned = url.strip()
    if cleaned.startswith("postgres://"):
        return "postgresql+psycopg://" + cleaned[len("postgres://") :]
    if cleaned.startswith("postgresql://"):
        return "postgresql+psycopg://" + cleaned[len("postgresql://") :]
    return cleaned


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    database_url: str = DEFAULT_DEV_DATABASE_URL
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    jwt_secret: str = DEFAULT_DEV_JWT_SECRET
    jwt_expire_minutes: int = 10080
    app_env: str = "development"
    cors_origins: str = "http://localhost:3000"
    cors_origin_regex: str = ""
    cookie_secure: bool = False
    ai_timeout_seconds: float = 20.0
    ai_max_retries: int = 2

    @field_validator("database_url", mode="before")
    @classmethod
    def _validate_database_url(cls, value: object) -> str:
        if value is None or (isinstance(value, str) and not value.strip()):
            return DEFAULT_DEV_DATABASE_URL
        return normalize_database_url(str(value))

    @field_validator("gemini_model", mode="before")
    @classmethod
    def _validate_gemini_model(cls, value: object) -> str:
        if value is None:
            return "gemini-3.5-flash-lite"
        cleaned = str(value).strip().strip("'\"").strip()
        return cleaned or "gemini-3.5-flash-lite"

    @field_validator("gemini_api_key", mode="before")
    @classmethod
    def _validate_gemini_api_key(cls, value: object) -> str:
        if value is None:
            return ""
        return str(value).strip().strip("'\"").strip()

    @field_validator("jwt_secret", mode="before")
    @classmethod
    def _validate_jwt_secret(cls, value: object) -> str:
        if value is None or (isinstance(value, str) and not value.strip()):
            return DEFAULT_DEV_JWT_SECRET
        return str(value).strip()

    @field_validator("jwt_expire_minutes", mode="before")
    @classmethod
    def _validate_jwt_expire_minutes(cls, value: object) -> int:
        if value is None or (isinstance(value, str) and not value.strip()):
            return 10080
        return int(value)

    @field_validator("cookie_secure", mode="before")
    @classmethod
    def _validate_cookie_secure(cls, value: object) -> bool:
        if isinstance(value, bool):
            return value
        if value is None or (isinstance(value, str) and not value.strip()):
            return False
        return str(value).strip().lower() in {"1", "true", "yes", "on"}

    @field_validator("app_env", mode="before")
    @classmethod
    def _validate_app_env(cls, value: object) -> str:
        if value is None or (isinstance(value, str) and not value.strip()):
            return "development"
        return str(value).strip().lower()

    @field_validator("cors_origin_regex", mode="before")
    @classmethod
    def _validate_cors_origin_regex(cls, value: object) -> str:
        if value is None:
            return ""
        return str(value).strip()

    @property
    def cors_origins_list(self) -> list[str]:
        raw = (self.cors_origins or "").strip()
        if not raw:
            return ["http://localhost:3000"]
        if raw.startswith("["):
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    return [str(item).strip() for item in parsed if str(item).strip()]
            except json.JSONDecodeError:
                pass
        return [origin.strip() for origin in raw.split(",") if origin.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
