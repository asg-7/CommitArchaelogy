"""Configuration and pinned constants for Commit Archaeology."""

from __future__ import annotations

import json
from typing import Any

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from commit_archaeology import PARSER_VERSION

# D-03 operational limits
MAX_PARSED_FILES: int = 2_500
MAX_FETCHED_BYTES: int = 50 * 1024 * 1024  # 50 MB
MAX_FILE_BYTES: int = 1024 * 1024  # 1 MB
MAX_COMMITS: int = 5_000
STAGE_TIMEOUT_SEC: int = 120

DEFAULT_PARSER_VERSION: str = PARSER_VERSION


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "pgserver://.pgdata"
    llm_provider: str = "none"  # none | openai | anthropic | gemini
    llm_model: str = ""
    llm_api_key: str = ""
    admin_token: str = ""
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    rate_limit_submit_per_min: int = 15
    rate_limit_ask_per_min: int = 30
    max_parsed_files: int = MAX_PARSED_FILES
    max_fetched_bytes: int = MAX_FETCHED_BYTES
    max_file_bytes: int = MAX_FILE_BYTES
    max_commits: int = MAX_COMMITS
    stage_timeout_sec: int = STAGE_TIMEOUT_SEC

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _coerce_cors_origins(cls, value: Any) -> str:
        if isinstance(value, (list, tuple, set)):
            return ",".join(str(item).strip() for item in value if str(item).strip())
        return str(value) if value is not None else ""

    @property
    def cors_origins_list(self) -> list[str]:
        raw = self.cors_origins.strip()
        if not raw:
            return []
        if raw.startswith("["):
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    return [
                        str(origin).strip()
                        for origin in parsed
                        if str(origin).strip() and str(origin).strip() != "*"
                    ]
            except ValueError:
                pass
        return [origin.strip() for origin in raw.split(",") if origin.strip() and origin.strip() != "*"]


def get_settings() -> Settings:
    return Settings()
