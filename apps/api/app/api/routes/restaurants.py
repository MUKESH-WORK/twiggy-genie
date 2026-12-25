from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request

from app.api.deps import require_auth
from app.core.security import AuthenticatedUser
from app.services.restaurant_service import get_restaurant_menu, search_restaurants

router = APIRouter()


@router.get("/api/restaurants")
def list_restaurants(
    request: Request,
    query: str | None = Query(default=None, max_length=100),
    cuisine: str | None = Query(default=None, max_length=60),
    city: str | None = Query(default=None, max_length=60),
    diet: str | None = Query(default=None),
    maxPrice: float | None = Query(default=None, gt=0),
    minRating: float | None = Query(default=None, ge=0, le=5),
    maxEtaMins: int | None = Query(default=None, gt=0, le=180),
    openOnly: bool = Query(default=False),
    limit: int = Query(default=20, ge=1, le=50),
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    settings = request.app.state.settings
    return search_restaurants(
        request.app.state.engine,
        user,
        query=query,
        cuisine=cuisine,
        city=city,
        diet=diet,
        max_price=maxPrice,
        min_rating=minRating,
        max_eta_mins=maxEtaMins,
        open_only=openOnly,
        limit=limit,
        delivery_config=settings.delivery_config,
        tz_name=settings.timezone,
        now=request.app.state.now_provider(),
    )


@router.get("/api/restaurants/{restaurant_id}/menu")
def read_menu(
    restaurant_id: str,
    request: Request,
    query: str | None = Query(default=None, max_length=100),
    maxPrice: float | None = Query(default=None, gt=0),
    minSpice: int | None = Query(default=None, ge=0, le=5),
    maxSpice: int | None = Query(default=None, ge=0, le=5),
    includeUnsafe: bool = Query(default=False),
    user: AuthenticatedUser = Depends(require_auth),
) -> dict[str, object]:
    settings = request.app.state.settings
    return get_restaurant_menu(
        request.app.state.engine,
        user,
        restaurant_id=restaurant_id,
        query=query,
        max_price=maxPrice,
        min_spice=minSpice,
        max_spice=maxSpice,
        include_unsafe=includeUnsafe,
        delivery_config=settings.delivery_config,
        tz_name=settings.timezone,
        block_empty_allergens=settings.block_empty_allergens_for_allergic_users,
        now=request.app.state.now_provider(),
    )
