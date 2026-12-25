"""Provider-independent AI integration boundary."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    args: dict[str, Any]


@dataclass(frozen=True)
class LlmUsage:
    input_tokens: int
    output_tokens: int
    model: str


@dataclass(frozen=True)
class LlmResponse:
    text: str
    tool_calls: list[ToolCall] = field(default_factory=list)
    usage: LlmUsage = field(default_factory=lambda: LlmUsage(0, 0, "unknown"))
    # Optional opaque provider-specific message object (e.g. Gemini 3.x thought_signature)
    # replayed verbatim within the same turn's tool-call loop.
    raw_content: Any = None


class LlmProvider(Protocol):
    """Adapters: Google Gemini (default), plus future OpenAI-compatible (Groq/OpenRouter/CF/Ollama)."""

    @property
    def model_name(self) -> str: ...

    async def generate(
        self,
        *,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> LlmResponse: ...
