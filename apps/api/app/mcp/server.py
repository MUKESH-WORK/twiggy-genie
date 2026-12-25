from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from urllib.parse import urlsplit

from mcp.server.auth.provider import AccessToken, TokenVerifier
from mcp.server.auth.settings import AuthSettings
from mcp.server.mcpserver import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from sqlalchemy import Engine

from app.core.config import Settings
from app.core.security import TokenAuthError, normalize_resource_url, verify_bearer_token
from app.mcp.tools import (
    add_to_cart,
    cancel_order,
    get_menu,
    place_order,
    preview_order,
    search_restaurants,
    track_order,
    view_cart,
)

MANDATORY_MCP_TOOLS: tuple[str, ...] = (
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
)


@dataclass(frozen=True)
class McpContext:
    engine: Engine
    settings: Settings
    sim_stage_ms: tuple[int, int, int, int]
    now_provider: Callable[[], datetime]


class TwiggyTokenVerifier(TokenVerifier):
    def __init__(self, get_ctx: Callable[[], McpContext], expected_resource: str) -> None:
        self._get_ctx = get_ctx
        self._expected_resource = normalize_resource_url(expected_resource)

    async def verify_token(self, token: str) -> AccessToken | None:
        ctx = self._get_ctx()
        try:
            with ctx.engine.connect() as conn:
                user = verify_bearer_token(conn, token, self._expected_resource)
        except TokenAuthError:
            return None

        return AccessToken(
            token=token,
            client_id=user.user_id,
            scopes=user.scopes,
            expires_at=user.expires_at_epoch_sec,
            resource=normalize_resource_url(user.resource),
            subject=user.user_id,
            claims={"twiggy_user": user},
        )


def _build_allowed_hosts(expected_resource: str, extra_hosts: str | None) -> list[str]:
    allowed_hosts = ["127.0.0.1:*", "localhost:*", "[::1]:*"]
    resource_netloc = urlsplit(normalize_resource_url(expected_resource)).netloc.strip()
    if resource_netloc and resource_netloc not in allowed_hosts:
        allowed_hosts.append(resource_netloc)
    if extra_hosts:
        for h in extra_hosts.split(","):
            cleaned = h.strip()
            if cleaned and cleaned not in allowed_hosts:
                allowed_hosts.append(cleaned)
    return allowed_hosts


def build_mcp_server(
    *,
    get_ctx: Callable[[], McpContext],
    settings: Settings,
    expected_resource: str,
):
    norm_resource = normalize_resource_url(expected_resource)
    parts = urlsplit(norm_resource)
    issuer_url = f"{parts.scheme}://{parts.netloc}"

    mcp = MCPServer(
        name="twiggy-genie-mcp",
        version="1.0.0",
        token_verifier=TwiggyTokenVerifier(get_ctx, norm_resource),
        auth=AuthSettings(
            issuer_url=issuer_url,  # type: ignore[arg-type]
            resource_server_url=norm_resource,  # type: ignore[arg-type]
            required_scopes=["mcp:tools"],
            validate_token_resource=True,
        ),
    )

    for module in (
        search_restaurants,
        get_menu,
        add_to_cart,
        view_cart,
        preview_order,
        place_order,
        track_order,
        cancel_order,
    ):
        module.register(mcp, get_ctx)

    # Explicit host/origin allowlist for local dev and cloud reverse-proxies.
    allowed_hosts = _build_allowed_hosts(norm_resource, settings.mcp_allowed_hosts)

    allowed_origins = ["http://127.0.0.1:*", "http://localhost:*", "http://[::1]:*"]
    allowed_origins.extend(settings.cors_origin_list)

    transport_security = TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=allowed_hosts,
        allowed_origins=allowed_origins,
    )

    mcp_app = mcp.streamable_http_app(
        streamable_http_path="/mcp",
        stateless_http=True,
        transport_security=transport_security,
        host=settings.effective_host,
    )
    return mcp, mcp_app
