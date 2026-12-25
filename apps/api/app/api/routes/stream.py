from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncGenerator

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from app.api.deps import require_auth
from app.core.security import AuthenticatedUser
from app.services.order_service import get_order_by_id

router = APIRouter()


@router.get("/api/orders/{order_id}/stream")
async def stream_order_status(
    order_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> StreamingResponse:
    engine = request.app.state.engine
    sim_stage_ms = request.app.state.sim_stage_ms
    # Validate ownership & existence upfront (raises 404 before opening SSE stream).
    initial = get_order_by_id(engine, user.user_id, order_id, sim_stage_ms)

    async def event_generator() -> AsyncGenerator[str, None]:
        last_key = f"{initial['status']}:{len(initial['timeline'])}"
        yield f"event: status\ndata: {json.dumps(initial)}\n\n"

        if initial["status"] in ("DELIVERED", "CANCELLED"):
            yield f"event: done\ndata: {json.dumps({'status': initial['status']})}\n\n"
            return

        while True:
            if await request.is_disconnected():
                break
            await asyncio.sleep(2.0)
            try:
                current = await asyncio.to_thread(
                    get_order_by_id, engine, user.user_id, order_id, sim_stage_ms
                )
            except Exception:
                break
            key = f"{current['status']}:{len(current['timeline'])}"
            if key != last_key:
                last_key = key
                yield f"event: status\ndata: {json.dumps(current)}\n\n"
            if current["status"] in ("DELIVERED", "CANCELLED"):
                yield f"event: done\ndata: {json.dumps({'status': current['status']})}\n\n"
                break

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )
