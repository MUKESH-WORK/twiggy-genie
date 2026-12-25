from __future__ import annotations

from typing import Literal

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult
from pydantic import Field

from app.mcp.helpers import current_mcp_user, mcp_err, mcp_ok
from app.schemas.common import CartItemMutationRequest
from app.services.cart_service import mutate_cart_item


def register(mcp: MCPServer, get_ctx) -> None:
    @mcp.tool(
        name="add_to_cart",
        description=(
            'Add, update, or remove a dish in the authenticated user cart. '
            'mode="add" increments (quantity 0 invalid); mode="set" replaces (quantity 0 removes). '
            'Enforces diet, fail-closed allergens, closed-restaurant, and budget guardrails.'
        ),
    )
    def add_to_cart_tool(
        dishId: str = Field(min_length=1, max_length=32),
        quantity: int = Field(ge=0, le=20),
        mode: Literal["add", "set"] = "add",
        specialInstructions: str | None = Field(default=None, max_length=250),
        replaceCart: bool = False,
        allowBudgetOverride: bool = False,
    ) -> CallToolResult:
        try:
            ctx = get_ctx()
            user = current_mcp_user()
            req = CartItemMutationRequest(
                dishId=dishId,
                quantity=quantity,
                mode=mode,
                specialInstructions=specialInstructions,
                replaceCart=replaceCart,
                allowBudgetOverride=allowBudgetOverride,
            )
            cart = mutate_cart_item(
                ctx.engine,
                user,
                req,
                delivery_config=ctx.settings.delivery_config,
                high_value_threshold=ctx.settings.high_value_threshold,
                tz_name=ctx.settings.timezone,
                block_empty_allergens=ctx.settings.block_empty_allergens_for_allergic_users,
                now=ctx.now_provider(),
            )
            return mcp_ok(cart)
        except Exception as exc:
            return mcp_err(exc)
