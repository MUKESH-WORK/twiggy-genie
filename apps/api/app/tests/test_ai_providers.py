"""Unit tests for BedrockProvider, OpenAICompatibleProvider, and FallbackLlmProvider."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import httpx

from app.ai.bedrock_provider import BedrockProvider, _to_bedrock_messages
from app.ai.fallback_provider import FallbackLlmProvider
from app.ai.openai_compat_provider import OpenAICompatibleProvider
from app.ai.provider import LlmResponse, LlmUsage, ToolCall


class _FakeBedrockClient:
    def __init__(self) -> None:
        self.last_request: dict[str, Any] = {}

    def converse(self, **kwargs: Any) -> dict[str, Any]:
        self.last_request = kwargs
        return {
            "output": {
                "message": {
                    "role": "assistant",
                    "content": [
                        {"text": "Checking open restaurants."},
                        {
                            "toolUse": {
                                "toolUseId": "tu_123",
                                "name": "search_restaurants",
                                "input": {"city": "Chennai", "diet": "jain"},
                            }
                        },
                    ],
                }
            },
            "usage": {"inputTokens": 420, "outputTokens": 55},
        }


class _StubProvider:
    def __init__(self, name: str, *, fail: bool = False) -> None:
        self.model_name = name
        self.fail = fail
        self.calls = 0

    async def generate(self, *, system_prompt, messages, tools) -> LlmResponse:
        self.calls += 1
        if self.fail:
            raise RuntimeError(f"{self.model_name} down (429)")
        return LlmResponse(
            text=f"reply from {self.model_name}",
            tool_calls=[],
            usage=LlmUsage(10, 5, self.model_name),
        )


def test_bedrock_converse_tool_mapping_and_merge():
    fake = _FakeBedrockClient()
    provider = BedrockProvider(
        region="ap-south-1",
        model_id="global.anthropic.claude-haiku-5-5",
        client=fake,
    )
    tools = [
        {
            "name": "search_restaurants",
            "description": "Search venues",
            "inputSchema": {"type": "object", "properties": {"city": {"type": "string"}}},
        }
    ]
    msgs = [
        {"role": "user", "content": "Find Jain food"},
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [
                {"id": "tu_a", "name": "search_restaurants", "args": {"city": "Chennai"}},
                {"id": "tu_b", "name": "search_restaurants", "args": {"city": "Bengaluru"}},
            ],
        },
        {"role": "tool", "name": "search_restaurants", "result": {"count": 1}},
        {"role": "tool", "name": "search_restaurants", "result": {"count": 2}},
    ]
    converted = _to_bedrock_messages(msgs)
    assert converted[-1]["role"] == "user"
    assert len(converted[-1]["content"]) == 2
    assert converted[-1]["content"][0]["toolResult"]["toolUseId"] == "tu_a"
    assert converted[-1]["content"][1]["toolResult"]["toolUseId"] == "tu_b"

    resp = asyncio.run(provider.generate(system_prompt="Be safe.", messages=msgs, tools=tools))
    assert fake.last_request["modelId"] == "global.anthropic.claude-haiku-5-5"
    assert fake.last_request["toolConfig"]["tools"][0]["toolSpec"]["name"] == "search_restaurants"
    assert resp.text == "Checking open restaurants."
    assert len(resp.tool_calls) == 1
    assert resp.tool_calls[0].args == {"city": "Chennai", "diet": "jain"}
    assert resp.usage.input_tokens == 420
    assert resp.usage.output_tokens == 55


def test_openai_compat_provider_tool_parsing():
    def handler(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content.decode("utf-8"))
        assert body["model"] == "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": "",
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {"name": "view_cart", "arguments": "{}"},
                                }
                            ],
                        }
                    }
                ],
                "usage": {"prompt_tokens": 90, "completion_tokens": 12},
            },
        )

    provider = OpenAICompatibleProvider(
        name="cloudflare",
        base_url="https://api.cloudflare.com/client/v4/accounts/acct/ai/v1",
        api_key="dummy-test-key",
        model="@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        transport=httpx.MockTransport(handler),
    )
    resp = asyncio.run(
        provider.generate(
            system_prompt="sys",
            messages=[{"role": "user", "content": "Show my cart"}],
            tools=[{"name": "view_cart", "description": "View cart", "inputSchema": {"type": "object"}}],
        )
    )
    assert resp.tool_calls == [ToolCall(id="call_1", name="view_cart", args={})]
    assert resp.usage.input_tokens == 90
    assert resp.usage.output_tokens == 12


def test_fallback_provider_uses_primary_when_healthy():
    primary = _StubProvider("bedrock:haiku", fail=False)
    backup = _StubProvider("gemini:flash", fail=False)
    fb = FallbackLlmProvider([primary, backup])
    resp = asyncio.run(fb.generate(system_prompt="s", messages=[], tools=[]))
    assert resp.text == "reply from bedrock:haiku"
    assert primary.calls == 1
    assert backup.calls == 0


def test_fallback_provider_fails_over_on_primary_error():
    primary = _StubProvider("bedrock:haiku", fail=True)
    backup = _StubProvider("gemini:flash", fail=False)
    fb = FallbackLlmProvider([primary, backup])
    resp = asyncio.run(fb.generate(system_prompt="s", messages=[], tools=[]))
    assert resp.text == "reply from gemini:flash"
    assert fb.model_name == "gemini:flash"
    assert primary.calls == 1
    assert backup.calls == 1
