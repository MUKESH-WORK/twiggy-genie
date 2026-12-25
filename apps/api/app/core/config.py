from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_RESOLVED_PARENTS = Path(__file__).resolve().parents
REPO_ROOT = _RESOLVED_PARENTS[4] if len(_RESOLVED_PARENTS) > 4 else _RESOLVED_PARENTS[2]
ENV_FILE = REPO_ROOT / ".env"


@dataclass(frozen=True)
class DeliveryConfig:
    default_delivery_fee_inr: float
    tax_rate_percent: float
    default_city_distance_km: float
    avg_speed_kmph: float
    eta_buffer_mins: int


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE) if ENV_FILE.exists() else None,
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Runtime
    node_env: str = Field(default="development", alias="NODE_ENV")
    app_env: str | None = Field(default=None, alias="APP_ENV")
    host: str = Field(default="127.0.0.1", alias="HOST")
    api_host: str | None = Field(default=None, alias="API_HOST")
    port: int = Field(default=4000, alias="PORT")
    api_port: int | None = Field(default=None, alias="API_PORT")
    allowed_origins: str = Field(default="http://localhost:5173", alias="ALLOWED_ORIGINS")
    cors_origins: str | None = Field(default=None, alias="CORS_ORIGINS")
    timezone: str = Field(default="Asia/Kolkata", alias="TIMEZONE")

    # Database
    database_url: str = Field(..., alias="DATABASE_URL")
    database_migration_url: str | None = Field(default=None, alias="DATABASE_MIGRATION_URL")
    pgsslmode: Literal["disable", "require", "prefer", "verify-full"] = Field(
        default="disable", alias="PGSSLMODE"
    )
    db_pool_max: int = Field(default=10, alias="DB_POOL_MAX")
    db_connection_timeout_ms: int = Field(default=5000, alias="DB_CONNECTION_TIMEOUT_MS")
    db_idle_timeout_ms: int = Field(default=30000, alias="DB_IDLE_TIMEOUT_MS")

    # Auth & Tokens
    web_token_ttl_hours: int = Field(default=168, alias="WEB_TOKEN_TTL_HOURS")
    eval_token_ttl_hours: int = Field(default=24, alias="EVAL_TOKEN_TTL_HOURS")
    eval_rate_limit_per_min: int = Field(default=60, alias="EVAL_RATE_LIMIT_PER_MIN")

    # Orders & Simulator
    confirmation_ttl_seconds: int = Field(default=300, alias="CONFIRMATION_TTL_SECONDS")
    high_value_threshold: float = Field(default=2000.0, alias="HIGH_VALUE_THRESHOLD")
    simulator_tick_ms: int = Field(default=5000, alias="SIMULATOR_TICK_MS")
    sim_stage_ms: str = Field(default="20000,30000,35000,35000", alias="SIM_STAGE_MS")

    # Delivery & ETA
    default_delivery_fee_inr: float = Field(default=30.0, alias="DEFAULT_DELIVERY_FEE_INR")
    tax_rate_percent: float = Field(default=5.0, alias="TAX_RATE_PERCENT")
    default_city_distance_km: float = Field(default=4.0, alias="DEFAULT_CITY_DISTANCE_KM")
    avg_speed_kmph: float = Field(default=22.0, alias="AVG_SPEED_KMPH")
    eta_buffer_mins: int = Field(default=5, alias="ETA_BUFFER_MINS")

    # Guardrails
    block_empty_allergens_for_allergic_users: bool = Field(
        default=True, alias="BLOCK_EMPTY_ALLERGENS_FOR_ALLERGIC_USERS"
    )

    # MCP
    mcp_server_internal_url: str | None = Field(default=None, alias="MCP_SERVER_INTERNAL_URL")
    mcp_server_url: str | None = Field(default=None, alias="MCP_SERVER_URL")
    mcp_resource_uri: str | None = Field(default=None, alias="MCP_RESOURCE_URI")
    mcp_allowed_hosts: str | None = Field(default=None, alias="MCP_ALLOWED_HOSTS")

    # AI provider boundaries (supports Bedrock primary + automatic Gemini/Cloudflare/Groq fallback)
    ai_provider: Literal["none", "bedrock", "gemini", "cloudflare", "groq", "ollama"] = Field(
        default="none", alias="AI_PROVIDER"
    )
    ai_fallback_providers: str = Field(
        default="gemini,cloudflare,groq", alias="AI_FALLBACK_PROVIDERS"
    )
    aws_region: str = Field(default="ap-south-1", alias="AWS_REGION")
    aws_access_key_id: str | None = Field(default=None, alias="AWS_ACCESS_KEY_ID")
    aws_secret_access_key: str | None = Field(default=None, alias="AWS_SECRET_ACCESS_KEY")
    aws_session_token: str | None = Field(default=None, alias="AWS_SESSION_TOKEN")
    bedrock_model_id: str = Field(
        default="global.anthropic.claude-haiku-5-5", alias="BEDROCK_MODEL_ID"
    )
    bedrock_use_iam_role: bool = Field(default=False, alias="BEDROCK_USE_IAM_ROLE")
    gemini_api_key: str | None = Field(default=None, alias="GEMINI_API_KEY")
    gemini_model: str = Field(default="gemini-3.5-flash-lite", alias="GEMINI_MODEL")
    cloudflare_account_id: str | None = Field(default=None, alias="CLOUDFLARE_ACCOUNT_ID")
    cloudflare_api_token: str | None = Field(default=None, alias="CLOUDFLARE_API_TOKEN")
    cloudflare_ai_model: str = Field(
        default="@cf/meta/llama-3.3-70b-instruct-fp8-fast", alias="CLOUDFLARE_AI_MODEL"
    )
    groq_api_key: str | None = Field(default=None, alias="GROQ_API_KEY")
    groq_model: str = Field(default="openai/gpt-oss-120b", alias="GROQ_MODEL")
    ollama_base_url: str = Field(default="http://127.0.0.1:11434", alias="OLLAMA_BASE_URL")
    ollama_model: str | None = Field(default=None, alias="OLLAMA_MODEL")
    llm_price_in_per_1m: float = Field(default=0.30, alias="LLM_PRICE_IN_PER_1M")
    llm_price_out_per_1m: float = Field(default=2.50, alias="LLM_PRICE_OUT_PER_1M")

    @model_validator(mode="after")
    def _resolve_aliases(self) -> "Settings":
        if self.app_env is None:
            self.app_env = self.node_env
        if self.api_host is None:
            self.api_host = self.host
        if self.api_port is None:
            self.api_port = self.port
        if self.cors_origins is None:
            self.cors_origins = self.allowed_origins
        return self

    @property
    def effective_host(self) -> str:
        return self.api_host or self.host

    @property
    def effective_port(self) -> int:
        return self.api_port or self.port

    @property
    def cors_origin_list(self) -> list[str]:
        raw = self.cors_origins or self.allowed_origins
        return [o.strip() for o in raw.split(",") if o.strip()]

    @property
    def expected_mcp_resource(self) -> str:
        raw = (
            self.mcp_resource_uri
            or self.mcp_server_url
            or self.mcp_server_internal_url
            or f"http://{self.effective_host}:{self.effective_port}/mcp"
        )
        return raw.split("#", 1)[0].rstrip("/")

    @property
    def delivery_config(self) -> DeliveryConfig:
        return DeliveryConfig(
            default_delivery_fee_inr=self.default_delivery_fee_inr,
            tax_rate_percent=self.tax_rate_percent,
            default_city_distance_km=self.default_city_distance_km,
            avg_speed_kmph=self.avg_speed_kmph,
            eta_buffer_mins=self.eta_buffer_mins,
        )

    @property
    def sim_stage_ms_tuple(self) -> tuple[int, int, int, int]:
        parts = [int(s.strip()) for s in self.sim_stage_ms.split(",") if s.strip().isdigit()]
        if len(parts) != 4 or any(p <= 0 for p in parts):
            return (20000, 30000, 35000, 35000)
        return (parts[0], parts[1], parts[2], parts[3])


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
