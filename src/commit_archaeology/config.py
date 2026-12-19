"""Configuration and pinned constants for Commit Archaeology."""

from __future__ import annotations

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
    admin_token: str = "dev-admin-token"
    rate_limit_submit_per_min: int = 15
    rate_limit_ask_per_min: int = 30
    max_parsed_files: int = MAX_PARSED_FILES
    max_fetched_bytes: int = MAX_FETCHED_BYTES
    max_file_bytes: int = MAX_FILE_BYTES
    max_commits: int = MAX_COMMITS
    stage_timeout_sec: int = STAGE_TIMEOUT_SEC


def get_settings() -> Settings:
    return Settings()
