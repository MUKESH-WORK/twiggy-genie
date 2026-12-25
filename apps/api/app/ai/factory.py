"""Factory resolving the configured LLM provider without coupling the agent to any vendor."""

from __future__ import annotations

from app.ai.gemini_provider import GeminiProvider
from app.ai.provider import LlmProvider
from app.core.config import Settings
from app.core.errors import AppError


def build_llm_provider(settings: Settings) -> LlmProvider:
    provider = settings.ai_provider.lower()
    if provider == "gemini":
        if not settings.gemini_api_key:
            raise AppError(
                503,
                "AI_NOT_CONFIGURED",
                "GEMINI_API_KEY is not configured on the server.",
            )
        return GeminiProvider(
            api_key=settings.gemini_api_key,
            model=settings.gemini_model,
        )
    raise AppError(
        503,
        "AI_NOT_CONFIGURED",
        f"AI provider '{settings.ai_provider}' is not enabled yet. Set AI_PROVIDER=gemini and GEMINI_API_KEY.",
    )
