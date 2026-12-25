from __future__ import annotations

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult
from pydantic import Field

from app.mcp.helpers import current_mcp_user, mcp_err, mcp_ok
from app.schemas.common import PreviewOrderRequest
from app.services.order_service import create_order_preview


def register(mcp: MCPServer, get_ctx) -> None:
    @mcp.tool(
        name="preview_order",
        description=(
            "Stage 1 of checkout: validate cart safety, restaurant availability, and budget, "
            "and issue a single-use expiring confirmationId. Always show preview to the user "
            "and wait for explicit approval before calling place_order."
        ),
    )
    def preview_order_tool(
        requestBudget: float | None = Field(default=None, gt=0, le=1_000_000),
    ) -> CallToolResult:
        try:
            ctx = get_ctx()
            user = current_mcp_user()
            preview = create_order_preview(
                ctx.engine,
                user,
                PreviewOrderRequest(requestBudget=requestBudget),
                delivery_config=ctx.settings.delivery_config,
                high_value_threshold=ctx.settings.high_value_threshold,
                confirmation_ttl_seconds=ctx.settings.confirmation_ttl_seconds,
                tz_name=ctx.settings.timezone,
                block_empty_allergens=ctx.settings.block_empty_allergens_for_allergic_users,
                now=ctx.now_provider(),
            )
            preview["message"] = (
                "Preview created. Ask the user for explicit approval (including any required "
                "budget override or >₹2,000 confirmation) before calling place_order."
            )
            return mcp_ok(preview)
        except Exception as exc:
            return mcp_err(exc)
