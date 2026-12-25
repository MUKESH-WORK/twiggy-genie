"""Amazon Bedrock adapter using the unified Converse API (Claude Haiku 5.5, Nova, Llama).

Uses boto3's bedrock-runtime `converse()` wrapped in asyncio.to_thread so FastAPI's event loop
never blocks. Supports cross-region inference profile IDs (e.g. global.anthropic.claude-haiku-5-5).
"""

from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any

import boto3
from botocore.config import Config

from app.ai.provider import LlmResponse, LlmUsage, ToolCall


def _to_bedrock_messages(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    pending_tool_ids: dict[str, list[str]] = {}

    for msg in messages:
        role = msg.get("role", "user")
        if role == "user":
            text_val = str(msg.get("content", "")).strip() or " "
            out.append({"role": "user", "content": [{"text": text_val}]})
        elif role == "assistant":
            blocks: list[dict[str, Any]] = []
            text_val = str(msg.get("content", "")).strip()
            if text_val:
                blocks.append({"text": text_val})
            for tc in msg.get("tool_calls") or []:
                tc_id = str(tc.get("id") or f"tu_{uuid.uuid4().hex[:12]}")
                name = str(tc["name"])
                pending_tool_ids.setdefault(name, []).append(tc_id)
                blocks.append(
                    {
                        "toolUse": {
                            "toolUseId": tc_id,
                            "name": name,
                            "input": dict(tc.get("args") or {}),
                        }
                    }
                )
            if blocks:
                out.append({"role": "assistant", "content": blocks})
        elif role == "tool":
            name = str(msg.get("name", "tool"))
            queue = pending_tool_ids.get(name) or []
            tc_id = queue.pop(0) if queue else str(msg.get("tool_call_id") or f"tu_{uuid.uuid4().hex[:8]}")
            raw_result = msg.get("result")
            if isinstance(raw_result, dict):
                result_json: dict[str, Any] = raw_result
            elif isinstance(raw_result, str):
                try:
                    parsed = json.loads(raw_result)
                    result_json = parsed if isinstance(parsed, dict) else {"result": parsed}
                except ValueError:
                    result_json = {"result": raw_result}
            else:
                result_json = {"result": raw_result}

            block = {
                "toolResult": {
                    "toolUseId": tc_id,
                    "content": [{"json": result_json}],
                }
            }
            if (
                out
                and out[-1]["role"] == "user"
                and all("toolResult" in b for b in out[-1]["content"])
            ):
                out[-1]["content"].append(block)
            else:
                out.append({"role": "user", "content": [block]})
    return out


def _to_bedrock_tool_config(tools: list[dict[str, Any]]) -> dict[str, Any] | None:
    if not tools:
        return None
    specs: list[dict[str, Any]] = []
    for t in tools:
        schema = t.get("inputSchema") or {"type": "object", "properties": {}}
        specs.append(
            {
                "toolSpec": {
                    "name": str(t["name"]),
                    "description": str(t.get("description", ""))[:1024] or str(t["name"]),
                    "inputSchema": {"json": schema},
                }
            }
        )
    return {"tools": specs}


class BedrockProvider:
    def __init__(
        self,
        *,
        region: str,
        model_id: str,
        aws_access_key_id: str | None = None,
        aws_secret_access_key: str | None = None,
        aws_session_token: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 2048,
        client: Any | None = None,
    ) -> None:
        self._region = region.strip()
        self._model_id = model_id.strip()
        self._temperature = temperature
        self._max_tokens = max_tokens

        if client is not None:
            self._client = client
        else:
            kwargs: dict[str, Any] = {
                "service_name": "bedrock-runtime",
                "region_name": self._region,
                "config": Config(
                    read_timeout=45,
                    connect_timeout=10,
                    retries={"max_attempts": 2, "mode": "standard"},
                ),
            }
            if aws_access_key_id and aws_secret_access_key:
                kwargs["aws_access_key_id"] = aws_access_key_id.strip()
                kwargs["aws_secret_access_key"] = aws_secret_access_key.strip()
                if aws_session_token:
                    kwargs["aws_session_token"] = aws_session_token.strip()
            self._client = boto3.client(**kwargs)

    @property
    def model_name(self) -> str:
        return f"bedrock:{self._model_id}"

    async def generate(
        self,
        *,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> LlmResponse:
        req: dict[str, Any] = {
            "modelId": self._model_id,
            "system": [{"text": system_prompt}],
            "messages": _to_bedrock_messages(messages),
            "inferenceConfig": {
                "maxTokens": self._max_tokens,
                "temperature": self._temperature,
            },
        }
        tool_cfg = _to_bedrock_tool_config(tools)
        if tool_cfg:
            req["toolConfig"] = tool_cfg

        response = await asyncio.to_thread(self._client.converse, **req)
        return self._parse_response(response)

    def _parse_response(self, response: dict[str, Any]) -> LlmResponse:
        output_msg = (response.get("output") or {}).get("message") or {}
        text_parts: list[str] = []
        tool_calls: list[ToolCall] = []

        for block in output_msg.get("content") or []:
            if "text" in block and block["text"]:
                text_parts.append(str(block["text"]))
            tu = block.get("toolUse")
            if isinstance(tu, dict) and tu.get("name"):
                raw_input = tu.get("input")
                tool_calls.append(
                    ToolCall(
                        id=str(tu.get("toolUseId") or f"tu_{uuid.uuid4().hex[:12]}"),
                        name=str(tu["name"]),
                        args=dict(raw_input) if isinstance(raw_input, dict) else {},
                    )
                )

        usage = response.get("usage") or {}
        in_tok = int(usage.get("inputTokens") or 0)
        out_tok = int(usage.get("outputTokens") or 0)
        return LlmResponse(
            text="".join(text_parts).strip(),
            tool_calls=tool_calls,
            usage=LlmUsage(input_tokens=in_tok, output_tokens=out_tok, model=self.model_name),
        )
