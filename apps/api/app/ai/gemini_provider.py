"""Google Gemini adapter using the official google-genai SDK."""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from typing import Any

from google import genai
from google.genai import types
from google.genai.errors import APIError

from app.ai.provider import LlmResponse, LlmUsage, ToolCall

logger = logging.getLogger("twiggy.ai.gemini")

_RETRYABLE_STATUSES = {429, 500, 502, 503, 504}


def _to_gemini_contents(messages: list[dict[str, Any]]) -> list[types.Content]:
    contents: list[types.Content] = []
    for msg in messages:
        role = msg.get("role", "user")
        if role == "user":
            contents.append(
                types.Content(
                    role="user",
                    parts=[types.Part.from_text(text=str(msg.get("content", "")))],
                )
            )
        elif role == "assistant":
            raw_content = msg.get("raw_content")
            if isinstance(raw_content, types.Content):
                # Replay Gemini 3.x Content verbatim so thought_signature stays intact.
                contents.append(raw_content)
                continue
            parts: list[types.Part] = []
            text_val = msg.get("content", "")
            if text_val:
                parts.append(types.Part.from_text(text=str(text_val)))
            for tc in msg.get("tool_calls") or []:
                parts.append(
                    types.Part.from_function_call(
                        name=str(tc["name"]),
                        args=dict(tc.get("args") or {}),
                    )
                )
            if parts:
                contents.append(types.Content(role="model", parts=parts))
        elif role == "tool":
            # Tool results go back as a "user" Content with function_response Part(s).
            raw_result = msg.get("result")
            if isinstance(raw_result, dict):
                response_obj = raw_result
            elif isinstance(raw_result, str):
                try:
                    parsed = json.loads(raw_result)
                    response_obj = parsed if isinstance(parsed, dict) else {"result": parsed}
                except ValueError:
                    response_obj = {"result": raw_result}
            else:
                response_obj = {"result": raw_result}
            contents.append(
                types.Content(
                    role="user",
                    parts=[
                        types.Part.from_function_response(
                            name=str(msg.get("name", "tool")),
                            response=response_obj,
                        )
                    ],
                )
            )
    return contents


def _to_gemini_tools(tools: list[dict[str, Any]]) -> list[types.Tool]:
    if not tools:
        return []
    decls: list[types.FunctionDeclaration] = []
    for t in tools:
        schema = t.get("inputSchema") or {"type": "object", "properties": {}}
        decls.append(
            types.FunctionDeclaration(
                name=str(t["name"]),
                description=str(t.get("description", "")),
                parameters_json_schema=schema,
            )
        )
    return [types.Tool(function_declarations=decls)]


class GeminiProvider:
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        max_retries: int = 3,
        temperature: float = 0.2,
    ) -> None:
        if not api_key or not api_key.strip():
            raise ValueError("GEMINI_API_KEY is required when AI_PROVIDER=gemini.")
        self._client = genai.Client(api_key=api_key.strip())
        self._model = model.strip()
        self._max_retries = max_retries
        self._temperature = temperature

    @property
    def model_name(self) -> str:
        return self._model

    async def generate(
        self,
        *,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> LlmResponse:
        contents = _to_gemini_contents(messages)
        gemini_tools = _to_gemini_tools(tools)
        config = types.GenerateContentConfig(
            system_instruction=system_prompt,
            tools=gemini_tools if gemini_tools else None,
            temperature=self._temperature,
        )

        last_exc: Exception | None = None
        for attempt in range(self._max_retries + 1):
            try:
                response = await self._client.aio.models.generate_content(
                    model=self._model,
                    contents=contents,
                    config=config,
                )
                return self._parse_response(response)
            except APIError as exc:
                last_exc = exc
                code = getattr(exc, "code", None)
                if code in _RETRYABLE_STATUSES and attempt < self._max_retries:
                    delay = 0.8 * (2**attempt)
                    logger.warning(
                        "Gemini transient error (status=%s), retrying in %.1fs (attempt %d/%d)",
                        code,
                        delay,
                        attempt + 1,
                        self._max_retries,
                    )
                    await asyncio.sleep(delay)
                    continue
                raise
        assert last_exc is not None
        raise last_exc

    def _parse_response(self, response: types.GenerateContentResponse) -> LlmResponse:
        text_parts: list[str] = []
        tool_calls: list[ToolCall] = []

        candidates = response.candidates or []
        if candidates and candidates[0].content and candidates[0].content.parts:
            for part in candidates[0].content.parts:
                if getattr(part, "text", None):
                    text_parts.append(part.text)
                fc = getattr(part, "function_call", None)
                if fc is not None and getattr(fc, "name", None):
                    args = dict(fc.args) if getattr(fc, "args", None) else {}
                    tool_calls.append(
                        ToolCall(
                            id=f"tc_{uuid.uuid4().hex[:12]}",
                            name=str(fc.name),
                            args=args,
                        )
                    )

        raw_content = candidates[0].content if candidates and candidates[0].content else None
        usage_meta = getattr(response, "usage_metadata", None)
        in_tok = int(getattr(usage_meta, "prompt_token_count", 0) or 0)
        out_tok = int(getattr(usage_meta, "candidates_token_count", 0) or 0)
        return LlmResponse(
            text="".join(text_parts).strip(),
            tool_calls=tool_calls,
            usage=LlmUsage(input_tokens=in_tok, output_tokens=out_tok, model=self._model),
            raw_content=raw_content,
        )
