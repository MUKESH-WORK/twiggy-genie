"""MCP-only client bridge connecting Genie to our own Streamable HTTP /mcp endpoint."""

from __future__ import annotations

import json
from typing import Any

import httpx
from mcp.client.session import ClientSession
from mcp.client.streamable_http import streamable_http_client


class McpToolBridge:
    """Calls /mcp with the authenticated user's Bearer token (zero DB/service bypass)."""

    def __init__(self, *, mcp_url: str, bearer_token: str) -> None:
        self._mcp_url = mcp_url.rstrip("/")
        self._bearer_token = bearer_token

    async def list_tools(self) -> list[dict[str, Any]]:
        headers = {"Authorization": f"Bearer {self._bearer_token}"}
        async with httpx.AsyncClient(headers=headers, timeout=30.0) as http_client:
            async with streamable_http_client(self._mcp_url, http_client=http_client) as (
                read,
                write,
            ):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    result = await session.list_tools()
                    return [
                        {
                            "name": t.name,
                            "description": t.description or "",
                            "inputSchema": t.input_schema
                            if hasattr(t, "input_schema")
                            else getattr(t, "inputSchema", {"type": "object", "properties": {}}),
                        }
                        for t in result.tools
                    ]

    async def call_tool(self, name: str, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        headers = {"Authorization": f"Bearer {self._bearer_token}"}
        async with httpx.AsyncClient(headers=headers, timeout=30.0) as http_client:
            async with streamable_http_client(self._mcp_url, http_client=http_client) as (
                read,
                write,
            ):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    result = await session.call_tool(name, args)
                    is_error = bool(getattr(result, "is_error", False))
                    structured = getattr(result, "structured_content", None)
                    if isinstance(structured, dict):
                        return structured, is_error
                    text_blocks = [
                        getattr(c, "text", "")
                        for c in (getattr(result, "content", None) or [])
                        if getattr(c, "text", None)
                    ]
                    raw_text = "\n".join(text_blocks).strip()
                    if raw_text:
                        try:
                            parsed = json.loads(raw_text)
                            if isinstance(parsed, dict):
                                return parsed, is_error
                            return {"result": parsed}, is_error
                        except ValueError:
                            return {"text": raw_text}, is_error
                    return {"ok": not is_error}, is_error
