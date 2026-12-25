from __future__ import annotations

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult
from pydantic import Field

from app.mcp.helpers import current_mcp_user, mcp_err, mcp_ok
from app.services.restaurant_service import get_restaurant_menu


def register(mcp: MCPServer, get_ctx) -> None:
    @mcp.tool(
        name="get_menu",
        description=(
            "Retrieve a restaurant menu filtered by query, price, and spice level (0-5). "
            "Unsafe dishes are hidden by default; includeUnsafe is display-only and never "
            "bypasses cart guardrails."
        ),
    )
    def get_menu_tool(
        restaurantId: str = Field(min_length=1, max_length=32),
        query: str | None = Field(default=None, max_length=100),
        maxPrice: float | None = Field(default=None, gt=0),
        minSpice: int | None = Field(default=None, ge=0, le=5),
        maxSpice: int | None = Field(default=None, ge=0, le=5),
        includeUnsafe: bool = False,
    ) -> CallToolResult:
        try:
            ctx = get_ctx()
            user = current_mcp_user()
            result = get_restaurant_menu(
                ctx.engine,
                user,
                restaurant_id=restaurantId,
                query=query,
                max_price=maxPrice,
                min_spice=minSpice,
                max_spice=maxSpice,
                include_unsafe=includeUnsafe,
                delivery_config=ctx.settings.delivery_config,
                tz_name=ctx.settings.timezone,
                block_empty_allergens=ctx.settings.block_empty_allergens_for_allergic_users,
                now=ctx.now_provider(),
            )
            return mcp_ok(result)
        except Exception as exc:
            return mcp_err(exc)
