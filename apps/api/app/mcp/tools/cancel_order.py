from __future__ import annotations

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult
from pydantic import Field

from app.mcp.helpers import current_mcp_user, mcp_err, mcp_ok
from app.services.order_service import cancel_order


def register(mcp: MCPServer, get_ctx) -> None:
    @mcp.tool(
        name="cancel_order",
        description=(
            "Cancel an order belonging to the authenticated user. "
            "Permitted strictly while status is PLACED or ACCEPTED."
        ),
    )
    def cancel_order_tool(
        orderId: str = Field(min_length=1),
        reason: str | None = Field(default=None, max_length=250),
    ) -> CallToolResult:
        try:
            ctx = get_ctx()
            user = current_mcp_user()
            order = cancel_order(ctx.engine, user.user_id, orderId, reason, ctx.sim_stage_ms)
            return mcp_ok(order)
        except Exception as exc:
            return mcp_err(exc)
