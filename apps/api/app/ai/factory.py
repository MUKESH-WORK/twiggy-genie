"""Factory resolving the configured LLM provider chain (primary + automatic fallbacks)."""

from __future__ import annotations

from app.ai.bedrock_provider import BedrockProvider
from app.ai.fallback_provider import FallbackLlmProvider
from app.ai.gemini_provider import GeminiProvider
from app.ai.openai_compat_provider import OpenAICompatibleProvider
from app.ai.provider import LlmProvider
from app.core.config import Settings
from app.core.errors import AppError


def _build_single_provider(name: str, settings: Settings) -> LlmProvider | None:
    key = name.strip().lower()
    if key == "bedrock":
        if not settings.bedrock_model_id:
            return None
        has_keys = bool(settings.aws_access_key_id and settings.aws_secret_access_key)
        if not has_keys and not settings.bedrock_use_iam_role:
            return None
        return BedrockProvider(
            region=settings.aws_region,
            model_id=settings.bedrock_model_id,
            aws_access_key_id=settings.aws_access_key_id,
            aws_secret_access_key=settings.aws_secret_access_key,
            aws_session_token=settings.aws_session_token,
        )

    if key == "gemini":
        if not settings.gemini_api_key:
            return None
        return GeminiProvider(api_key=settings.gemini_api_key, model=settings.gemini_model)

    if key == "cloudflare":
        if not (settings.cloudflare_account_id and settings.cloudflare_api_token):
            return None
        base_url = (
            f"https://api.cloudflare.com/client/v4/accounts/"
            f"{settings.cloudflare_account_id.strip()}/ai/v1"
        )
        return OpenAICompatibleProvider(
            name="cloudflare",
            base_url=base_url,
            api_key=settings.cloudflare_api_token,
            model=settings.cloudflare_ai_model,
        )

    if key == "groq":
        if not settings.groq_api_key:
            return None
        return OpenAICompatibleProvider(
            name="groq",
            base_url="https://api.groq.com/openai/v1",
            api_key=settings.groq_api_key,
            model=settings.groq_model,
        )

    if key == "ollama":
        if not settings.ollama_model:
            return None
        return OpenAICompatibleProvider(
            name="ollama",
            base_url=f"{settings.ollama_base_url.rstrip('/')}/v1",
            api_key="",
            model=settings.ollama_model,
        )

    return None


def build_llm_provider(settings: Settings) -> LlmProvider:
    primary_name = settings.ai_provider.strip().lower()
    if primary_name == "none":
        raise AppError(
            503,
            "AI_NOT_CONFIGURED",
            "No AI provider is enabled. Set AI_PROVIDER (bedrock, gemini, cloudflare, or groq).",
        )

    chain_names: list[str] = [primary_name]
    for fb in settings.ai_fallback_providers.split(","):
        cleaned = fb.strip().lower()
        if cleaned and cleaned not in chain_names and cleaned != "none":
            chain_names.append(cleaned)

    providers: list[LlmProvider] = []
    for name in chain_names:
        inst = _build_single_provider(name, settings)
        if inst is not None:
            providers.append(inst)

    if not providers:
        raise AppError(
            503,
            "AI_NOT_CONFIGURED",
            f"AI provider '{settings.ai_provider}' is not configured with credentials on the server.",
        )

    if len(providers) == 1:
        return providers[0]
    return FallbackLlmProvider(providers)
