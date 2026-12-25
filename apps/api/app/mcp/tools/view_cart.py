from __future__ import annotations

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult

from app.mcp.helpers import current_mcp_user, mcp_err, mcp_ok
from app.services.cart_service import build_cart_view


def register(mcp: MCPServer, get_ctx) -> None:
    @mcp.tool(
        name="view_cart",
        description=(
            "View the authenticated user cart, itemized breakdown, ETA, budget status, "
            "and live safety/open warnings."
        ),
    )
    def view_cart_tool() -> CallToolResult:
        try:
            ctx = get_ctx()
            user = current_mcp_user()
            cart = build_cart_view(
                ctx.engine,
                user,
                delivery_config=ctx.settings.delivery_config,
                high_value_threshold=ctx.settings.high_value_threshold,
                tz_name=ctx.settings.timezone,
                block_empty_allergens=ctx.settings.block_empty_allergens_for_allergic_users,
                now=ctx.now_provider(),
            )
            return mcp_ok(cart)
        except Exception as exc:
            return mcp_err(exc)
