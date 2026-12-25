from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.api.deps import require_auth
from app.core.security import AuthenticatedUser
from app.schemas.common import CancelOrderRequest, PlaceOrderRequest, PreviewOrderRequest
from app.services.order_service import (
    cancel_order,
    create_order_preview,
    get_order_by_id,
    list_orders,
    place_order_atomic,
)

router = APIRouter()


@router.post("/api/orders/preview")
def preview_order(
    request: Request,
    payload: PreviewOrderRequest | None = None,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    settings = request.app.state.settings
    return create_order_preview(
        request.app.state.engine,
        user,
        payload or PreviewOrderRequest(),
        delivery_config=settings.delivery_config,
        high_value_threshold=settings.high_value_threshold,
        confirmation_ttl_seconds=settings.confirmation_ttl_seconds,
        tz_name=settings.timezone,
        block_empty_allergens=settings.block_empty_allergens_for_allergic_users,
        now=request.app.state.now_provider(),
    )


@router.post("/api/orders", status_code=201)
def place_order(
    payload: PlaceOrderRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    settings = request.app.state.settings
    return place_order_atomic(
        request.app.state.engine,
        user,
        payload,
        delivery_config=settings.delivery_config,
        high_value_threshold=settings.high_value_threshold,
        sim_stage_ms=request.app.state.sim_stage_ms,
        tz_name=settings.timezone,
        block_empty_allergens=settings.block_empty_allergens_for_allergic_users,
        now=request.app.state.now_provider(),
    )


@router.get("/api/orders")
def read_orders(
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    return {"orders": list_orders(request.app.state.engine, user.user_id)}


@router.get("/api/orders/{order_id}")
def read_order(
    order_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    return get_order_by_id(
        request.app.state.engine,
        user.user_id,
        order_id,
        request.app.state.sim_stage_ms,
    )


@router.post("/api/orders/{order_id}/cancel")
def cancel_user_order(
    order_id: str,
    request: Request,
    payload: CancelOrderRequest | None = None,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    return cancel_order(
        request.app.state.engine,
        user.user_id,
        order_id,
        payload.reason if payload else None,
        request.app.state.sim_stage_ms,
    )
