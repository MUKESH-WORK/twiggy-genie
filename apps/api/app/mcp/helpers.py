from __future__ import annotations

import json
from typing import Any

from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.types import CallToolResult, TextContent

from app.core.errors import AppError, to_mcp_error_payload
from app.core.security import AuthenticatedUser


def current_mcp_user() -> AuthenticatedUser:
    access = get_access_token()
    if access is None or not access.claims or "twiggy_user" not in access.claims:
        raise AppError(401, "UNAUTHENTICATED", "Authenticated user context is missing.")
    return access.claims["twiggy_user"]


def mcp_ok(payload: dict[str, Any]) -> CallToolResult:
    return CallToolResult(
        content=[TextContent(type="text", text=json.dumps(payload))],
        structured_content=payload,
        is_error=False,
    )


def mcp_err(err: Exception) -> CallToolResult:
    payload = to_mcp_error_payload(err)
    return CallToolResult(
        content=[TextContent(type="text", text=json.dumps(payload))],
        is_error=True,
    )
