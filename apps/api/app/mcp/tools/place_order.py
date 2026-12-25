from __future__ import annotations

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult
from pydantic import Field

from app.mcp.helpers import current_mcp_user, mcp_err, mcp_ok
from app.schemas.common import PlaceOrderRequest
from app.services.order_service import place_order_atomic


def register(mcp: MCPServer, get_ctx) -> None:
    @mcp.tool(
        name="place_order",
        description=(
            "Stage 2 of checkout: atomically place an order using a valid confirmationId from "
            "preview_order. Enforces owner, expiry, single-use, cart version, open restaurant, "
            "safety, budgetOverrideConfirmed, and highValueConfirmed (>₹2,000)."
        ),
    )
    def place_order_tool(
        confirmationId: str = Field(min_length=16, max_length=128),
        budgetOverrideConfirmed: bool = False,
        highValueConfirmed: bool = False,
    ) -> CallToolResult:
        try:
            ctx = get_ctx()
            user = current_mcp_user()
            order = place_order_atomic(
                ctx.engine,
                user,
                PlaceOrderRequest(
                    confirmationId=confirmationId,
                    budgetOverrideConfirmed=budgetOverrideConfirmed,
                    highValueConfirmed=highValueConfirmed,
                ),
                delivery_config=ctx.settings.delivery_config,
                high_value_threshold=ctx.settings.high_value_threshold,
                sim_stage_ms=ctx.sim_stage_ms,
                tz_name=ctx.settings.timezone,
                block_empty_allergens=ctx.settings.block_empty_allergens_for_allergic_users,
                now=ctx.now_provider(),
            )
            return mcp_ok(order)
        except Exception as exc:
            return mcp_err(exc)
