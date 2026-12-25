from __future__ import annotations

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult

from app.core.errors import AppError
from app.mcp.helpers import current_mcp_user, mcp_err, mcp_ok
from app.services.order_service import get_order_by_id, list_orders


def register(mcp: MCPServer, get_ctx) -> None:
    @mcp.tool(
        name="track_order",
        description=(
            "Track an order belonging to the authenticated user. Defaults to the latest active "
            "order (or latest order) when orderId is omitted."
        ),
    )
    def track_order_tool(orderId: str | None = None) -> CallToolResult:
        try:
            ctx = get_ctx()
            user = current_mcp_user()
            target_id = orderId
            if not target_id:
                orders = list_orders(ctx.engine, user.user_id)
                active = [o for o in orders if o["status"] not in ("DELIVERED", "CANCELLED")]
                target_id = (active[0] if active else orders[0])["id"] if orders else None
                if not target_id:
                    raise AppError(404, "NOT_FOUND", "No orders found for this user.")
            order = get_order_by_id(ctx.engine, user.user_id, target_id, ctx.sim_stage_ms)
            return mcp_ok(order)
        except Exception as exc:
            return mcp_err(exc)
