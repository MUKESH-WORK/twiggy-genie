"""Automatic multi-provider failover wrapper (e.g. Bedrock -> Gemini -> Cloudflare/Groq)."""

from __future__ import annotations

import logging
from typing import Any

from app.ai.provider import LlmProvider, LlmResponse

logger = logging.getLogger("twiggy.ai.fallback")


class FallbackLlmProvider:
    """Tries providers in priority order; seamlessly fails over on rate-limit, auth, or 5xx errors."""

    def __init__(self, providers: list[LlmProvider]) -> None:
        if not providers:
            raise ValueError("FallbackLlmProvider requires at least one configured provider.")
        self._providers = providers
        self._last_model = providers[0].model_name

    @property
    def model_name(self) -> str:
        return self._last_model

    async def generate(
        self,
        *,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> LlmResponse:
        last_exc: Exception | None = None
        for idx, provider in enumerate(self._providers):
            try:
                resp = await provider.generate(
                    system_prompt=system_prompt,
                    messages=messages,
                    tools=tools,
                )
                self._last_model = resp.usage.model or provider.model_name
                if idx > 0:
                    logger.info("Failover succeeded on provider=%s", provider.model_name)
                return resp
            except Exception as exc:
                last_exc = exc
                logger.warning(
                    "AI provider %s failed (%s); %s",
                    provider.model_name,
                    type(exc).__name__,
                    "trying next fallback" if idx < len(self._providers) - 1 else "no fallbacks left",
                )
        assert last_exc is not None
        raise last_exc
