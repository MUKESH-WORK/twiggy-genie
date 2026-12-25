"""OpenAI-compatible LLM adapter (Cloudflare Workers AI, Groq, OpenRouter, Ollama).

Uses httpx directly — zero extra SDK dependencies required.
"""

from __future__ import annotations

import json
import uuid
from typing import Any

import httpx

from app.ai.provider import LlmResponse, LlmUsage, ToolCall


def _to_openai_messages(
    system_prompt: str, messages: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    last_tool_ids: dict[str, list[str]] = {}

    for msg in messages:
        role = msg.get("role", "user")
        if role == "user":
            out.append({"role": "user", "content": str(msg.get("content", ""))})
        elif role == "assistant":
            entry: dict[str, Any] = {
                "role": "assistant",
                "content": str(msg.get("content", "")) or None,
            }
            raw_tcs = msg.get("tool_calls") or []
            if raw_tcs:
                oai_tcs: list[dict[str, Any]] = []
                for tc in raw_tcs:
                    tc_id = str(tc.get("id") or f"call_{uuid.uuid4().hex[:10]}")
                    name = str(tc["name"])
                    last_tool_ids.setdefault(name, []).append(tc_id)
                    oai_tcs.append(
                        {
                            "id": tc_id,
                            "type": "function",
                            "function": {
                                "name": name,
                                "arguments": json.dumps(dict(tc.get("args") or {})),
                            },
                        }
                    )
                entry["tool_calls"] = oai_tcs
            out.append(entry)
        elif role == "tool":
            name = str(msg.get("name", "tool"))
            queue = last_tool_ids.get(name) or []
            tc_id = (
                queue.pop(0)
                if queue
                else str(msg.get("tool_call_id") or f"call_{uuid.uuid4().hex[:8]}")
            )
            raw_result = msg.get("result")
            content_str = raw_result if isinstance(raw_result, str) else json.dumps(raw_result)
            out.append(
                {"role": "tool", "tool_call_id": tc_id, "name": name, "content": content_str}
            )
    return out


def _to_openai_tools(tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for t in tools:
        result.append(
            {
                "type": "function",
                "function": {
                    "name": str(t["name"]),
                    "description": str(t.get("description", "")),
                    "parameters": t.get("inputSchema") or {"type": "object", "properties": {}},
                },
            }
        )
    return result


class OpenAICompatibleProvider:
    def __init__(
        self,
        *,
        name: str,
        base_url: str,
        api_key: str,
        model: str,
        temperature: float = 0.2,
        timeout_sec: float = 45.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._name = name
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key.strip()
        self._model = model.strip()
        self._temperature = temperature
        self._timeout_sec = timeout_sec
        self._transport = transport

    @property
    def model_name(self) -> str:
        return f"{self._name}:{self._model}"

    async def generate(
        self,
        *,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> LlmResponse:
        payload: dict[str, Any] = {
            "model": self._model,
            "messages": _to_openai_messages(system_prompt, messages),
            "temperature": self._temperature,
        }
        if tools:
            payload["tools"] = _to_openai_tools(tools)
            payload["tool_choice"] = "auto"

        headers = {"Content-Type": "application/json"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"

        url = f"{self._base_url}/chat/completions"
        async with httpx.AsyncClient(timeout=self._timeout_sec, transport=self._transport) as client:
            res = await client.post(url, headers=headers, json=payload)
            res.raise_for_status()
            data = res.json()

        choices = data.get("choices") or []
        message = choices[0].get("message", {}) if choices else {}
        text_val = str(message.get("content") or "").strip()

        tool_calls: list[ToolCall] = []
        for raw_tc in message.get("tool_calls") or []:
            fn = raw_tc.get("function") or {}
            fn_name = str(fn.get("name") or "").strip()
            if not fn_name:
                continue
            raw_args = fn.get("arguments")
            if isinstance(raw_args, dict):
                parsed_args = raw_args
            elif isinstance(raw_args, str) and raw_args.strip():
                try:
                    loaded = json.loads(raw_args)
                    parsed_args = loaded if isinstance(loaded, dict) else {}
                except ValueError:
                    parsed_args = {}
            else:
                parsed_args = {}
            tool_calls.append(
                ToolCall(
                    id=str(raw_tc.get("id") or f"tc_{uuid.uuid4().hex[:12]}"),
                    name=fn_name,
                    args=parsed_args,
                )
            )

        usage = data.get("usage") or {}
        in_tok = int(usage.get("prompt_tokens") or 0)
        out_tok = int(usage.get("completion_tokens") or 0)
        return LlmResponse(
            text=text_val,
            tool_calls=tool_calls,
            usage=LlmUsage(input_tokens=in_tok, output_tokens=out_tok, model=self.model_name),
        )
