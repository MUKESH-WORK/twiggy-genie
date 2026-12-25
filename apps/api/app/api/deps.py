from __future__ import annotations

import re

from fastapi import Request

from app.core.errors import AppError
from app.core.security import AuthenticatedUser, TokenAuthError, verify_bearer_token

_BEARER_RE = re.compile(r"^Bearer\s+(\S+)$", re.IGNORECASE)


def extract_bearer_token(header_value: str | None) -> str | None:
    if not header_value:
        return None
    match = _BEARER_RE.match(header_value.strip())
    return match.group(1) if match else None


def require_auth(request: Request) -> AuthenticatedUser:
    """Header-only Bearer auth dependency. Never accepts ?token= query parameters."""
    raw_token = extract_bearer_token(request.headers.get("authorization"))
    if not raw_token:
        raise AppError(401, "UNAUTHENTICATED", "Missing Authorization Bearer header.")

    engine = request.app.state.engine
    expected_resource = request.app.state.expected_mcp_resource
    try:
        with engine.connect() as conn:
            return verify_bearer_token(conn, raw_token, expected_resource)
    except TokenAuthError as exc:
        raise AppError(401, "UNAUTHENTICATED", exc.message) from exc
