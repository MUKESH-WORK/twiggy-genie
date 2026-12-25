from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.api.deps import require_auth
from app.core.security import AuthenticatedUser
from app.schemas.common import CartItemMutationRequest, CartPatchItemRequest
from app.services.cart_service import build_cart_view, clear_cart, mutate_cart_item

router = APIRouter()


@router.get("/api/cart")
def read_cart(
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    settings = request.app.state.settings
    return build_cart_view(
        request.app.state.engine,
        user,
        delivery_config=settings.delivery_config,
        high_value_threshold=settings.high_value_threshold,
        tz_name=settings.timezone,
        block_empty_allergens=settings.block_empty_allergens_for_allergic_users,
        now=request.app.state.now_provider(),
    )


@router.post("/api/cart/items")
def add_or_update_item(
    payload: CartItemMutationRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    settings = request.app.state.settings
    return mutate_cart_item(
        request.app.state.engine,
        user,
        payload,
        delivery_config=settings.delivery_config,
        high_value_threshold=settings.high_value_threshold,
        tz_name=settings.timezone,
        block_empty_allergens=settings.block_empty_allergens_for_allergic_users,
        now=request.app.state.now_provider(),
    )


@router.patch("/api/cart/items/{dish_id}")
def patch_item(
    dish_id: str,
    payload: CartPatchItemRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    settings = request.app.state.settings
    mutation = CartItemMutationRequest(
        dishId=dish_id,
        quantity=payload.quantity,
        mode="set",
        specialInstructions=payload.specialInstructions,
        replaceCart=False,
        allowBudgetOverride=payload.allowBudgetOverride,
    )
    return mutate_cart_item(
        request.app.state.engine,
        user,
        mutation,
        delivery_config=settings.delivery_config,
        high_value_threshold=settings.high_value_threshold,
        tz_name=settings.timezone,
        block_empty_allergens=settings.block_empty_allergens_for_allergic_users,
        now=request.app.state.now_provider(),
    )


@router.delete("/api/cart/items/{dish_id}")
def delete_item(
    dish_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    settings = request.app.state.settings
    mutation = CartItemMutationRequest(
        dishId=dish_id,
        quantity=0,
        mode="set",
        replaceCart=False,
        allowBudgetOverride=False,
    )
    return mutate_cart_item(
        request.app.state.engine,
        user,
        mutation,
        delivery_config=settings.delivery_config,
        high_value_threshold=settings.high_value_threshold,
        tz_name=settings.timezone,
        block_empty_allergens=settings.block_empty_allergens_for_allergic_users,
        now=request.app.state.now_provider(),
    )


@router.delete("/api/cart")
def empty_cart(
    request: Request,
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    settings = request.app.state.settings
    return clear_cart(
        request.app.state.engine,
        user,
        delivery_config=settings.delivery_config,
        high_value_threshold=settings.high_value_threshold,
        tz_name=settings.timezone,
        block_empty_allergens=settings.block_empty_allergens_for_allergic_users,
        now=request.app.state.now_provider(),
    )
